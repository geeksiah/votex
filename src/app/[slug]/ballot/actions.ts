"use server";

import { redirect } from "next/navigation";
import { codeEmail, emailReady, sendEmail } from "@/lib/email";
import { ballotToken, endBallotSession, getBallot, pendingVoter, setBallotSession, setPendingVoter } from "@/lib/election";
import { getPublicEvent } from "@/lib/public-event";
import { keyedHash, maskContact, receiptCode, sixDigitCode, token } from "@/lib/secret";
import { sendSms, smsReady } from "@/lib/sms";
import { adminClient } from "@/lib/supabase/admin";

// B7 voter steps. Every check happens in the database (service role); these actions only make codes and
// tokens, send the email and keep the short-lived cookies.

export type StepState = { error?: string; kind?: "voted" | "not_found" | "blocked" | "closed" } | null;

const CLOSED: Record<string, string> = {
  closed: "Voting has closed.",
  not_open: "Voting has not started yet.",
  paused: "Voting is paused. Try again soon.",
  not_election: "This event has no ballot.",
};

async function sendCode(slug: string, identifier: string): Promise<StepState | { sentTo: string; voterId: string }> {
  const { event } = await getPublicEvent(slug);
  const db = adminClient();
  if (!db || (!emailReady() && !smsReady())) return { error: "Codes cannot be sent right now. Try again later." };
  const code = sixDigitCode();
  const { data, error } = await db.rpc("register_request_code", { p_event: event.id, p_identifier: identifier, p_code_hash: keyedHash(code, "code") });
  if (error) return { error: "Try again" };
  const r = (data as { status: string; voter_id: string | null; name: string | null; email: string | null; phone: string | null }[])[0];
  switch (r?.status) {
    case "sent":
      break;
    case "voted":
      return { kind: "voted" };
    case "not_found":
      return { kind: "not_found" };
    case "blocked":
      return { kind: "blocked" };
    case "no_contact":
      return { error: "We have no email or phone for you on the voter list. Contact the electoral committee." };
    case "wait":
      return { error: "We just sent a code. Wait 30 seconds before asking for a new one." };
    case "too_many":
      return { error: "Too many codes asked for. Try again in an hour." };
    default:
      return { error: CLOSED[r?.status ?? ""] ?? "Try again", kind: r?.status === "closed" ? "closed" : undefined };
  }
  if (!r.email || !emailReady()) {
    // No email on the list: text the code when the organiser has SMS.
    const { data: ev } = await db.from("events").select("tenant_id").eq("id", event.id).maybeSingle<{ tenant_id: string }>();
    const name = event.name.length > 40 ? `${event.name.slice(0, 37)}...` : event.name;
    if (r.phone && ev && (await sendSms({ tenantId: ev.tenant_id, eventId: event.id, to: r.phone, kind: "ballot_code", text: `${code} is your code to vote in ${name}. It works for 10 minutes. Do not share it.` }))) {
      return { sentTo: maskContact({ email: null, phone: r.phone }), voterId: r.voter_id! };
    }
    return { error: r.email ? "Codes cannot be sent right now. Try again later." : "We have no email for you on the voter list. Contact the electoral committee." };
  }
  const ok = await sendEmail({
    to: r.email,
    ...codeEmail({
      event: event.name,
      code,
      line: "Enter it on the voting page. It works for 10 minutes. If you did not ask for it, ignore this email.",
      footer: `Sent by Votex for ${event.name}. You got this because you are on the voter list.`,
    }),
  });
  if (!ok) return { error: "We could not send the email. Try again." };
  return { sentTo: maskContact({ email: r.email, phone: null }), voterId: r.voter_id! };
}

export async function requestCode(slug: string, _prev: StepState, form: FormData): Promise<StepState> {
  const identifier = String(form.get("identifier") ?? "").trim().slice(0, 254);
  if (!identifier) return { error: "Enter your ID" };
  const { event } = await getPublicEvent(slug);
  const r = await sendCode(slug, identifier);
  if (r && "voterId" in r) {
    await setPendingVoter(event.id, { voterId: r.voterId, sentTo: r.sentTo, identifier });
    redirect(`/${slug}/ballot/code`);
  }
  return r;
}

export async function resendCode(slug: string): Promise<StepState> {
  const { event } = await getPublicEvent(slug);
  const p = await pendingVoter(event.id);
  if (!p) redirect(`/${slug}`);
  const r = await sendCode(slug, p.identifier);
  if (r && "voterId" in r) return null;
  return r;
}

export async function confirmCode(slug: string, code: string): Promise<StepState> {
  const { event } = await getPublicEvent(slug);
  const p = await pendingVoter(event.id);
  if (!p) redirect(`/${slug}`);
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code" };
  const db = adminClient();
  if (!db) return { error: "Try again" };
  const t = token();
  const { data, error } = await db.rpc("register_verify_code", { p_event: event.id, p_voter: p.voterId, p_code_hash: keyedHash(code, "code"), p_token_hash: keyedHash(t, "ballot") });
  if (error) return { error: "Try again" };
  switch (data as string) {
    case "ok":
      await setBallotSession(event.id, t);
      redirect(`/${slug}/ballot`);
    case "wrong":
      return { error: "That code is not right. Check the email and try again." };
    case "expired":
      return { error: "That code has expired. Send a new code." };
    case "too_many":
      return { error: "Too many wrong tries. Send a new code." };
    case "voted":
      return { kind: "voted" };
    case "blocked":
      return { kind: "blocked" };
    default:
      return { error: CLOSED[data as string] ?? "Try again" };
  }
}

export async function castBallot(slug: string, choices: Record<string, string | null>): Promise<StepState> {
  const { event } = await getPublicEvent(slug);
  const t = await ballotToken(event.id);
  if (!t) return { error: "Your session ended. Verify again to vote.", kind: "not_found" };
  const db = adminClient();
  if (!db) return { error: "Try again" };
  // Only send positions that are on the ballot, in the shape the database expects.
  const positions = await getBallot(event.id);
  const clean: Record<string, string | null> = {};
  for (const p of positions) clean[p.id] = choices[p.id] && p.candidates.some((c) => c.id === choices[p.id]) ? choices[p.id]! : null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const receipt = receiptCode();
    const { data, error } = await db.rpc("cast_ballot", { p_event: event.id, p_token_hash: keyedHash(t, "ballot"), p_choices: clean, p_receipt: receipt });
    if (error) return { error: "Your vote was not cast. Try again." };
    switch (data as string) {
      case "cast":
        await endBallotSession(event.id);
        redirect(`/${slug}/ballot/done?r=${receipt}`);
      case "retry":
        continue;
      case "expired":
        await endBallotSession(event.id);
        return { error: "Your session ended. Verify again to vote.", kind: "not_found" };
      case "voted":
        await endBallotSession(event.id);
        return { kind: "voted" };
      case "incomplete":
        return { error: "Choose a candidate for every position." };
      case "invalid":
        return { error: "The ballot changed. Reload the page and choose again." };
      default:
        return { error: CLOSED[data as string] ?? "Try again" };
    }
  }
  return { error: "Try again" };
}

export async function checkReceipt(slug: string, _prev: { ok?: boolean; error?: string } | null, form: FormData) {
  const receipt = String(form.get("receipt") ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (receipt.length !== 8) return { error: "Enter the 8-character receipt, like B7K2-9QX4" };
  const { event, supabase } = await getPublicEvent(slug);
  const { data } = await supabase.rpc("ballot_receipt", { p_event: event.id, p_receipt: `${receipt.slice(0, 4)}-${receipt.slice(4)}` });
  return data ? { ok: true } : { error: "No ballot has this receipt. Check it and try again." };
}

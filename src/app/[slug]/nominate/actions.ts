"use server";

import { redirect } from "next/navigation";
import { codeEmail, emailReady, sendEmail } from "@/lib/email";
import { NOMINATION_REFERENCE } from "@/lib/nominations";
import { initializeCheckout, paystackKey } from "@/lib/paystack";
import { getPublicEvent } from "@/lib/public-event";
import { keyedHash, maskContact, sixDigitCode } from "@/lib/secret";
import { adminClient } from "@/lib/supabase/admin";

// B6 nominator steps. The database checks the window, the category, every answer and who may nominate;
// these actions make the code, send the email and hand over to Paystack when there is a fee.

export type NominateState = { error?: string; field?: string } | null;

const WHY: Record<string, string> = {
  not_open: "Nominations have not opened yet.",
  closed: "Nominations have closed.",
  paused: "Nominations are paused. Try again soon.",
  none: "This event is not taking nominations.",
  category: "Choose a category.",
  name: "Enter the nominee's name.",
  email: "Enter your email. We send you a code to confirm it is you.",
  no_self: "You cannot nominate yourself in this event.",
  not_invited: "This email is not on the list of people who can nominate. Use the email the organiser invited.",
  too_many: "You have sent many nominations today. Try again tomorrow.",
};

async function emailCode(to: string, eventName: string, code: string) {
  return sendEmail({
    to,
    ...codeEmail({
      event: eventName,
      code,
      line: "Enter it on the nomination page to send your nomination. It works for 15 minutes.",
      footer: `Sent by Votex for ${eventName}. You got this because someone used this email to nominate.`,
    }),
  });
}

export async function startNomination(slug: string, _prev: NominateState, form: FormData): Promise<NominateState> {
  const { event } = await getPublicEvent(slug);
  const db = adminClient();
  if (!db || !emailReady()) return { error: "Nominations cannot be sent right now. Try again later." };
  const answers: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("f:") && typeof v === "string" && v.trim()) answers[k.slice(2)] = v.trim().slice(0, 2000);
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const code = sixDigitCode();
  const { data, error } = await db.rpc("start_nomination", {
    p_event: event.id,
    p_category: String(form.get("category") ?? ""),
    p_nominee: String(form.get("nominee") ?? "").slice(0, 80),
    p_answers: answers,
    p_email: email,
    p_self: form.get("self") === "on",
    p_code_hash: keyedHash(code, "nomination"),
  });
  if (error) return { error: /uuid/i.test(error.message) ? "Choose a category." : "Try again" };
  const r = (data as { status: string; reference: string | null }[])[0];
  if (!r) return { error: "Try again" };
  if (r.status.startsWith("required:")) return { error: `${r.status.slice(9)} is needed.`, field: r.status.slice(9) };
  if (r.status.startsWith("invalid:")) return { error: `Check ${r.status.slice(8)}.`, field: r.status.slice(8) };
  if (r.status !== "sent" || !r.reference) return { error: WHY[r.status] ?? "Try again" };
  if (!(await emailCode(email, event.name, code))) return { error: "We could not send the email. Check the address and try again." };
  redirect(`/${slug}/nominate/confirm?r=${r.reference}&to=${encodeURIComponent(maskContact({ email, phone: null }))}`);
}

export async function resendNominationCode(slug: string, reference: string): Promise<NominateState> {
  if (!NOMINATION_REFERENCE.test(reference)) return { error: "Start again" };
  const { event } = await getPublicEvent(slug);
  const db = adminClient();
  if (!db) return { error: "Try again" };
  const code = sixDigitCode();
  const { data } = await db.rpc("resend_nomination_code", { p_reference: reference, p_code_hash: keyedHash(code, "nomination") });
  if (data === "wait") return { error: "We just sent a code. Wait 30 seconds before asking for a new one." };
  if (data !== "sent") return { error: "Start again: this nomination has expired." };
  const { data: n } = await db.from("nominations").select("nominator_email").eq("reference", reference).single();
  if (!n || !(await emailCode(n.nominator_email, event.name, code))) return { error: "We could not send the email. Try again." };
  return null;
}

export async function confirmNomination(slug: string, reference: string, code: string): Promise<NominateState> {
  if (!NOMINATION_REFERENCE.test(reference)) return { error: "Start again" };
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code" };
  const db = adminClient();
  if (!db) return { error: "Try again" };
  const { data, error } = await db.rpc("confirm_nomination", { p_reference: reference, p_code_hash: keyedHash(code, "nomination") });
  if (error) return { error: "Try again" };
  const r = (data as { status: string; fee_minor: number | null; currency: string | null; subaccount: string | null; event_slug: string | null }[])[0];
  switch (r?.status) {
    case "done":
      redirect(`/${slug}/nominate/sent?r=${reference}`);
    case "pay": {
      const { data: n } = await db.from("nominations").select("nominator_email, event_id").eq("reference", reference).single();
      if (!paystackKey() || !r.subaccount || !n) return { error: "Payments are not set up yet. Try again later." };
      const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "";
      let url: string;
      try {
        const c = await initializeCheckout({
          reference,
          amountMinor: Number(r.fee_minor),
          currency: r.currency!,
          email: n.nominator_email,
          method: "any",
          subaccount: r.subaccount,
          feeMinor: 0,
          callbackUrl: `${origin}/${slug}/nominate/sent?r=${reference}`,
          metadata: { reference, kind: "nomination", event_id: n.event_id },
        });
        url = c.authorization_url;
      } catch {
        return { error: "Could not reach the payment page. Try again." };
      }
      redirect(url);
    }
    case "wrong":
      return { error: "That code is not right. Check the email and try again." };
    case "expired":
      return { error: "That code has expired. Send a new code." };
    case "too_many":
      return { error: "Too many wrong tries. Send a new code." };
    case "no_payments":
      return { error: "This organiser cannot take the nomination fee yet. Try again later." };
    default:
      return { error: WHY[r?.status ?? ""] ?? "Start again: this nomination has expired." };
  }
}

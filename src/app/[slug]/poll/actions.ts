"use server";

import { cookies } from "next/headers";
import { isValidEmail, normaliseEmail } from "@/app/sign-in/auth-helpers";
import { codeEmail, emailReady, sendEmail } from "@/lib/email";
import { getPublicEvent } from "@/lib/public-event";
import { keyedHash, maskContact, sixDigitCode, token } from "@/lib/secret";
import { adminClient } from "@/lib/supabase/admin";

// Free poll voter steps: an email code once, then one free vote per tap up to the limit. Every check is
// in the database (service role); this only makes codes and tokens, sends the email and keeps the cookie.

export type PollState = { signedIn: boolean; mask: string | null; left: number | null; limit: number; perDay: boolean };

const secure = process.env.NODE_ENV === "production";
const cookieName = (eventId: string) => `vx_poll_${eventId.replace(/-/g, "").slice(0, 12)}`;
const tokenHash = (t: string) => keyedHash(t, "poll-session");
const contactHash = (eventId: string, email: string) => keyedHash(`${eventId}:${email}`, "poll-contact");

const CLOSED: Record<string, string> = {
  closed: "Voting has closed.",
  not_open: "Voting has not started yet.",
  paused: "Voting is paused. Try again soon.",
  not_poll: "This event has no free voting.",
  blocked: "This email cannot vote in this poll. Contact the organiser.",
};

async function event(slug: string) {
  const { event: e } = await getPublicEvent(slug);
  if (e.type !== "free_poll") throw new Error("Not a free poll");
  return e;
}

export async function pollState(slug: string, categoryId: string): Promise<PollState> {
  const e = await event(slug);
  const db = adminClient();
  const limit = e.pollLimit ?? 1;
  const perDay = e.pollPeriod === "day";
  const t = (await cookies()).get(cookieName(e.id))?.value;
  if (!db || !t || !/^[0-9a-f-]{36}$/i.test(categoryId)) return { signedIn: false, mask: null, left: null, limit, perDay };
  const { data } = await db.rpc("poll_votes_left", { p_event: e.id, p_token_hash: tokenHash(t), p_category: categoryId });
  const row = (data as { votes_left: number; contact_mask: string }[] | null)?.[0];
  return row ? { signedIn: true, mask: row.contact_mask, left: row.votes_left, limit, perDay } : { signedIn: false, mask: null, left: null, limit, perDay };
}

export async function sendPollCode(slug: string, rawEmail: string): Promise<{ error?: string; sentTo?: string }> {
  const e = await event(slug);
  const email = normaliseEmail(rawEmail);
  if (!isValidEmail(email)) return { error: "Enter your email, like ama@gmail.com" };
  const db = adminClient();
  if (!db || !emailReady()) return { error: "Codes cannot be sent right now. Try again later." };
  const code = sixDigitCode();
  const { data, error } = await db.rpc("poll_request_code", { p_event: e.id, p_contact_hash: contactHash(e.id, email), p_code_hash: keyedHash(code, "poll-code") });
  if (error) return { error: "Try again" };
  const status = data as string;
  if (status === "wait") return { error: "We just sent a code. Wait 30 seconds before asking for a new one." };
  if (status === "too_many") return { error: "Too many codes asked for. Try again in an hour." };
  if (status !== "sent") return { error: CLOSED[status] ?? "Try again" };
  const ok = await sendEmail({
    to: email,
    ...codeEmail({
      event: e.name,
      code,
      line: "Enter it on the voting page to vote for free. It works for 10 minutes. If you did not ask for it, ignore this email.",
      footer: `Sent by Votex for ${e.name}. We use your email only to check that each person votes fairly.`,
    }),
  });
  if (!ok) return { error: "We could not send the email. Try again." };
  return { sentTo: maskContact({ email, phone: null }) };
}

export async function verifyPollCode(slug: string, rawEmail: string, code: string): Promise<{ error?: string }> {
  const e = await event(slug);
  const email = normaliseEmail(rawEmail);
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code" };
  const db = adminClient();
  if (!db) return { error: "Try again later" };
  const t = token();
  const { data, error } = await db.rpc("poll_verify_code", {
    p_event: e.id,
    p_contact_hash: contactHash(e.id, email),
    p_contact_mask: maskContact({ email, phone: null }),
    p_code_hash: keyedHash(code, "poll-code"),
    p_token_hash: tokenHash(t),
  });
  if (error) return { error: "Try again" };
  const status = data as string;
  if (status === "wrong") return { error: "That code is not right. Check the email and try again." };
  if (status === "expired") return { error: "This code has expired. Ask for a new one." };
  if (status === "too_many") return { error: "Too many tries. Ask for a new code." };
  if (status !== "ok") return { error: CLOSED[status] ?? "Try again" };
  (await cookies()).set(cookieName(e.id), t, { httpOnly: true, secure, sameSite: secure ? "none" : "lax", path: "/", maxAge: 12 * 60 * 60 });
  return {};
}

export async function castFreeVote(slug: string, categoryId: string, contestantId: string, channel: "web" | "embed"): Promise<{ error?: string; signIn?: boolean; left?: number }> {
  const e = await event(slug);
  const db = adminClient();
  const t = (await cookies()).get(cookieName(e.id))?.value;
  if (!t) return { signIn: true };
  if (!db) return { error: "Try again later" };
  const { data, error } = await db.rpc("cast_poll_vote", { p_event: e.id, p_token_hash: tokenHash(t), p_category: categoryId, p_contestant: contestantId, p_channel: channel });
  if (error) return { error: "Your vote was not saved. Try again." };
  const r = (data as { status: string; votes_left: number }[] | null)?.[0];
  if (r?.status === "ok") return { left: r.votes_left };
  if (r?.status === "no_session") {
    (await cookies()).delete(cookieName(e.id));
    return { signIn: true };
  }
  if (r?.status === "limit") return { error: e.pollPeriod === "day" ? "You have used today's free votes in this category. Come back tomorrow." : "You have used your free votes in this category.", left: 0 };
  if (r?.status === "not_found") return { error: "This contestant is not in this category any more." };
  return { error: CLOSED[r?.status ?? ""] ?? "Try again" };
}

export async function leavePoll(slug: string): Promise<void> {
  const e = await event(slug);
  (await cookies()).delete(cookieName(e.id));
}

"use server";

import { revalidatePath } from "next/cache";
import { linkEmail, sendEmail } from "@/lib/email";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

// O13 · Offline votes. Saved with the signed-in person's session: the database checks the role, the
// money (votes × price), the proof path, and that a different owner or admin approves.

export type OfflineInput = {
  categoryId: string;
  contestantId: string;
  votes: number;
  amountMinor: number;
  method: string;
  methodDetail: string;
  proofPath: string;
  note: string;
};

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const METHODS = ["cash", "bank_transfer", "mobile_money", "sponsor", "paper_ballot", "other"];
const friendly = (m: string) =>
  /row-level|permission|insufficient/i.test(m) && !/Another owner/i.test(m)
    ? m.includes("Only owners") ? m : "Only owners and admins can do this."
    : m.length < 100 && !/violates|syntax|column|relation|function|policy/i.test(m)
      ? m
      : "Not saved. Try again.";

export async function addOfflineVotes(eventId: string, input: OfflineInput): Promise<{ error?: string; notified?: number }> {
  if (!isId(eventId) || !isId(input.categoryId) || !isId(input.contestantId)) return { error: "Choose a contestant" };
  if (!Number.isInteger(input.votes) || input.votes < 1) return { error: "Enter how many votes" };
  if (!METHODS.includes(input.method)) return { error: "Choose how it was paid" };
  if (!input.proofPath) return { error: "Add the proof: a photo or PDF of the receipt or slip" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { data: id, error } = await supabase.rpc("add_offline_votes", {
    p_event: eventId,
    p_category: input.categoryId,
    p_contestant: input.contestantId,
    p_votes: input.votes,
    p_amount_minor: Math.max(0, Math.round(input.amountMinor)),
    p_method: input.method,
    p_method_detail: input.methodDetail.trim().slice(0, 80) || null,
    p_proof_path: input.proofPath,
    p_note: input.note.trim().slice(0, 300) || null,
  });
  if (error || !id) return { error: friendly(error?.message ?? "") };

  // Ask the other owners and admins to approve.
  const [{ data: ev }, { data: me }] = await Promise.all([supabase.from("events").select("name, tenant_id, currency").eq("id", eventId).single(), supabase.auth.getUser()]);
  const { data: team } = ev ? await supabase.rpc("team_members", { p_tenant: ev.tenant_id }) : { data: null };
  const { data: who } = await supabase.from("contestants").select("name, code").eq("id", input.contestantId).single();
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
  const approvers = ((team as { user_id: string; email: string; role: string }[] | null) ?? []).filter((m) => (m.role === "owner" || m.role === "admin") && m.user_id !== me.user?.id);
  let notified = 0;
  for (const a of approvers) {
    const ok = await sendEmail({
      to: a.email,
      ...linkEmail({
        event: ev!.name,
        heading: `Approve ${input.votes.toLocaleString("en-GB")} offline votes`,
        line: `${me.user?.email ?? "A team member"} added ${input.votes.toLocaleString("en-GB")} offline votes for ${who?.name ?? "a contestant"}${who?.code ? ` (${who.code})` : ""}${input.amountMinor ? `, ${formatMoney({ minor: input.amountMinor, currency: ev!.currency })} received` : ""}. Check the proof, then approve or reject. The votes count only after approval.`,
        button: "Review the entry",
        url: `${site}/events/${eventId}/offline?entry=${id as string}`,
        footer: "Sent by Votex because you are an owner or admin of this organiser.",
      }),
    });
    if (ok) notified++;
  }
  revalidatePath(`/events/${eventId}`, "layout");
  return { notified };
}

export async function decideOfflineVotes(eventId: string, entryId: string, approve: boolean, reason: string): Promise<{ error?: string }> {
  if (!isId(eventId) || !isId(entryId)) return { error: "Entry not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { error } = await supabase.rpc("decide_offline_votes", { p_id: entryId, p_approve: approve, p_reason: reason.trim() || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

export async function votePrice(categoryId: string): Promise<number | null> {
  if (!isId(categoryId)) return null;
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase.rpc("category_vote_price", { p_category: categoryId });
  return data === null || data === undefined ? null : Number(data);
}

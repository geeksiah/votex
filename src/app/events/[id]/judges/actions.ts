"use server";

import { revalidatePath } from "next/cache";
import { isValidEmail, normaliseEmail } from "@/app/sign-in/auth-helpers";
import { linkEmail, sendEmail } from "@/lib/email";
import { createClient } from "@/lib/supabase/server";

// O9 · Judges. Saved with the signed-in person's session: the database rules decide who may change
// criteria and judges (owners, admins, judge coordinators) and who may release (owners, admins).

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const friendly = (m: string) =>
  /duplicate/i.test(m)
    ? "This email is already a judge in this round."
    : /row-level security|permission/i.test(m)
      ? "Your role cannot change judging. Ask an owner or admin."
      : m.length < 100 && !/violates|syntax|column|relation|function|policy/i.test(m)
        ? m
        : "Not saved. Try again.";

async function ctx(eventId: string) {
  if (!isId(eventId)) return null;
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: e } = await supabase.from("events").select("id, tenant_id, name, status, type").eq("id", eventId).maybeSingle();
  if (!e || !["paid_voting", "free_poll"].includes(e.type)) return null;
  return { supabase, event: e as { id: string; tenant_id: string; name: string; status: string; type: string } };
}

type Round = { id: string; position: number; mode: string; weight_pct: number; scores_released_at: string | null };

/** Other rounds share what the judges do not take, in their current proportions. */
function rescale(others: Round[], left: number) {
  const total = others.reduce((s, r) => s + r.weight_pct, 0);
  const out = others.map((r) => ({ id: r.id, weight: total > 0 ? Math.floor((r.weight_pct / total) * left) : Math.floor(left / others.length) }));
  const diff = left - out.reduce((s, r) => s + r.weight, 0);
  if (out.length) out[0]!.weight += diff;
  return out;
}

async function setShares(c: NonNullable<Awaited<ReturnType<typeof ctx>>>, judgesRound: string, share: number, rounds: Round[]) {
  const others = rounds.filter((r) => r.id !== judgesRound);
  if (!others.length && share !== 100) return "With no public vote, judges count for 100%.";
  for (const o of rescale(others, 100 - share)) {
    const { error } = await c.supabase.from("rounds").update({ weight_pct: o.weight }).eq("id", o.id);
    if (error) return friendly(error.message);
  }
  const { error } = await c.supabase.from("rounds").update({ weight_pct: share }).eq("id", judgesRound);
  return error ? friendly(error.message) : null;
}

export async function addJudgesRound(eventId: string, share: number): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c) return { error: "Event not found" };
  if (c.event.status === "closed") return { error: "Voting has closed. Judges can only be added before the end." };
  if (!Number.isInteger(share) || share < 1 || share > 100) return { error: "Enter the judges' share, 1 to 100%" };
  const { data: rounds } = await c.supabase.from("rounds").select("id, position, mode, weight_pct, scores_released_at").eq("event_id", eventId).order("position");
  const list = (rounds ?? []) as Round[];
  if (list.some((r) => r.mode === "judges")) return {};
  if (list.length >= 20) return { error: "This event has too many rounds" };
  const { data: added, error } = await c.supabase
    .from("rounds")
    .insert({ event_id: eventId, tenant_id: c.event.tenant_id, position: (list.at(-1)?.position ?? 0) + 1, name: "Judges", mode: "judges", weight_pct: share })
    .select("id, position, mode, weight_pct, scores_released_at")
    .single();
  if (error || !added) return { error: friendly(error?.message ?? "") };
  const e = await setShares(c, added.id, share, [...list, added as Round]);
  if (e) return { error: e };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

export type CriterionInput = { id: string | null; name: string; weightPct: number };

export async function saveCriteria(eventId: string, roundId: string, items: CriterionInput[], share: number, closesAt: string | null): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c || !isId(roundId)) return { error: "Event not found" };
  const clean = items.map((i) => ({ id: i.id && isId(i.id) ? i.id : null, name: String(i.name ?? "").trim().slice(0, 60), weight: Math.round(Number(i.weightPct)) }));
  if (!clean.length) return { error: "Add at least one criterion" };
  if (clean.length > 8) return { error: "Up to 8 criteria" };
  if (clean.some((i) => !i.name)) return { error: "Give every criterion a name" };
  if (clean.some((i) => !Number.isInteger(i.weight) || i.weight < 1 || i.weight > 100)) return { error: "Each weight is 1 to 100%" };
  if (new Set(clean.map((i) => i.name.toLowerCase())).size !== clean.length) return { error: "Two criteria have the same name" };
  const sum = clean.reduce((s, i) => s + i.weight, 0);
  if (sum !== 100) return { error: `Weights add up to ${sum}%. Make them 100%.` };
  if (!Number.isInteger(share) || share < 1 || share > 100) return { error: "Enter the judges' share, 1 to 100%" };

  const { data: rounds } = await c.supabase.from("rounds").select("id, position, mode, weight_pct, scores_released_at").eq("event_id", eventId).order("position");
  const list = (rounds ?? []) as Round[];
  const round = list.find((r) => r.id === roundId && r.mode === "judges");
  if (!round) return { error: "Round not found" };
  if (round.scores_released_at) return { error: "Scores were released. Judging cannot change now." };

  const { data: existing } = await c.supabase.from("judging_criteria").select("id, name, weight_pct, position").eq("round_id", roundId);
  const before = existing ?? [];
  const keep = new Set(clean.map((i) => i.id).filter(Boolean));
  const changed =
    before.some((b) => !keep.has(b.id)) ||
    clean.some((i, n) => {
      const b = before.find((x) => x.id === i.id);
      return !b || b.name !== i.name || b.weight_pct !== i.weight || b.position !== n + 1;
    });
  if (changed) {
    const gone = before.filter((b) => !keep.has(b.id)).map((b) => b.id);
    if (gone.length) {
      const { error } = await c.supabase.from("judging_criteria").delete().in("id", gone);
      if (error) return { error: friendly(error.message) };
    }
    for (const [n, i] of clean.entries()) {
      const b = before.find((x) => x.id === i.id);
      if (b && b.name === i.name && b.weight_pct === i.weight && b.position === n + 1) continue;
      const { error } = b
        ? await c.supabase.from("judging_criteria").update({ name: i.name, weight_pct: i.weight, position: n + 1 }).eq("id", b.id)
        : await c.supabase.from("judging_criteria").insert({ tenant_id: c.event.tenant_id, event_id: eventId, round_id: roundId, position: n + 1, name: i.name, weight_pct: i.weight });
      if (error) return { error: friendly(error.message) };
    }
  }
  if (round.weight_pct !== share) {
    const e = await setShares(c, roundId, share, list);
    if (e) return { error: e };
  }
  const closes = closesAt ? new Date(closesAt) : null;
  if (closes && Number.isNaN(closes.getTime())) return { error: "Check the closing time" };
  const { error } = await c.supabase.from("rounds").update({ closes_at: closes?.toISOString() ?? null }).eq("id", roundId);
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

function cleanCategories(ids: string[]) {
  return [...new Set(ids.filter(isId))].slice(0, 100);
}

async function invite(eventName: string, name: string, email: string) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
  return sendEmail({
    to: email,
    ...linkEmail({
      event: eventName,
      heading: `You are judging ${eventName}`,
      line: `Hello ${name.split(/\s+/)[0]}, you have been asked to judge. Sign in with this email to see your categories and score each entry. Your scores stay private until the organiser releases them.`,
      button: "Open the judge portal",
      url: `${site}/judge/sign-in`,
      footer: "Sent by Votex for the organiser. If you were not expecting this, you can ignore it.",
    }),
  });
}

export async function inviteJudge(eventId: string, roundId: string, input: { name: string; email: string; categoryIds: string[] }): Promise<{ error?: string; emailed?: boolean }> {
  const c = await ctx(eventId);
  if (!c || !isId(roundId)) return { error: "Event not found" };
  const name = String(input.name ?? "").trim().slice(0, 80);
  const email = normaliseEmail(String(input.email ?? ""));
  if (!name) return { error: "Enter the judge's name" };
  if (!isValidEmail(email)) return { error: "Enter an email, like abena@gmail.com" };
  const categoryIds = cleanCategories(input.categoryIds);
  if (!categoryIds.length) return { error: "Pick at least one category" };
  const { count } = await c.supabase.from("categories").select("id", { count: "exact", head: true }).eq("event_id", eventId).is("deleted_at", null).in("id", categoryIds);
  if (count !== categoryIds.length) return { error: "A category was not found. Reload and try again." };
  const { error } = await c.supabase.from("judges").insert({ tenant_id: c.event.tenant_id, event_id: eventId, round_id: roundId, name, email, category_ids: categoryIds });
  if (error) return { error: friendly(error.message) };
  const emailed = await invite(c.event.name, name, email);
  revalidatePath(`/events/${eventId}/judges`);
  return { emailed };
}

export async function updateJudge(eventId: string, judgeId: string, input: { name: string; categoryIds: string[] }): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c || !isId(judgeId)) return { error: "Judge not found" };
  const name = String(input.name ?? "").trim().slice(0, 80);
  if (!name) return { error: "Enter the judge's name" };
  const categoryIds = cleanCategories(input.categoryIds);
  if (!categoryIds.length) return { error: "Pick at least one category" };
  const { data: subs } = await c.supabase.from("judge_submissions").select("category_id").eq("judge_id", judgeId);
  const locked = (subs ?? []).map((s) => s.category_id as string).filter((id) => !categoryIds.includes(id));
  if (locked.length) return { error: "This judge already submitted a category you removed. Keep it." };
  const { error } = await c.supabase.from("judges").update({ name, category_ids: categoryIds }).eq("id", judgeId).eq("event_id", eventId);
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}/judges`);
  return {};
}

export async function removeJudge(eventId: string, judgeId: string): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c || !isId(judgeId)) return { error: "Judge not found" };
  const { data, error } = await c.supabase.from("judges").delete().eq("id", judgeId).eq("event_id", eventId).select("id");
  if (error) return { error: friendly(error.message) };
  if (!data?.length) return { error: "This judge has started scoring and cannot be removed. Take away their categories instead." };
  revalidatePath(`/events/${eventId}/judges`);
  return {};
}

export async function resendInvite(eventId: string, judgeId: string): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c || !isId(judgeId)) return { error: "Judge not found" };
  const { data: j } = await c.supabase.from("judges").select("name, email").eq("id", judgeId).eq("event_id", eventId).maybeSingle();
  if (!j) return { error: "Judge not found" };
  if (!(await invite(c.event.name, j.name, j.email))) return { error: "Email is not set up yet. Send them the judge portal link yourself." };
  return {};
}

export async function releaseScores(eventId: string, roundId: string, reason: string): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c || !isId(roundId)) return { error: "Event not found" };
  const { error } = await c.supabase.rpc("release_judge_scores", { p_round: roundId, p_reason: reason.trim() || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

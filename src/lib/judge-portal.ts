import "server-only";
import { redirect } from "next/navigation";
import { storageUrl } from "@/lib/event-metadata";
import type { Criterion } from "@/lib/judging";
import { supabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

// The judge portal (O9b) reads only through the judge functions: a judge sees their own categories,
// entries and scores, never vote counts or other judges' scores.

export type JudgeAssignment = {
  judgeId: string;
  judgeName: string;
  eventId: string;
  eventName: string;
  eventSlug: string;
  roundName: string;
  roundClosesAt: string | null;
  categoryId: string;
  categoryName: string;
  entries: number;
  scored: number;
  submittedAt: string | null;
  country: string;
};

export type JudgeEntry = {
  id: string;
  name: string;
  code: string;
  subtitle: string | null;
  photoUrl: string | null;
  skipped: boolean;
  scores: Record<string, number>;
};

/** Signed-in judge, or a redirect to the judge sign-in. Links any invites sent to their email. */
export async function requireJudge(next: string) {
  const supabase = await createClient();
  if (!supabase) redirect("/judge/sign-in");
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect(`/judge/sign-in?next=${encodeURIComponent(next)}`);
  await supabase.rpc("claim_judge_invites");
  const { data: rows } = await supabase.rpc("judge_home");
  const assignments: JudgeAssignment[] = (
    (rows as
      | {
          judge_id: string;
          judge_name: string;
          event_id: string;
          event_name: string;
          event_slug: string;
          round_name: string;
          round_closes_at: string | null;
          category_id: string;
          category_name: string;
          entries: number;
          scored: number;
          submitted_at: string | null;
          country: string;
        }[]
      | null) ?? []
  ).map((r) => ({
    judgeId: r.judge_id,
    judgeName: r.judge_name,
    eventId: r.event_id,
    eventName: r.event_name,
    eventSlug: r.event_slug,
    roundName: r.round_name,
    roundClosesAt: r.round_closes_at,
    categoryId: r.category_id,
    categoryName: r.category_name,
    entries: Number(r.entries),
    scored: Number(r.scored),
    submittedAt: r.submitted_at,
    country: r.country,
  }));
  return { supabase, email: typeof claims.email === "string" ? claims.email : "", assignments };
}

export async function getJudgeCategory(judgeId: string, categoryId: string) {
  const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
  const { supabase, assignments } = await requireJudge(`/judge/${judgeId}/${categoryId}`);
  if (!isId(judgeId) || !isId(categoryId)) return null;
  const a = assignments.find((x) => x.judgeId === judgeId && x.categoryId === categoryId);
  if (!a) return null;
  const { data: judge } = await supabase.from("judges").select("round_id").eq("id", judgeId).single();
  const [{ data: crit }, { data: rows }, { data: round }] = await Promise.all([
    supabase.from("judging_criteria").select("id, name, weight_pct").eq("round_id", judge!.round_id).order("position").order("created_at"),
    supabase.rpc("judge_entries", { p_judge: judgeId, p_category: categoryId }),
    supabase.from("rounds").select("position, scores_released_at").eq("id", judge!.round_id).single(),
  ]);
  const env = supabaseEnv();
  const criteria: Criterion[] = (crit ?? []).map((c) => ({ id: c.id, name: c.name, weightPct: c.weight_pct }));
  const entries: JudgeEntry[] = (
    (rows as { contestant_id: string; name: string; code: string; subtitle: string | null; photo_path: string | null; skipped: boolean; scores: Record<string, number> }[] | null) ?? []
  ).map((r) => ({
    id: r.contestant_id,
    name: r.name,
    code: r.code,
    subtitle: r.subtitle,
    photoUrl: r.photo_path && env ? storageUrl("contestant-photos", r.photo_path, env.url) : null,
    skipped: r.skipped,
    scores: r.scores ?? {},
  }));
  return {
    assignment: a,
    roundLabel: `Round ${round?.position ?? 1}`,
    criteria,
    entries,
    locked: Boolean(a.submittedAt || round?.scores_released_at),
  };
}

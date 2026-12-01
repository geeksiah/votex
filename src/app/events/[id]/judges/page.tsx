import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { combine } from "@/lib/judging";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { dateTime, dayRange, dayTime } from "@/lib/when";
import { countryZone } from "@/lib/zoned-time";
import { JudgesView, type JudgeRow, type ResultCategory } from "./judges-view";

export const metadata: Metadata = { title: "Judges" };
export const dynamic = "force-dynamic";

// O9 · Judges: criteria with weights, scoring progress, the judges with their categories and status, and
// release. Organisers never see scores before release; after release, the final result per category.
export default async function JudgesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/judges`);
  if (!["paid_voting", "free_poll"].includes(event.type)) notFound();
  const { tz } = countryZone(organiser.country);
  const canManage = ["owner", "admin", "judge_coordinator"].includes(role);
  const canRelease = role === "owner" || role === "admin";

  const [{ data: rounds }, { data: cats }] = await Promise.all([
    supabase.from("rounds").select("id, position, name, mode, opens_at, closes_at, weight_pct, scores_released_at").eq("event_id", id).order("position"),
    supabase.from("categories").select("id, name").eq("event_id", id).is("deleted_at", null).order("position").order("created_at"),
  ]);
  const round = (rounds ?? []).find((r) => r.mode === "judges") ?? null;
  const categories = (cats ?? []).map((c) => ({ id: c.id as string, name: c.name as string }));
  const shell = (children: React.ReactNode) => (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="judges">
      {children}
    </EventShell>
  );

  if (!round) {
    const publicShare = (rounds ?? []).filter((r) => r.mode === "public").reduce((s, r) => s + r.weight_pct, 0);
    return shell(<JudgesView event={{ id, status: event.status, tz }} round={null} publicShare={publicShare} criteria={[]} judges={[]} categories={categories} canManage={role === "owner" || role === "admin"} canRelease={false} results={[]} />);
  }

  const [{ data: crit }, { data: progress }] = await Promise.all([
    supabase.from("judging_criteria").select("id, name, weight_pct").eq("round_id", round.id).order("position").order("created_at"),
    supabase.rpc("judging_progress", { p_round: round.id }),
  ]);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const judges: JudgeRow[] = (
    (progress as { judge_id: string; name: string; email: string; signed_in: boolean; category_ids: string[]; entries: number; scored: number; submitted: number; assigned: number }[] | null) ?? []
  ).map((j) => ({
    id: j.judge_id,
    name: j.name,
    email: j.email,
    categoryIds: j.category_ids,
    categories: j.category_ids.map((c) => catName.get(c)).filter(Boolean).join(", "),
    entries: Number(j.entries),
    scored: Number(j.scored),
    status: Number(j.assigned) > 0 && Number(j.submitted) >= Number(j.assigned) ? "submitted" : j.signed_in || Number(j.scored) > 0 ? "scoring" : "invited",
  }));

  // After release: public vote share and judges' average, mixed by the rounds' shares.
  let results: ResultCategory[] = [];
  if (round.scores_released_at) {
    const [{ data: jr }, { data: votes }, { data: entries }] = await Promise.all([
      supabase.rpc("judge_results", { p_round: round.id }),
      supabase.rpc("event_results", { p_event: id }),
      supabase.from("category_entries").select("category_id, contestant_id, contestants!inner(name, code, deleted_at)").in("category_id", categories.map((c) => c.id)).is("contestants.deleted_at", null),
    ]);
    const judgeBy = new Map(((jr as { category_id: string; contestant_id: string; score: number }[] | null) ?? []).map((r) => [`${r.category_id}|${r.contestant_id}`, Number(r.score)]));
    const voteBy = new Map(((votes as { category_id: string; contestant_id: string; votes: number }[] | null) ?? []).map((r) => [`${r.category_id}|${r.contestant_id}`, Number(r.votes)]));
    const judgesPct = round.weight_pct;
    results = categories
      .map((c) => {
        const list = (entries ?? []).filter((e) => e.category_id === c.id);
        const people = new Map(list.map((e) => [e.contestant_id as string, e.contestants as unknown as { name: string; code: string }]));
        const judgeMap = new Map([...people.keys()].filter((k) => judgeBy.has(`${c.id}|${k}`)).map((k) => [k, judgeBy.get(`${c.id}|${k}`)!]));
        const rows = combine(
          [...people.keys()].map((k) => ({ contestantId: k, votes: voteBy.get(`${c.id}|${k}`) ?? 0 })),
          judgeMap,
          { publicPct: 100 - judgesPct, judgesPct },
        );
        return { id: c.id, name: c.name, rows: rows.map((r) => ({ ...r, name: people.get(r.contestantId)!.name, code: people.get(r.contestantId)!.code })) };
      })
      .filter((c) => c.rows.length);
  }

  const when = round.opens_at && round.closes_at ? dayRange(round.opens_at, round.closes_at, tz).replace(/ \d{4}$/, "") : round.closes_at ? `scoring closes ${dayTime(round.closes_at, tz)}` : null;
  return shell(
    <JudgesView
      event={{ id, status: event.status, tz }}
      round={{
        id: round.id,
        subtitle: [`Round ${round.position}`, when, `judges count for ${round.weight_pct}% of the result`].filter(Boolean).join(" · "),
        share: round.weight_pct,
        closesAt: round.closes_at,
        releasedLabel: round.scores_released_at ? dateTime(round.scores_released_at, tz) : null,
      }}
      publicShare={100 - round.weight_pct}
      criteria={(crit ?? []).map((c) => ({ id: c.id, name: c.name, weightPct: c.weight_pct }))}
      judges={judges}
      categories={categories}
      canManage={canManage}
      canRelease={canRelease}
      results={results}
    />,
  );
}

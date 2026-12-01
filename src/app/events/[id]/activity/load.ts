import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { describe, type ActivityEntry, type ActivityFilter, type ActivityKind, type RawEntry } from "./entries";

// Reads one event's activity through the signed-in person's session. The database function returns
// nothing unless they are an owner or admin of the event's organiser.
type Supabase = NonNullable<Awaited<ReturnType<typeof createClient>>>;

export async function loadActivity(
  supabase: Supabase,
  opts: { eventId: string; tenantId: string; userId: string; currency: string; tz: string; filter: ActivityFilter; limit: number },
): Promise<{ entries: ActivityEntry[]; total: number; counts: Record<ActivityFilter, number> }> {
  const [feed, counts, team, cats] = await Promise.all([
    supabase.rpc("event_activity", { p_event: opts.eventId, p_kind: opts.filter, p_limit: opts.limit }),
    supabase.rpc("event_activity_counts", { p_event: opts.eventId }),
    supabase.rpc("team_members", { p_tenant: opts.tenantId }),
    // Deleted categories too: old entries still name them.
    supabase.from("categories").select("id, name").eq("event_id", opts.eventId),
  ]);
  if (feed.error) throw new Error("Could not load activity");

  const rows = (feed.data as (RawEntry & { total: number | string })[] | null) ?? [];
  const ctx = {
    userId: opts.userId,
    team: new Map(((team.data as { user_id: string; email: string }[] | null) ?? []).map((m) => [m.user_id, m.email])),
    categories: new Map(((cats.data as { id: string; name: string }[] | null) ?? []).map((c) => [c.id, c.name])),
    currency: opts.currency,
    tz: opts.tz,
    now: new Date(),
  };
  const byKind = new Map(((counts.data as { kind: ActivityKind; entries: number | string }[] | null) ?? []).map((c) => [c.kind, Number(c.entries)]));
  const voting = byKind.get("voting") ?? 0;
  const money = byKind.get("money") ?? 0;
  const changes = byKind.get("changes") ?? 0;
  return {
    entries: rows.map((r) => describe(r, ctx)),
    total: Number(rows[0]?.total ?? 0),
    counts: { all: voting + money + changes, voting, money, changes },
  };
}

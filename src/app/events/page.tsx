import type { Metadata } from "next";
import { storageUrl } from "@/lib/event-metadata";
import { requireOrganiser, roleLabel } from "@/lib/organiser";
import { supabaseEnv } from "@/lib/supabase/env";
import { EventsView, parseFilter, type EventListItem } from "./events-view";

export const metadata: Metadata = { title: "Events" };
export const dynamic = "force-dynamic";

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const { supabase, user, role, organiser } = await requireOrganiser("/events");
  const { status, q } = await searchParams;
  const { data } = await supabase
    .from("events")
    .select("id, name, slug, type, status, opens_at, closes_at, cover_path, logo_path, accent, setup_step")
    .eq("tenant_id", organiser.id)
    .order("created_at", { ascending: false });

  const ids = (data ?? []).filter((e) => e.status !== "draft").map((e) => e.id);
  const { data: totals } = ids.length ? await supabase.from("vote_totals").select("event_id, votes").in("event_id", ids) : { data: [] as { event_id: string; votes: number }[] };
  const votesBy = new Map<string, number>();
  for (const t of totals ?? []) votesBy.set(t.event_id, (votesBy.get(t.event_id) ?? 0) + Number(t.votes));

  const env = supabaseEnv();
  const img = (bucket: string, path: string | null) => (path && env ? storageUrl(bucket, path, env.url) : null);
  const events: EventListItem[] = (data ?? []).map((e) => ({
    id: e.id,
    name: e.name,
    type: e.type,
    status: e.status,
    opens_at: e.opens_at,
    closes_at: e.closes_at,
    accent: e.accent ?? organiser.accent,
    coverUrl: img("event-covers", e.cover_path),
    logoUrl: img("event-logos", e.logo_path) ?? img("event-covers", e.cover_path) ?? organiser.logoUrl,
    setupStep: e.setup_step,
    votes: votesBy.get(e.id) ?? 0,
    slug: e.slug,
  }));

  return (
    <EventsView
      organisation={organiser.name}
      person={{ email: user.email ?? "", role: roleLabel[role] }}
      canCreate={role === "owner" || role === "admin"}
      events={events}
      filter={parseFilter(status)}
      query={(q ?? "").slice(0, 80)}
    />
  );
}

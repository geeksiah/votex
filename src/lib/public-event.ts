import "server-only";
import { combine } from "@/lib/judging";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { storageUrl } from "./event-metadata";
import { createClient } from "./supabase/server";
import { supabaseEnv } from "./supabase/env";

// What voters see. Read through the public database rules: published events, visible categories and
// visible contestants only. Contact details never leave the team.

export type PublicStatus = "scheduled" | "live" | "paused" | "closed";

export type PublicEvent = {
  id: string;
  slug: string;
  name: string;
  type: string;
  status: PublicStatus;
  accent: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  description: string | null;
  currency: string;
  opensAt: string | null;
  closesAt: string | null;
  quickPicks: number[];
  defaultPick: number;
  showResults: boolean;
  /** A draft, seen by its own team (the database hides drafts from everyone else). Voting is off. */
  preview?: boolean;
  /** Free polls: free votes per person per category, for the whole event or each day. */
  pollLimit?: number;
  pollPeriod?: "event" | "day";
  /** The night tickets are for (tickets-only events: their start). */
  show: { name: string | null; startsAt: string | null; endsAt: string | null; doorsAt: string | null; venue: string | null; address: string | null };
};

export type PublicCategory = { id: string; name: string; group: string | null; priceMinor: number | null; entries: number };
export type PublicContestant = { id: string; name: string; code: string; photoUrl: string | null; categoryIds: string[] };

export const getPublicEvent = cache(async (slug: string) => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 60) notFound();
  const supabase = await createClient();
  if (!supabase) notFound();
  const { data: e } = await supabase
    .from("events")
    .select("id, slug, name, type, status, accent, logo_path, cover_path, description, currency, price_minor, opens_at, closes_at, quick_picks, default_pick, show_live_results, hide_results_last_hours, poll_limit, poll_period, venue, venue_address, show_name, show_starts_at, show_ends_at, doors_open_at")
    .eq("slug", slug)
    .maybeSingle();
  if (!e) notFound();
  const env = supabaseEnv();
  const img = (bucket: string, p: string | null) => (p && env ? storageUrl(bucket, p, env.url) : null);

  const [{ data: cats }, { data: rounds }] = await Promise.all([
    supabase.from("categories").select("id, name, group_name, position, price_minor, category_entries(count)").eq("event_id", e.id).eq("visible", true).is("deleted_at", null).order("position").order("created_at"),
    supabase.from("rounds").select("mode, opens_at, closes_at, price_minor, position").eq("event_id", e.id).order("position"),
  ]);
  const now = Date.now();
  const roundPrice =
    (rounds ?? []).find(
      (r) => r.mode === "public" && r.price_minor && (!r.opens_at || new Date(r.opens_at).getTime() <= now) && (!r.closes_at || new Date(r.closes_at).getTime() > now),
    )?.price_minor ?? null;

  const hiddenNow =
    !e.show_live_results || (e.hide_results_last_hours && e.closes_at && now >= new Date(e.closes_at).getTime() - e.hide_results_last_hours * 3_600_000);
  const event: PublicEvent = {
    id: e.id,
    slug: e.slug,
    name: e.name,
    type: e.type,
    status: (e.status === "draft" ? "scheduled" : e.status) as PublicStatus,
    preview: e.status === "draft",
    accent: e.accent,
    logoUrl: img("event-logos", e.logo_path) ?? img("event-covers", e.cover_path),
    coverUrl: img("event-covers", e.cover_path),
    description: e.description,
    currency: e.currency,
    opensAt: e.opens_at,
    closesAt: e.closes_at,
    quickPicks: e.quick_picks?.length ? e.quick_picks : [1, 5, 10, 50],
    pollLimit: e.poll_limit ?? 1,
    pollPeriod: e.poll_period === "day" ? "day" : "event",
    defaultPick: e.default_pick ?? 10,
    showResults: e.type === "election" ? e.status === "closed" : e.type === "tickets" || e.type === "nominations" ? false : e.status === "closed" || !hiddenNow,
    show: {
      name: e.show_name,
      startsAt: e.show_starts_at ?? (e.type === "tickets" ? e.opens_at : null),
      endsAt: e.show_ends_at,
      doorsAt: e.doors_open_at,
      venue: e.venue,
      address: e.venue_address,
    },
  };
  const categories: PublicCategory[] = (cats ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    group: c.group_name,
    priceMinor: c.price_minor ?? roundPrice ?? e.price_minor,
    entries: (c.category_entries as unknown as { count: number }[])[0]?.count ?? 0,
  }));
  return { supabase, event, categories };
});

export const getContestants = cache(async (eventId: string) => {
  const supabase = await createClient();
  if (!supabase) return [];
  const env = supabaseEnv();
  const { data } = await supabase.from("contestants").select("id, name, code, photo_path, category_entries(category_id)").eq("event_id", eventId).eq("visible", true).is("deleted_at", null).order("name");
  return (data ?? []).map(
    (k): PublicContestant => ({
      id: k.id,
      name: k.name,
      code: k.code,
      photoUrl: k.photo_path && env ? storageUrl("contestant-photos", k.photo_path, env.url) : null,
      categoryIds: ((k.category_entries as unknown as { category_id: string }[]) ?? []).map((x) => x.category_id),
    }),
  );
});

/** Why voting is not possible right now, in voter words; null while voting is open. */
export function votingBlock(e: PublicEvent, now = new Date()): { title: string; line: string } | null {
  if (e.preview) return { title: "Preview", line: "Voting opens once the event is published." };
  if (e.status === "paused") return { title: "Voting is paused", line: "Back soon. Votes already paid for still count." };
  if (e.status === "closed" || (e.closesAt && new Date(e.closesAt) <= now)) return { title: "Voting has closed", line: "Thank you for voting." };
  if (e.status === "scheduled" || (e.opensAt && new Date(e.opensAt) > now)) return { title: "Voting has not started", line: "Come back when voting opens." };
  return null;
}

/** Link preview for a public page: event cover (or contestant photo), title and one plain line. */
export function publicMetadata(e: PublicEvent, o: { title?: string; description?: string; image?: string | null; path?: string } = {}) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
  const title = o.title ? `${o.title} · ${e.name}` : e.name;
  const description = o.description ?? e.description ?? `Vote in ${e.name}.`;
  const image = o.image ?? e.coverUrl;
  const url = `${site}/${e.slug}${o.path ?? ""}`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "website" as const, siteName: "Votex", url, title, description, images: image ? [{ url: image, alt: o.title ?? e.name }] : [] },
    twitter: { card: image ? ("summary_large_image" as const) : ("summary" as const), title, description, images: image ? [image] : [] },
  };
}

/** points/judges: set once a judges round is released; the order is then by points (public share + judges). */
export type ResultRow = { contestantId: string; name: string; code: string; photoUrl: string | null; votes: number; points?: number; judges?: number | null };

/** Public results by category, highest first. Empty when the event keeps results hidden. */
export async function getResults(eventId: string, contestants: PublicContestant[], type?: string): Promise<Map<string, ResultRow[]>> {
  const supabase = await createClient();
  const out = new Map<string, ResultRow[]>();
  if (!supabase) return out;
  // Elections count secret ballots (after close only); every other type counts the vote ledger.
  const { data } = await supabase.rpc(type === "election" ? "election_results" : "event_results", { p_event: eventId });
  const byId = new Map(contestants.map((k) => [k.id, k]));
  for (const r of (data as { category_id: string; contestant_id: string; votes: number }[] | null) ?? []) {
    const k = byId.get(r.contestant_id);
    if (!k) continue;
    const list = out.get(r.category_id) ?? [];
    list.push({ contestantId: k.id, name: k.name, code: k.code, photoUrl: k.photoUrl, votes: Number(r.votes) });
    out.set(r.category_id, list);
  }
  // Nominees with no votes yet still show, at the bottom.
  for (const k of contestants) {
    for (const cid of k.categoryIds) {
      const list = out.get(cid) ?? [];
      if (!list.some((x) => x.contestantId === k.id)) list.push({ contestantId: k.id, name: k.name, code: k.code, photoUrl: k.photoUrl, votes: 0 });
      out.set(cid, list);
    }
  }
  for (const list of out.values()) list.sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
  if (type !== "election") await mixJudges(supabase, eventId, out);
  return out;
}

/** After the organiser releases judges' scores, rank by the mix of public vote share and judges' scores. */
async function mixJudges(supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>, eventId: string, out: Map<string, ResultRow[]>) {
  const { data: round } = await supabase.from("rounds").select("id, weight_pct, scores_released_at").eq("event_id", eventId).eq("mode", "judges").not("scores_released_at", "is", null).maybeSingle();
  if (!round) return;
  const { data } = await supabase.rpc("judge_results", { p_round: round.id });
  const rows = (data as { category_id: string; contestant_id: string; score: number }[] | null) ?? [];
  if (!rows.length) return;
  for (const [cid, list] of out) {
    const judges = new Map(rows.filter((r) => r.category_id === cid).map((r) => [r.contestant_id, Number(r.score)]));
    const mixed = new Map(combine(list, judges, { publicPct: 100 - round.weight_pct, judgesPct: round.weight_pct }).map((m, i) => [m.contestantId, { ...m, rank: i }]));
    for (const r of list) {
      const m = mixed.get(r.contestantId)!;
      r.points = m.final;
      r.judges = m.judges;
    }
    list.sort((a, b) => mixed.get(a.contestantId)!.rank - mixed.get(b.contestantId)!.rank);
  }
}

/** Paid-voting pages (category, contestant, vote by code) only apply to voting events: send everyone else to the event page. */
export function onlyForVoting(e: PublicEvent) {
  if (e.type === "election" || e.type === "nominations" || e.type === "tickets") redirect(`/${e.slug}`);
}

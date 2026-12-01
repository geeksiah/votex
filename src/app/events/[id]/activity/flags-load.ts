import "server-only";
import { createClient } from "@/lib/supabase/server";
import { dateTime, sameDay, timeOnly } from "@/lib/when";
import type { Flag } from "./flags";

type Supabase = NonNullable<Awaited<ReturnType<typeof createClient>>>;

/** Open and held flags first, then the last reviewed ones (up to 20 in all). */
export async function loadFlags(supabase: Supabase, eventId: string, tz: string, team: Map<string, string>, userId: string): Promise<Flag[]> {
  const { data } = await supabase
    .from("fraud_flags")
    .select("id, kind, level, status, title, summary, data, order_ids, held_votes, created_at, updated_at, reviewed_by, reviewed_at, note")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(40);
  const now = new Date();
  const when = (iso: string) => (sameDay(iso, now, tz) ? timeOnly(iso, tz) : dateTime(iso, tz).replace(/ \d{4},/, ","));
  const rows = (data ?? []).map((r) => {
    const d = (r.data ?? {}) as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === "number" ? v.toLocaleString("en-GB") : String(v ?? ""));
    const facts: [string, string][] = [];
    if (r.kind === "burst") {
      facts.push(["Contestant", `${d.name ?? ""}${d.code ? ` (${d.code})` : ""}`], ["Payments", n(d.payments)], ["Paid from", String(d.payers ?? "—")], ["Usual pace here", `About ${n(d.usual_per_minute)} votes a minute`]);
    } else if (r.kind === "velocity") {
      facts.push(["Payer", String(d.payer ?? "")], ["Payments in 10 minutes", n(d.payments)], ["Votes", n(d.votes)]);
    } else if (r.kind === "failed_payments") {
      facts.push(["Failed", n(d.failed)], ["Attempts in the hour", n(d.attempts)], ["What it can mean", "Someone testing stolen cards, or a payment outage"]);
    } else if (r.kind === "offline_large") {
      facts.push(["Contestant", String(d.name ?? "")], ["Offline votes", n(d.votes)], ["Approval", "Still needs a second admin in Offline votes"]);
    }
    const who = r.reviewed_by ? (r.reviewed_by === userId ? "You" : (team.get(r.reviewed_by) ?? "A team member")) : null;
    const transactionsHref =
      r.kind === "burst" && d.name ? `/events/${eventId}/transactions?q=${encodeURIComponent(String(d.name))}` : r.kind === "velocity" && d.payer ? `/events/${eventId}/transactions?q=${encodeURIComponent(String(d.payer).replace(/\D/g, "").slice(-3))}` : r.kind === "failed_payments" ? `/events/${eventId}/transactions?status=failed` : null;
    return {
      sort: r.status === "open" || r.status === "held" ? 0 : 1,
      flag: {
        id: r.id,
        kind: r.kind,
        level: r.level,
        status: r.status,
        title: r.title,
        summary: r.summary,
        time: when(r.updated_at ?? r.created_at),
        facts,
        canHold: (r.kind === "burst" || r.kind === "velocity") && (r.order_ids as string[]).length > 0,
        heldVotes: r.held_votes,
        reviewed: who && r.reviewed_at ? `${r.status === "fine" ? "Marked fine" : r.status === "released" ? "Released" : "Held"} by ${who} · ${dateTime(r.reviewed_at, tz)}${r.note ? ` · ${r.note}` : ""}` : null,
        transactionsHref,
      } satisfies Flag,
    };
  });
  return rows
    .sort((a, b) => a.sort - b.sort)
    .slice(0, 20)
    .map((r) => r.flag);
}

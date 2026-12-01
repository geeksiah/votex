import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { dateOnly, dateTime } from "@/lib/when";
import { countryZone } from "@/lib/zoned-time";
import { OfflineView, type OfflineEntry } from "./offline-view";

export const metadata: Metadata = { title: "Offline votes" };
export const dynamic = "force-dynamic";

// O13 · Offline votes: cash, bank transfer, sponsor or paper ballots, each with proof and a second
// owner's or admin's approval. They show as "Offline" in the ledger, transactions and activity.
export default async function OfflinePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ entry?: string }> }) {
  const { id } = await params;
  const { entry } = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/offline`);
  if (event.type !== "paid_voting" && event.type !== "free_poll") notFound();
  const { tz } = countryZone(organiser.country);

  const [{ data: rows }, { data: cats }, { data: team }] = await Promise.all([
    supabase
      .from("offline_votes")
      .select("id, category_id, contestant_id, votes, amount_minor, method, method_detail, proof_path, note, status, created_by, created_at, decided_by, decided_at, decision_reason, contestants(name, code), categories(name)")
      .eq("event_id", id)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("categories")
      .select("id, name, position, category_entries(contestants(id, name, code, deleted_at))")
      .eq("event_id", id)
      .is("deleted_at", null)
      .order("position")
      .order("created_at"),
    supabase.rpc("team_members", { p_tenant: organiser.id }),
  ]);
  const people = new Map(((team as { user_id: string; email: string; role: string }[] | null) ?? []).map((m) => [m.user_id, m]));
  const short = (uid: string | null) => {
    if (!uid) return "";
    if (uid === user.id) return "You";
    const e = people.get(uid)?.email ?? "Former member";
    return e.split("@")[0]!.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  };
  const entries: OfflineEntry[] = await Promise.all(
    (rows ?? []).map(async (r) => {
      const { data: signed } = await supabase.storage.from("offline-proofs").createSignedUrl(r.proof_path, 3600);
      const k = r.contestants as unknown as { name: string; code: string };
      return {
        id: r.id,
        date: dateOnly(r.created_at, tz).replace(/ \d{4}$/, ""),
        contestant: k.name,
        code: k.code,
        category: (r.categories as unknown as { name: string }).name,
        votes: r.votes,
        amountMinor: Number(r.amount_minor),
        method: r.method,
        methodDetail: r.method_detail,
        proofName: r.proof_path.split("/").pop()!.replace(/^[0-9a-f]{8}-/, ""),
        proofUrl: signed?.signedUrl ?? null,
        note: r.note,
        status: r.status,
        by: short(r.created_by),
        addedAt: dateTime(r.created_at, tz),
        mine: r.created_by === user.id,
        decidedBy: short(r.decided_by),
        decidedAt: r.decided_at ? dateTime(r.decided_at, tz) : null,
        reason: r.decision_reason,
      };
    }),
  );
  const options = (cats ?? []).flatMap((c) =>
    ((c.category_entries as unknown as { contestants: { id: string; name: string; code: string; deleted_at: string | null } | null }[]) ?? [])
      .map((x) => x.contestants)
      .filter((k): k is { id: string; name: string; code: string; deleted_at: null } => Boolean(k && !k.deleted_at))
      .map((k) => ({ categoryId: c.id as string, category: c.name as string, contestantId: k.id, name: k.name, code: k.code })),
  );
  const approvers = ((team as { user_id: string; email: string; role: string }[] | null) ?? []).filter((m) => (m.role === "owner" || m.role === "admin") && m.user_id !== user.id).map((m) => short(m.user_id));

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="offline">
      <OfflineView
        event={{ id, tenantId: organiser.id, currency: event.currency, status: event.status, free: event.type === "free_poll" }}
        entries={entries}
        options={options}
        approvers={approvers}
        canManage={role === "owner" || role === "admin"}
        openId={entry ?? null}
      />
    </EventShell>
  );
}

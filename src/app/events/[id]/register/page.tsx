import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { dayTime, timeOnly, sameDay, dateTime } from "@/lib/when";
import { RegisterView, type RegisterVoter } from "./register-view";

export const metadata: Metadata = { title: "Voter register" };
export const dynamic = "force-dynamic";

const PAGE = 200;

// O10 · Voter register: turnout, who voted (never how), search, add, import, block.
export default async function RegisterPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; page?: string; added?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/register`);
  if (event.type !== "election") notFound();
  const { tz } = countryZone(organiser.country);
  const canEdit = role === "owner" || role === "admin";
  const q = (sp.q ?? "").trim().slice(0, 60);
  const page = Math.max(0, Number(sp.page) || 0);

  let list = supabase
    .from("register_voters")
    .select("id, member_id, name, group_name, email, phone, blocked, blocked_reason, voted_at", { count: "exact" })
    .eq("event_id", id)
    .order("name")
    .range(page * PAGE, page * PAGE + PAGE - 1);
  if (q) {
    const like = `%${q.replace(/[%_,()]/g, " ")}%`;
    list = list.or(`member_id.ilike.${like},name.ilike.${like},email.ilike.${like}`);
  }
  const [{ data: rows, count }, { data: stats }, { data: ev }] = await Promise.all([
    list,
    supabase.rpc("register_stats", { p_event: id }),
    supabase.from("events").select("register_label, register_group_label, allow_blank_choice, closes_at").eq("id", id).single(),
  ]);

  const groups = ((stats as { group_name: string | null; registered: number; voted: number; blocked: number }[] | null) ?? []).map((g) => ({
    name: g.group_name ?? "No group",
    registered: Number(g.registered),
    voted: Number(g.voted),
    blocked: Number(g.blocked),
  }));
  const totals = groups.reduce((a, g) => ({ registered: a.registered + g.registered, voted: a.voted + g.voted, blocked: a.blocked + g.blocked }), { registered: 0, voted: 0, blocked: 0 });
  const now = new Date();
  const voters: RegisterVoter[] = (rows ?? []).map((r) => ({
    id: r.id,
    memberId: r.member_id,
    name: r.name,
    group: r.group_name,
    email: r.email,
    phone: r.phone,
    blocked: r.blocked,
    blockedReason: r.blocked_reason,
    voted: r.voted_at ? (sameDay(r.voted_at, now, tz) ? timeOnly(r.voted_at, tz) : dateTime(r.voted_at, tz)) : null,
  }));
  const locked = !["draft", "scheduled"].includes(event.status);
  const statusLine =
    event.status === "draft" ? "Not published · add everyone who can vote" : event.status === "scheduled" ? "Published · changes allowed until voting opens" : event.status === "closed" ? "Voting has closed · turnout is final" : `Voting is open${ev?.closes_at ? ` · closes ${dayTime(ev.closes_at, tz)}` : ""}`;

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="register">
      <RegisterView
        event={{ id, status: event.status, statusLine }}
        settings={{ label: ev?.register_label ?? "Member ID", groupLabel: ev?.register_group_label ?? null, allowSkip: ev?.allow_blank_choice ?? false }}
        totals={totals}
        groups={groups.filter((g) => g.name !== "No group" || groups.length === 1)}
        voters={voters}
        count={count ?? 0}
        page={page}
        pageSize={PAGE}
        query={q}
        canEdit={canEdit}
        locked={locked}
        added={sp.added && /^\d+$/.test(sp.added) ? Number(sp.added) : undefined}
      />
    </EventShell>
  );
}

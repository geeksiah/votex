import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { sameDay, timeOnly, dateTime } from "@/lib/when";
import { AttendeesView, type Attendee } from "./attendees-view";

export const metadata: Metadata = { title: "Attendees" };
export const dynamic = "force-dynamic";

const PAGE = 200;

// O11 · Attendees: every issued ticket, who bought it, and whether it was checked in.
export default async function AttendeesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; page?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/tickets/attendees`);
  if (event.type === "election") notFound();
  const { tz } = countryZone(organiser.country);
  const q = (sp.q ?? "").trim().slice(0, 60);
  const page = Math.max(0, Number(sp.page) || 0);

  let orderIds: string[] | null = null;
  if (q) {
    const like = `%${q.replace(/[%_,()]/g, " ")}%`;
    const { data } = await supabase.from("ticket_orders").select("id").eq("event_id", id).or(`buyer_name.ilike.${like},buyer_phone.ilike.${like},buyer_email.ilike.${like},reference.ilike.${like}`).limit(500);
    orderIds = (data ?? []).map((o) => o.id);
  }
  let list = supabase
    .from("tickets")
    .select("id, code, number, of_count, holder_name, checked_in_at, gate, ticket_types(name), ticket_orders(reference, buyer_phone, buyer_email, status, amount_minor)", { count: "exact" })
    .eq("event_id", id)
    .order("holder_name")
    .order("number")
    .range(page * PAGE, page * PAGE + PAGE - 1);
  if (q) {
    const code = q.toUpperCase().replace(/[^0-9A-Z]/g, "");
    const codeLike = code.startsWith("TK") && code.length >= 6 ? `TK-${code.slice(2, 6)}${code.length > 6 ? `-${code.slice(6, 10)}` : ""}%` : null;
    list = orderIds?.length ? list.or(`order_id.in.(${orderIds.join(",")})${codeLike ? `,code.ilike.${codeLike}` : ""}`) : codeLike ? list.ilike("code", codeLike) : list.eq("id", "00000000-0000-0000-0000-000000000000");
  }
  const [{ data: rows, count }, { data: stats }] = await Promise.all([list, supabase.rpc("ticket_stats", { p_event: id })]);
  const totals = ((stats as { paid: number; checked_in: number }[] | null) ?? []).reduce((a, s) => ({ paid: a.paid + Number(s.paid), checkedIn: a.checkedIn + Number(s.checked_in) }), { paid: 0, checkedIn: 0 });
  const now = new Date();
  const attendees: Attendee[] = (rows ?? []).map((r) => {
    const o = r.ticket_orders as unknown as { reference: string; buyer_phone: string | null; buyer_email: string | null; status: string; amount_minor: number };
    return {
      id: r.id,
      name: r.holder_name,
      type: (r.ticket_types as unknown as { name: string }).name,
      code: r.code,
      number: r.number,
      of: r.of_count,
      phone: o.buyer_phone,
      email: o.buyer_email,
      reference: o.reference,
      refunded: o.status === "refunded",
      checkedIn: r.checked_in_at ? `${sameDay(r.checked_in_at, now, tz) ? timeOnly(r.checked_in_at, tz) : dateTime(r.checked_in_at, tz)}${r.gate ? ` · ${r.gate}` : ""}` : null,
    };
  });

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="tickets">
      <AttendeesView eventId={id} attendees={attendees} count={count ?? 0} page={page} pageSize={PAGE} query={q} totals={totals} isOwner={role === "owner"} />
    </EventShell>
  );
}

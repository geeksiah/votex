import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { dayTime } from "@/lib/when";
import { TicketsView, type TicketTypeRow } from "./tickets-view";

export const metadata: Metadata = { title: "Tickets" };
export const dynamic = "force-dynamic";

// O11 · Tickets: ticket types with stock, sales and free votes; the show night; links to attendees and
// the scanner.
export default async function TicketsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/tickets`);
  if (event.type === "election") notFound();
  const { tz } = countryZone(organiser.country);
  const canEdit = role === "owner" || role === "admin";
  const [{ data: types }, { data: stats }, { data: ev }] = await Promise.all([
    supabase
      .from("ticket_types")
      .select("id, name, description, price_minor, quantity, sold, max_per_order, sales_open_at, sales_close_at, votes_included, show_remaining, visible")
      .eq("event_id", id)
      .order("position")
      .order("created_at"),
    supabase.rpc("ticket_stats", { p_event: id }),
    supabase.from("events").select("name, type, opens_at, venue, venue_address, show_name, show_starts_at, show_ends_at, doors_open_at, payout_ok:tenants(payout_subaccount)").eq("id", id).single(),
  ]);
  const statBy = new Map(((stats as { ticket_type_id: string; paid: number; revenue_minor: number; checked_in: number; votes_given: number }[] | null) ?? []).map((s) => [s.ticket_type_id, s]));
  const now = Date.now();
  const rows: TicketTypeRow[] = (types ?? []).map((t) => {
    const s = statBy.get(t.id);
    const state = !t.visible
      ? "hidden"
      : t.sold >= t.quantity
        ? "sold_out"
        : t.sales_open_at && new Date(t.sales_open_at).getTime() > now
          ? "not_yet"
          : t.sales_close_at && new Date(t.sales_close_at).getTime() <= now
            ? "ended"
            : "on_sale";
    return {
      id: t.id,
      name: t.name,
      description: t.description,
      priceMinor: Number(t.price_minor),
      quantity: t.quantity,
      sold: t.sold,
      paid: Number(s?.paid ?? 0),
      maxPerOrder: t.max_per_order,
      salesOpenAt: t.sales_open_at,
      salesCloseAt: t.sales_close_at,
      votesIncluded: t.votes_included,
      showRemaining: t.show_remaining,
      visible: t.visible,
      state,
      opensLabel: t.sales_open_at ? dayTime(t.sales_open_at, tz) : null,
    };
  });
  const totals = ((stats as { paid: number; revenue_minor: number; checked_in: number; votes_given: number; quantity: number }[] | null) ?? []).reduce(
    (a, s) => ({ paid: a.paid + Number(s.paid), revenue: a.revenue + Number(s.revenue_minor), checkedIn: a.checkedIn + Number(s.checked_in), votes: a.votes + Number(s.votes_given), capacity: a.capacity + Number(s.quantity) }),
    { paid: 0, revenue: 0, checkedIn: 0, votes: 0, capacity: 0 },
  );
  const startsAt = ev?.show_starts_at ?? (ev?.type === "tickets" ? ev?.opens_at : null) ?? null;
  const subtitle = [ev?.show_name ?? (ev?.type === "tickets" ? null : "Show night not set"), startsAt ? dayTime(startsAt, tz) : null, ev?.venue].filter(Boolean).join(" · ");
  const payoutReady = Boolean((ev?.payout_ok as unknown as { payout_subaccount: string | null } | null)?.payout_subaccount);

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="tickets">
      <TicketsView
        event={{ id, type: event.type, currency: event.currency, status: event.status, subtitle, payoutReady, tz }}
        show={{
          name: ev?.show_name ?? null,
          startsAt: ev?.show_starts_at ?? null,
          endsAt: ev?.show_ends_at ?? null,
          doorsAt: ev?.doors_open_at ?? null,
          venue: ev?.venue ?? null,
          address: ev?.venue_address ?? null,
          usesEventStart: ev?.type === "tickets",
        }}
        types={rows}
        totals={totals}
        canEdit={canEdit}
      />
    </EventShell>
  );
}

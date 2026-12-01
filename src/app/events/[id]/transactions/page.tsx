import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { formatMoney } from "@/lib/money";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { MAX_SHOWN, PAGE, countOrders, ordersQuery, readFilter, readQuery, searchFilter, toTxRow } from "./data";
import { TransactionsView, type TransactionsData } from "./transactions-view";

export const metadata: Metadata = { title: "Transactions" };
export const dynamic = "force-dynamic";

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);

export default async function TransactionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; q?: string; n?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/transactions`);
  if (event.type !== "paid_voting") redirect(`/events/${id}/overview`);

  const { tz } = countryZone(organiser.country);
  const filter = readFilter(sp.status);
  const query = readQuery(sp.q);
  const shown = Math.min(MAX_SHOWN, Math.max(PAGE, Math.ceil((Number(sp.n) || PAGE) / PAGE) * PAGE));
  const or = await searchFilter(supabase, id, query);

  const [list, all, paid, pending, failed, paidEver, stats] = await Promise.all([
    ordersQuery(supabase, id, filter, or, true).range(0, shown - 1),
    countOrders(supabase, id, "all", or),
    countOrders(supabase, id, "paid", or),
    countOrders(supabase, id, "pending", or),
    countOrders(supabase, id, "failed", or),
    or ? countOrders(supabase, id, "paid", null) : Promise.resolve(null),
    supabase.rpc("event_overview_stats", { p_event: id }),
  ]);
  if (list.error) throw new Error("Could not load payments");

  const now = new Date();
  const paidCount = paidEver ? (paidEver.count ?? 0) : (paid.count ?? 0);
  const revenue = Number((stats.data as { revenue_minor: number }[] | null)?.[0]?.revenue_minor ?? 0);
  const canSeeFees = role === "owner" || role === "admin" || role === "finance";

  const data: TransactionsData = {
    rows: (list.data ?? []).map((o) => toTxRow(o, tz, now)),
    total: list.count ?? 0,
    counts: { all: all.count ?? 0, paid: paid.count ?? 0, pending: pending.count ?? 0, failed: failed.count ?? 0 },
    filter,
    query,
    shown,
    maxShown: MAX_SHOWN,
    summary: paidCount
      ? `${num(paidCount)} ${paidCount === 1 ? "payment" : "payments"} · ${formatMoney({ minor: revenue, currency: event.currency })} paid`
      : "No payments yet",
    currency: event.currency,
    canSeeFees,
    canRefund: role === "owner",
    eventId: id,
    exportUrl: `/events/${id}/transactions/export`,
    next:
      event.status === "draft"
        ? { line: "Payments start once the event is published and voting opens.", label: "Finish and publish", href: `/events/${id}/overview` }
        : event.status === "scheduled" || event.status === "live"
          ? { line: "Share the voting link so fans can start paying for votes.", label: "Share the link", href: `/events/${id}/share` }
          : null,
  };

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="transactions">
      <TransactionsView data={data} />
    </EventShell>
  );
}

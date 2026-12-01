import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { dateOnly, dateTime, maskPayer, sameDay, timeOnly } from "@/lib/when";
import { plainFailure, type TxFilter, type TxRow, type TxStatus } from "./rows";

// Reading payments for O14 Transactions and its CSV export. Everything goes through the signed-in
// person's session, so row-level security decides what they can read (Paystack fees: owners, admins, finance).

type Supabase = NonNullable<Awaited<ReturnType<typeof createClient>>>;

export const PAGE = 50;
export const MAX_SHOWN = 1000;

const SELECT =
  "id, reference, created_at, paid_at, votes, amount_minor, fee_minor, currency, method, channel, status, paid_with, payer_key, failure_reason, contestants(name), categories(name), payments(provider_fee_minor)";

type DbOrder = {
  id: string;
  reference: string;
  created_at: string;
  paid_at: string | null;
  votes: number;
  amount_minor: number | string;
  fee_minor: number | string;
  currency: string;
  method: "mobile_money" | "card";
  channel: string;
  status: "pending" | "paid" | "failed" | "abandoned" | "refunded";
  paid_with: string | null;
  payer_key: string | null;
  failure_reason: string | null;
  contestants: { name: string } | null;
  categories: { name: string } | null;
  payments: { provider_fee_minor: number | string | null } | { provider_fee_minor: number | string | null }[] | null;
};

export function readFilter(v: string | undefined): TxFilter {
  return v === "paid" || v === "pending" || v === "failed" ? v : "all";
}

export function readQuery(v: string | undefined): string {
  return (v ?? "").trim().slice(0, 60);
}

/**
 * The search as a PostgREST "or" filter: a reference ("VX-3QF9"), the last digits of a phone ("318"),
 * or a contestant's name. Only safe characters reach the filter string; names are matched separately.
 */
export async function searchFilter(supabase: Supabase, eventId: string, q: string): Promise<string | null> {
  if (!q) return null;
  const parts: string[] = [];
  if (/^[A-Za-z0-9-]{2,}$/.test(q)) parts.push(`reference.ilike.*${q.toUpperCase()}*`);
  const compact = q.replace(/[\s-]/g, "");
  if (/^\+?\d{3,15}$/.test(compact)) {
    let digits = compact.replace(/^\+/, "");
    if (digits.startsWith("233")) digits = digits.slice(3);
    else if (digits.startsWith("0")) digits = digits.slice(1);
    if (digits.length >= 3) parts.push(`payer_key.like.*${digits.slice(-3)} #*`);
  }
  if (q.length >= 2) {
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const { data } = await supabase.from("contestants").select("id").eq("event_id", eventId).ilike("name", like).limit(100);
    const ids = ((data as { id: string }[] | null) ?? []).map((c) => c.id).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (ids.length) parts.push(`contestant_id.in.(${ids.join(",")})`);
  }
  // Nothing searchable: match nothing rather than everything.
  return parts.length ? parts.join(",") : "id.is.null";
}

/** Orders for the screen or the export, newest first. "All" leaves out checkouts the voter left. */
export function ordersQuery(supabase: Supabase, eventId: string, filter: TxFilter, or: string | null, count = false) {
  let q = supabase
    .from("vote_orders")
    .select(SELECT, count ? { count: "exact" } : undefined)
    .eq("event_id", eventId);
  q = filter === "all" ? q.neq("status", "abandoned") : q.eq("status", filter);
  if (or) q = q.or(or);
  return q.order("created_at", { ascending: false }).order("id", { ascending: false });
}

/** Number of orders with a status (or all but abandoned), with the same search. */
export function countOrders(supabase: Supabase, eventId: string, filter: TxFilter, or: string | null) {
  let q = supabase.from("vote_orders").select("id", { count: "exact", head: true }).eq("event_id", eventId);
  q = filter === "all" ? q.neq("status", "abandoned") : q.eq("status", filter);
  if (or) q = q.or(or);
  return q;
}

const dayMonth = (iso: string, tz: string, now: Date) => {
  const sameYear = new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: tz }).format(new Date(iso)) === new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: tz }).format(now);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: tz }).format(new Date(iso));
};

export function toTxRow(raw: unknown, tz: string, now: Date): TxRow {
  const o = raw as DbOrder;
  const pay = Array.isArray(o.payments) ? o.payments[0] : o.payments;
  const fee = pay?.provider_fee_minor;
  const status: TxStatus = o.status === "paid" ? "paid" : o.status === "pending" ? "pending" : o.status === "refunded" ? "refunded" : "failed";
  const today = sameDay(o.created_at, now, tz);
  const time = timeOnly(o.created_at, tz);
  return {
    id: o.id,
    reference: o.reference,
    when: `${today ? "Today" : dayMonth(o.created_at, tz, now)}, ${time}`,
    short: today ? time : dayMonth(o.created_at, tz, now),
    date: dateOnly(o.created_at, tz),
    time,
    startedLabel: dateTime(o.created_at, tz),
    paidLabel: o.paid_at ? dateTime(o.paid_at, tz) : null,
    voter: maskPayer(o.payer_key),
    contestant: o.contestants?.name ?? "Removed contestant",
    category: o.categories?.name ?? "Removed category",
    votes: o.votes,
    amountMinor: Number(o.amount_minor),
    feeMinor: Number(o.fee_minor),
    providerFeeMinor: fee === null || fee === undefined ? null : Number(fee),
    currency: o.currency.trim(),
    method: o.method,
    channel: o.channel,
    status,
    paidWith: o.paid_with,
    failure: status === "failed" ? plainFailure(o.failure_reason ?? (o.status === "abandoned" ? "abandoned" : null)) : null,
  };
}

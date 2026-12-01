import "server-only";
import { cache } from "react";
import { createClient } from "./supabase/server";

// Ticket types voters can buy (B8). Read through the public rules: visible types of published events.
export type PublicTicketType = {
  id: string;
  name: string;
  description: string | null;
  priceMinor: number;
  left: number;
  maxPerOrder: number;
  votesIncluded: number;
  showRemaining: boolean;
  state: "on_sale" | "sold_out" | "not_yet" | "ended";
  opensAt: string | null;
};

export const getTicketTypes = cache(async (eventId: string): Promise<PublicTicketType[]> => {
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("ticket_types")
    .select("id, name, description, price_minor, quantity, sold, max_per_order, votes_included, show_remaining, sales_open_at, sales_close_at")
    .eq("event_id", eventId)
    .order("position")
    .order("created_at");
  const now = Date.now();
  return (data ?? []).map((t) => {
    const left = Math.max(0, t.quantity - t.sold);
    const state = left === 0 ? "sold_out" : t.sales_open_at && new Date(t.sales_open_at).getTime() > now ? "not_yet" : t.sales_close_at && new Date(t.sales_close_at).getTime() <= now ? "ended" : "on_sale";
    return {
      id: t.id,
      name: t.name,
      description: t.description,
      priceMinor: Number(t.price_minor),
      left,
      maxPerOrder: Math.min(t.max_per_order, left),
      votesIncluded: t.votes_included,
      showRemaining: t.show_remaining,
      state,
      opensAt: t.sales_open_at,
    };
  });
});

export type TicketOrderView = {
  reference: string;
  status: "pending" | "paid" | "failed" | "abandoned" | "refunded";
  buyerName: string;
  amountMinor: number;
  currency: string;
  paidWith: string | null;
  paidAt: string | null;
  createdAt: string;
  failureReason: string | null;
  slug: string;
  tickets: { code: string; number: number; of: number; type: string; votesLeft: number; checkedInAt: string | null }[];
};

export async function getTicketOrder(reference: string): Promise<TicketOrderView | null> {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase.rpc("ticket_order_view", { p_reference: reference });
  const rows = (data as Record<string, unknown>[] | null) ?? [];
  const o = rows[0];
  if (!o) return null;
  return {
    reference,
    status: o.status as TicketOrderView["status"],
    buyerName: String(o.buyer_name),
    amountMinor: Number(o.amount_minor),
    currency: String(o.currency),
    paidWith: (o.paid_with as string | null) ?? null,
    paidAt: (o.paid_at as string | null) ?? null,
    createdAt: String(o.created_at),
    failureReason: (o.failure_reason as string | null) ?? null,
    slug: String(o.event_slug),
    tickets: rows
      .filter((r) => r.code)
      .map((r) => ({ code: String(r.code), number: Number(r.number), of: Number(r.of_count), type: String(r.ticket_type), votesLeft: Number(r.votes_left), checkedInAt: (r.checked_in_at as string | null) ?? null })),
  };
}

export const TICKET_REFERENCE = /^TK-[0-9A-F]{12}$/;

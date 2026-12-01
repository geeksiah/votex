"use server";

import { revalidatePath } from "next/cache";
import { requireOrganiser } from "@/lib/organiser";
import { paystackKey } from "@/lib/paystack";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// O11 · Tickets. Ticket types and the show night are saved with the signed-in person's session, so the
// database rules decide (owners and admins). Refunds go through Paystack first, like vote refunds.

export type TicketTypeInput = {
  name: string;
  description: string | null;
  priceMinor: number;
  quantity: number;
  maxPerOrder: number;
  salesOpenAt: string | null;
  salesCloseAt: string | null;
  votesIncluded: number;
  showRemaining: boolean;
  visible: boolean;
};

const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const friendly = (m: string) =>
  /duplicate/i.test(m) ? "A ticket type with this name already exists." : /sold or held/i.test(m) ? m : m.length < 90 && !/violates|syntax|column|relation|function|policy/i.test(m) ? m : "Not saved. Try again.";

function clean(t: TicketTypeInput) {
  const name = String(t.name ?? "").trim().slice(0, 60);
  if (!name) return { error: "Enter a name, like VIP" } as const;
  const price = Math.round(Number(t.priceMinor));
  const qty = Math.round(Number(t.quantity));
  const max = Math.round(Number(t.maxPerOrder));
  if (!Number.isFinite(price) || price < 0) return { error: "Enter a price (0 for free)" } as const;
  if (!Number.isInteger(qty) || qty < 1) return { error: "Enter how many tickets there are" } as const;
  if (!Number.isInteger(max) || max < 1 || max > 100) return { error: "Most per order is 1 to 100" } as const;
  const votes = Math.max(0, Math.min(100_000, Math.round(Number(t.votesIncluded) || 0)));
  const open = t.salesOpenAt ? new Date(t.salesOpenAt) : null;
  const close = t.salesCloseAt ? new Date(t.salesCloseAt) : null;
  if (open && close && close <= open) return { error: "Sales must close after they open" } as const;
  return {
    row: {
      name,
      description: t.description?.trim().slice(0, 120) || null,
      price_minor: price,
      quantity: qty,
      max_per_order: max,
      sales_open_at: open?.toISOString() ?? null,
      sales_close_at: close?.toISOString() ?? null,
      votes_included: votes,
      show_remaining: Boolean(t.showRemaining),
      visible: t.visible !== false,
    },
  } as const;
}

async function ctx(eventId: string) {
  if (!isId(eventId)) return null;
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: e } = await supabase.from("events").select("id, tenant_id, type").eq("id", eventId).maybeSingle();
  if (!e || e.type === "election") return null;
  return { supabase, tenantId: e.tenant_id as string };
}

export async function saveTicketType(eventId: string, id: string | null, input: TicketTypeInput): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c) return { error: "Event not found" };
  const r = clean(input);
  if ("error" in r) return { error: r.error };
  if (id) {
    if (!isId(id)) return { error: "Ticket type not found" };
    const { error } = await c.supabase.from("ticket_types").update(r.row).eq("id", id).eq("event_id", eventId);
    if (error) return { error: friendly(error.message) };
  } else {
    const { count } = await c.supabase.from("ticket_types").select("id", { count: "exact", head: true }).eq("event_id", eventId);
    const { error } = await c.supabase.from("ticket_types").insert({ ...r.row, event_id: eventId, tenant_id: c.tenantId, position: count ?? 0 });
    if (error) return { error: friendly(error.message) };
  }
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

export async function deleteTicketType(eventId: string, id: string): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c || !isId(id)) return { error: "Ticket type not found" };
  const { data, error } = await c.supabase.from("ticket_types").delete().eq("id", id).eq("event_id", eventId).select("id");
  if (error) return { error: friendly(error.message) };
  if (!data?.length) return { error: "Tickets of this type were sold. Hide it instead." };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

export type ShowInput = { name: string | null; startsAt: string | null; endsAt: string | null; doorsAt: string | null; venue: string | null; address: string | null };

export async function saveShow(eventId: string, s: ShowInput): Promise<{ error?: string }> {
  const c = await ctx(eventId);
  if (!c) return { error: "Event not found" };
  const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);
  if (s.startsAt && s.endsAt && new Date(s.endsAt) <= new Date(s.startsAt)) return { error: "The end must be after the start" };
  const { error } = await c.supabase
    .from("events")
    .update({
      show_name: s.name?.trim().slice(0, 60) || null,
      show_starts_at: iso(s.startsAt),
      show_ends_at: iso(s.endsAt),
      doors_open_at: iso(s.doorsAt),
      venue: s.venue?.trim().slice(0, 120) || null,
      venue_address: s.address?.trim().slice(0, 160) || null,
    })
    .eq("id", eventId);
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

export async function refundTicketOrder(eventId: string, reference: string, reason: string): Promise<{ error?: string }> {
  const { user, role, organiser } = await requireOrganiser(`/events/${eventId}/tickets/attendees`);
  if (role !== "owner") return { error: "Only owners can refund" };
  if (!/^TK-[0-9A-F]{12}$/.test(reference)) return { error: "Order not found" };
  if (reason.trim().length < 3) return { error: "Enter a reason" };
  const db = adminClient();
  if (!db) return { error: "Not set up yet" };
  const { data: o } = await db.from("ticket_orders").select("id, status, tenant_id, event_id, amount_minor").eq("reference", reference).maybeSingle();
  if (!o || o.tenant_id !== organiser.id || o.event_id !== eventId) return { error: "Order not found" };
  if (o.status === "refunded") return {};
  if (o.status !== "paid") return { error: "Only paid orders can be refunded" };
  const used = await db.from("tickets").select("id", { count: "exact", head: true }).eq("order_id", o.id).not("checked_in_at", "is", null);
  if (used.count) return { error: "A ticket on this order was already used at the gate" };

  if (Number(o.amount_minor) > 0) {
    const key = paystackKey();
    if (!key) return { error: "Payments are not set up yet" };
    const res = await fetch("https://api.paystack.co/refund", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ transaction: reference, merchant_note: reason.slice(0, 200) }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    const body = res ? ((await res.json().catch(() => null)) as { status?: boolean; message?: string } | null) : null;
    if (!res || !body?.status) {
      if (!body?.message || !/already|fully refunded/i.test(body.message)) return { error: body?.message ?? "Paystack did not answer. Try again." };
    }
  }
  const { error } = await db.rpc("refund_ticket_order", { p_reference: reference, p_actor: user.id, p_reason: reason.trim() });
  if (error) return { error: "Refunded at Paystack, but not recorded. Try again to record it." };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

export type CheckResult = { result: "valid" | "used" | "wrong_event" | "refunded" | "not_found"; name?: string; type?: string; number?: number; of?: number; at?: string; gate?: string | null; error?: string };

export async function checkIn(eventId: string, code: string, gate: string): Promise<CheckResult> {
  if (!isId(eventId)) return { result: "not_found", error: "Event not found" };
  const supabase = await createClient();
  if (!supabase) return { result: "not_found", error: "Try again" };
  const { data, error } = await supabase.rpc("check_in_ticket", { p_event: eventId, p_code: code.slice(0, 40), p_gate: gate.slice(0, 40) });
  if (error) return { result: "not_found", error: "Sign in again to scan" };
  const r = (data as { result: CheckResult["result"]; holder_name: string | null; ticket_type: string | null; number: number | null; of_count: number | null; checked_in_at: string | null; gate: string | null }[])[0];
  if (!r) return { result: "not_found" };
  return { result: r.result, name: r.holder_name ?? undefined, type: r.ticket_type ?? undefined, number: r.number ?? undefined, of: r.of_count ?? undefined, at: r.checked_in_at ?? undefined, gate: r.gate };
}

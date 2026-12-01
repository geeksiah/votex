import "server-only";
import { adminClient } from "./supabase/admin";
import { paidWith, payerKey, verifyTransaction, type PaystackTransaction } from "./paystack";
import { sendSms } from "./sms";

// One path for crediting, used by the webhook and by the "Confirming" page when a webhook is late:
// ask Paystack for the transaction by reference, then let the database credit it (once) or mark it failed.
export type Settled = "credited" | "already" | "failed" | "pending" | "mismatch" | "unknown" | "unavailable";

const FAILED = new Set(["failed", "abandoned", "reversed"]);

export async function settleReference(reference: string): Promise<Settled> {
  const db = adminClient();
  if (!db) return "unavailable";
  let t: PaystackTransaction;
  try {
    t = await verifyTransaction(reference);
  } catch {
    return "pending";
  }
  if (t.reference !== reference) return "unknown";
  // TK- references are ticket orders; VX- references are vote orders. Same checks for both.
  const ticket = reference.startsWith("TK-");
  if (reference.startsWith("NM-")) {
    // Nomination fees: credited once, after the same checks; a failed payment leaves it waiting to pay.
    if (t.status !== "success") return FAILED.has(t.status) ? "failed" : "pending";
    const { data, error } = await db.rpc("credit_nomination", { p_reference: reference, p_provider_ref: String(t.id), p_amount_minor: t.amount, p_currency: t.currency, p_paid_with: paidWith(t) });
    if (error) throw new Error(`Crediting failed: ${error.message}`);
    return data as Settled;
  }
  if (t.status === "success") {
    const { data, error } = await db.rpc(ticket ? "credit_ticket_order" : "credit_vote_order", {
      p_reference: reference,
      p_provider_ref: String(t.id),
      p_amount_minor: t.amount,
      p_currency: t.currency,
      p_paid_at: t.paid_at ?? new Date().toISOString(),
      p_paid_with: paidWith(t),
      p_payer_key: payerKey(t),
      p_provider_fee_minor: t.fees ?? null,
      p_data: { channel: t.channel, gateway_response: t.gateway_response, id: t.id },
    });
    if (error) throw new Error(`Crediting failed: ${error.message}`);
    if (ticket && data === "credited") await textTickets(reference);
    return data as Settled;
  }
  if (FAILED.has(t.status)) {
    await db.rpc(ticket ? "fail_ticket_order" : "fail_vote_order", { p_reference: reference, p_reason: t.gateway_response ?? t.status });
    return "failed";
  }
  return "pending";
}

/** Vote orders look like VX-3QF9D7K2; ticket orders TK-4F8Q2C1A9B7E; nomination fees NM-…. */
export const ORDER_REFERENCE = /^(VX-[0-9A-Z]{8}|TK-[0-9A-F]{12}|NM-[0-9A-F]{12})$/;

/** Paid tickets: a text with the tickets link, when the buyer gave a phone and the organiser has SMS. Never blocks crediting. */
async function textTickets(reference: string): Promise<void> {
  try {
    const db = adminClient();
    if (!db) return;
    const { data: o } = await db
      .from("ticket_orders")
      .select("tenant_id, event_id, buyer_phone, events(name, slug)")
      .eq("reference", reference)
      .maybeSingle<{ tenant_id: string; event_id: string; buyer_phone: string | null; events: { name: string; slug: string } | null }>();
    if (!o?.buyer_phone || !o.events) return;
    const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
    const name = o.events.name.length > 40 ? `${o.events.name.slice(0, 37)}...` : o.events.name;
    await sendSms({ tenantId: o.tenant_id, eventId: o.event_id, to: o.buyer_phone, kind: "ticket", text: `Your ${name} tickets: ${site}/${o.events.slug}/t/${reference}` });
  } catch {
    // A missed text is not a missed payment: the tickets page and email still work.
  }
}

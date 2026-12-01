"use server";

import { revalidatePath } from "next/cache";
import { requireOrganiser } from "./organiser";
import { paystackKey } from "./paystack";
import { adminClient } from "./supabase/admin";

// O14 Refund. Owner only. Paystack refunds the voter first; only then are the votes taken back out of
// the ledger (a reversal row with the reason and who did it). The refund comes out of the organiser's
// next settlement (master plan §5).
export async function refundVote(eventId: string, reference: string, reason: string): Promise<{ error?: string }> {
  const { user, role, organiser } = await requireOrganiser(`/events/${eventId}/transactions`);
  if (role !== "owner") return { error: "Only owners can refund" };
  if (!/^VX-[0-9A-Z]{8}$/.test(reference)) return { error: "Payment not found" };
  if (reason.trim().length < 3) return { error: "Enter a reason" };
  const key = paystackKey();
  const db = adminClient();
  if (!key || !db) return { error: "Payments are not set up yet" };

  const { data: o } = await db.from("vote_orders").select("status, tenant_id, event_id").eq("reference", reference).maybeSingle();
  if (!o || o.tenant_id !== organiser.id || o.event_id !== eventId) return { error: "Payment not found" };
  if (o.status === "refunded") return {};
  if (o.status !== "paid") return { error: "Only paid votes can be refunded" };

  const res = await fetch("https://api.paystack.co/refund", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ transaction: reference, merchant_note: reason.slice(0, 200) }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const body = res ? ((await res.json().catch(() => null)) as { status?: boolean; message?: string } | null) : null;
  if (!res || !body?.status) {
    // Already refunded at Paystack (e.g. from their dashboard): still record it here.
    if (!body?.message || !/already|fully refunded/i.test(body.message)) return { error: body?.message ?? "Paystack did not answer. Try again." };
  }

  const { error } = await db.rpc("refund_vote_order", { p_reference: reference, p_actor: user.id, p_reason: reason.trim() });
  if (error) return { error: "Refunded at Paystack, but not recorded. Try again to record it." };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

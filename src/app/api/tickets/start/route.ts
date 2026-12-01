import { NextResponse } from "next/server";
import { initializeCheckout, paystackKey } from "@/lib/paystack";
import { createClient } from "@/lib/supabase/server";

// B8 "Pay": the database checks stock, limits and the sales window, holds the seats and sets the price.
// Free orders are issued at once; paid ones open Paystack's hosted checkout for the chosen method.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Started = { reference: string; status: string; amount_minor: number; fee_minor: number; currency: string; subaccount: string | null; event_slug: string };

export async function POST(req: Request) {
  let b: { eventId?: string; items?: { type: string; quantity: number }[]; name?: string; phone?: string; email?: string; method?: string; channel?: string };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Try again" }, { status: 400 });
  }
  if (!b.eventId || !UUID.test(b.eventId)) return NextResponse.json({ error: "Event not found" }, { status: 400 });
  const items = (Array.isArray(b.items) ? b.items : []).filter((i) => i && UUID.test(String(i.type)) && Number.isInteger(i.quantity) && i.quantity > 0 && i.quantity <= 100).slice(0, 20);
  if (!items.length) return NextResponse.json({ error: "Choose at least one ticket" }, { status: 400 });
  const method = b.method === "card" ? "card" : b.method === "mobile_money" ? "mobile_money" : null;

  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Try again" }, { status: 503 });
  const { data, error } = await supabase.rpc("start_ticket_order", {
    p_event: b.eventId,
    p_items: items,
    p_name: String(b.name ?? "").slice(0, 80),
    p_phone: String(b.phone ?? "").slice(0, 20),
    p_email: String(b.email ?? "").slice(0, 254),
    p_method: method,
    p_channel: b.channel === "embed" ? "embed" : "web",
  });
  const o = (data as Started[] | null)?.[0];
  if (error || !o) return NextResponse.json({ error: error?.message && error.message.length < 90 ? error.message : "Try again" }, { status: 409 });

  const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || new URL(req.url).origin;
  const ticketsUrl = `/${o.event_slug}/t/${o.reference}${b.channel === "embed" ? "?embed=1" : ""}`;
  if (o.status === "paid") return NextResponse.json({ reference: o.reference, url: ticketsUrl });
  if (!paystackKey() || !o.subaccount || !method) return NextResponse.json({ error: "Payments are not set up yet. Try again later." }, { status: 503 });
  try {
    const checkout = await initializeCheckout({
      reference: o.reference,
      amountMinor: Number(o.amount_minor),
      currency: o.currency,
      email: String(b.email).trim().toLowerCase(),
      method,
      subaccount: o.subaccount,
      feeMinor: Number(o.fee_minor),
      callbackUrl: `${origin}${ticketsUrl}`,
      metadata: { reference: o.reference, kind: "tickets", event_id: b.eventId },
    });
    return NextResponse.json({ reference: o.reference, url: checkout.authorization_url });
  } catch {
    return NextResponse.json({ error: "Could not reach the payment page. Try again." }, { status: 502 });
  }
}

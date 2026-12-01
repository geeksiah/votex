import { NextResponse } from "next/server";
import { initializeCheckout, paystackKey } from "@/lib/paystack";
import { createClient } from "@/lib/supabase/server";

// A3 "Pay": the database checks the event, contestant and amount and sets the price; then Paystack
// opens its hosted checkout for the chosen method. The browser only ever sends ids and a vote count.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Order = { reference: string; amount_minor: number; fee_minor: number; currency: string; subaccount: string; event_slug: string };

export async function POST(req: Request) {
  let body: { categoryId?: string; contestantId?: string; votes?: number; method?: string; channel?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Try again" }, { status: 400 });
  }
  const { categoryId, contestantId, votes, method, channel } = body;
  if (!categoryId || !UUID.test(categoryId) || !contestantId || !UUID.test(contestantId)) return NextResponse.json({ error: "Contestant not found" }, { status: 400 });
  if (typeof votes !== "number" || !Number.isInteger(votes) || votes < 1 || votes > 100_000) return NextResponse.json({ error: "Choose between 1 and 100,000 votes" }, { status: 400 });
  if (method !== "mobile_money" && method !== "card") return NextResponse.json({ error: "Choose mobile money or card" }, { status: 400 });
  if (!paystackKey()) return NextResponse.json({ error: "Payments are not set up yet. Try again later." }, { status: 503 });

  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Try again" }, { status: 503 });
  const { data, error } = await supabase.rpc("start_vote_order", {
    p_category: categoryId,
    p_contestant: contestantId,
    p_votes: votes,
    p_method: method,
    p_channel: channel === "embed" ? "embed" : "web",
  });
  const order = (data as Order[] | null)?.[0];
  if (error || !order) return NextResponse.json({ error: error?.message && error.message.length < 80 ? error.message : "Try again" }, { status: 409 });

  const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || new URL(req.url).origin;
  try {
    const checkout = await initializeCheckout({
      reference: order.reference,
      amountMinor: Number(order.amount_minor),
      currency: order.currency,
      email: `voter+${order.reference.toLowerCase()}@votex.eventpeepo.com`,
      method,
      subaccount: order.subaccount,
      feeMinor: Number(order.fee_minor),
      callbackUrl: `${origin}/${order.event_slug}/r/${order.reference}${channel === "embed" ? "?embed=1" : ""}`,
      metadata: { reference: order.reference, votes, category_id: categoryId, contestant_id: contestantId },
    });
    return NextResponse.json({ reference: order.reference, url: checkout.authorization_url });
  } catch {
    return NextResponse.json({ error: "Could not reach the payment page. Try again." }, { status: 502 });
  }
}

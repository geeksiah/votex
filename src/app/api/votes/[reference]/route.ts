import { NextResponse } from "next/server";
import { settleReference } from "@/lib/settle";
import { createClient } from "@/lib/supabase/server";

// A4 "Confirming your payment": the page polls this. While the order is still pending after a few
// seconds, ask Paystack directly in case the webhook is late (late MoMo approvals).
export const dynamic = "force-dynamic";

type Status = { status: string; votes: number; amount_minor: number; currency: string; paid_with: string | null; paid_at: string | null; created_at: string; failure_reason: string | null };

export async function GET(req: Request, { params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const ref = reference.toUpperCase();
  if (!/^VX-[0-9A-Z]{8}$/.test(ref)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const read = async () => ((await supabase.rpc("vote_order_status", { p_reference: ref })).data as Status[] | null)?.[0] ?? null;
  let o = await read();
  if (!o) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const check = new URL(req.url).searchParams.get("check") === "1";
  const age = Date.now() - new Date(o.created_at).getTime();
  if (o.status === "pending" && (check || age > 8_000)) {
    try {
      const r = await settleReference(ref);
      if (r !== "pending") o = (await read()) ?? o;
    } catch {
      // Keep showing "Confirming"; the next poll tries again.
    }
  }
  return NextResponse.json(
    { status: o.status, votes: o.votes, amountMinor: Number(o.amount_minor), currency: o.currency, paidWith: o.paid_with, paidAt: o.paid_at, failureReason: o.failure_reason },
    { headers: { "Cache-Control": "no-store" } },
  );
}

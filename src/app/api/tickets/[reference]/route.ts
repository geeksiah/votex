import { NextResponse } from "next/server";
import { settleReference } from "@/lib/settle";
import { TICKET_REFERENCE, getTicketOrder } from "@/lib/tickets";

// B8 confirming: the tickets page polls this. While still pending after a few seconds, ask Paystack
// directly in case the webhook is late.
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ reference: string }> }) {
  const ref = (await params).reference.toUpperCase();
  if (!TICKET_REFERENCE.test(ref)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let o = await getTicketOrder(ref);
  if (!o) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const check = new URL(req.url).searchParams.get("check") === "1";
  if (o.status === "pending" && (check || Date.now() - new Date(o.createdAt).getTime() > 8_000)) {
    try {
      if ((await settleReference(ref)) !== "pending") o = (await getTicketOrder(ref)) ?? o;
    } catch {
      // Keep confirming; the next poll tries again.
    }
  }
  return NextResponse.json({ status: o.status, failureReason: o.failureReason, count: o.tickets.length }, { headers: { "Cache-Control": "no-store" } });
}

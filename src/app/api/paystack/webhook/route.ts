import { NextResponse } from "next/server";
import { validSignature } from "@/lib/paystack";
import { ORDER_REFERENCE, settleReference } from "@/lib/settle";

// Paystack webhook. Checks the signature, then re-checks the transaction with Paystack by reference
// before the database credits it. Safe to receive many times: each reference is credited once.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-paystack-signature"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let event: { event?: string; data?: { reference?: string } };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const ref = event.data?.reference;
  if (!ref || !ORDER_REFERENCE.test(ref)) return NextResponse.json({ ok: true });
  if (event.event === "charge.success" || event.event === "charge.failed") {
    try {
      await settleReference(ref);
    } catch {
      // Paystack retries on errors; the confirming page also re-checks.
      return NextResponse.json({ ok: false }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true });
}

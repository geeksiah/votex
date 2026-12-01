import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Receipt lookup: a reference maps to its event page, so the voter lands on their receipt.
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const ref = reference.toUpperCase();
  if (!/^VX-[0-9A-Z]{8}$/.test(ref)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const { data } = await supabase.rpc("vote_order_status", { p_reference: ref });
  const slug = (data as { event_slug: string }[] | null)?.[0]?.event_slug;
  if (!slug) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ slug }, { headers: { "Cache-Control": "no-store" } });
}

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Free votes that come with a ticket (O11 "Add free votes"): the voter types the ticket code on the
// vote screen. GET ?code= says how many are left; POST spends them on one contestant.
export const dynamic = "force-dynamic";

const CODE = /^TK-?[0-9A-F]{4}-?[0-9A-F]{4}$/i;
const norm = (c: string) => {
  const t = c.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return `TK-${t.slice(2, 6)}-${t.slice(6, 10)}`;
};

export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code")?.trim() ?? "";
  if (!CODE.test(code.replace(/\s/g, ""))) return NextResponse.json({ error: "Enter the code on your ticket, like TK-8F3A-91C2" }, { status: 400 });
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Try again" }, { status: 503 });
  const { data } = await supabase.rpc("ticket_votes_left", { p_code: norm(code.replace(/\s/g, "")) });
  const r = (data as { votes_left: number; event_id: string }[] | null)?.[0];
  if (!r) return NextResponse.json({ error: "No ticket has this code" }, { status: 404 });
  return NextResponse.json({ votesLeft: r.votes_left, eventId: r.event_id });
}

export async function POST(req: Request) {
  let b: { code?: string; categoryId?: string; contestantId?: string; votes?: number };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Try again" }, { status: 400 });
  }
  const code = String(b.code ?? "").replace(/\s/g, "");
  if (!CODE.test(code)) return NextResponse.json({ error: "Enter the code on your ticket" }, { status: 400 });
  if (!Number.isInteger(b.votes) || (b.votes as number) < 1) return NextResponse.json({ error: "Choose how many votes" }, { status: 400 });
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Try again" }, { status: 503 });
  const { data, error } = await supabase.rpc("spend_ticket_votes", { p_code: norm(code), p_category: b.categoryId, p_contestant: b.contestantId, p_votes: b.votes });
  if (error) return NextResponse.json({ error: error.message.length < 90 ? error.message : "Try again" }, { status: 409 });
  return NextResponse.json({ votesLeft: data as number });
}

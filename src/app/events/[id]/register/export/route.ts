import { NextResponse } from "next/server";
import { toCsv } from "@/lib/csv";
import { createClient } from "@/lib/supabase/server";

// O10 · Export: the register with who voted (never how). Read with the signed-in person's session, so
// only members of the event's organiser get rows.
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data: event } = await supabase.from("events").select("slug, register_label, register_group_label").eq("id", id).maybeSingle();
  if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const rows: string[][] = [[event.register_label, "Name", event.register_group_label ?? "Group", "Email", "Phone", "Status", "Voted at (UTC)", "Blocked reason"]];
  for (let from = 0; from < 200_000; from += 1000) {
    const { data, error } = await supabase
      .from("register_voters")
      .select("member_id, name, group_name, email, phone, blocked, blocked_reason, voted_at")
      .eq("event_id", id)
      .order("member_id")
      .range(from, from + 999);
    if (error) return NextResponse.json({ error: "Try again" }, { status: 500 });
    for (const r of data ?? []) rows.push([r.member_id, r.name, r.group_name ?? "", r.email ?? "", r.phone ?? "", r.voted_at ? "Voted" : r.blocked ? "Blocked" : "Not yet", r.voted_at ?? "", r.blocked_reason ?? ""]);
    if (!data || data.length < 1000) break;
  }
  if (rows.length === 1) {
    const { count } = await supabase.from("register_voters").select("id", { count: "exact", head: true }).eq("event_id", id);
    if (count === null) return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return new NextResponse(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.slug}-voter-register.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

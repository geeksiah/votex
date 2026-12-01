import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { countryZone } from "@/lib/zoned-time";
import { activityCsv, readActivityFilter } from "../entries";
import { loadActivity } from "../load";

// O19 "Export": the event's activity in the current filter as CSV. Owners and admins only, read with the
// signed-in person's session (never the admin client).
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  const { data: event } = await supabase.from("events").select("id, slug, tenant_id, currency").eq("id", id).maybeSingle();
  if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data: member } = await supabase
    .from("tenant_members")
    .select("role, tenants(country)")
    .eq("tenant_id", event.tenant_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!member) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (member.role !== "owner" && member.role !== "admin") {
    return NextResponse.json({ error: "Only owners and admins can see Activity." }, { status: 403 });
  }

  const filter = readActivityFilter(new URL(req.url).searchParams.get("kind"));
  const { tz } = countryZone((member.tenants as unknown as { country: string } | null)?.country ?? "GH");
  const { entries } = await loadActivity(supabase, {
    eventId: id,
    tenantId: event.tenant_id,
    userId,
    currency: event.currency,
    tz,
    filter,
    limit: 5000,
  });

  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const name = `${event.slug}-activity${filter === "all" ? "" : `-${filter}`}-${day}.csv`.replace(/[^A-Za-z0-9._-]/g, "-");
  return new NextResponse(activityCsv(entries), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

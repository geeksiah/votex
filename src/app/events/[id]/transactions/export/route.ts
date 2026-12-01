import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { countryZone } from "@/lib/zoned-time";
import { ordersQuery, readFilter, readQuery, searchFilter, toTxRow } from "../data";
import { transactionsCsv } from "../rows";

// O14 "Export": every payment in the current filter and search as CSV. Read with the signed-in person's
// session (never the admin client): only members of the event's organiser get rows, and only owners,
// admins and finance get the Paystack fee column.
export const dynamic = "force-dynamic";

const BATCH = 1000;
const LIMIT = 100_000;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  // Events are public once published, so membership is checked on its own.
  const { data: event } = await supabase.from("events").select("id, slug, tenant_id, type").eq("id", id).maybeSingle();
  if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data: member } = await supabase
    .from("tenant_members")
    .select("role, tenants(country)")
    .eq("tenant_id", event.tenant_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!member) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const url = new URL(req.url);
  const filter = readFilter(url.searchParams.get("status") ?? undefined);
  const query = readQuery(url.searchParams.get("q") ?? undefined);
  const or = await searchFilter(supabase, id, query);
  const { tz } = countryZone((member.tenants as unknown as { country: string } | null)?.country ?? "GH");
  const now = new Date();

  const rows = [];
  for (let from = 0; from < LIMIT; from += BATCH) {
    const { data, error } = await ordersQuery(supabase, id, filter, or).range(from, from + BATCH - 1);
    if (error) return NextResponse.json({ error: "Could not export. Try again." }, { status: 500 });
    rows.push(...(data ?? []).map((o) => toTxRow(o, tz, now)));
    if (!data || data.length < BATCH) break;
  }

  const withFee = ["owner", "admin", "finance"].includes(member.role as string);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  const name = `${event.slug}-transactions${filter === "all" ? "" : `-${filter}`}-${day}.csv`.replace(/[^A-Za-z0-9._-]/g, "-");
  return new NextResponse(transactionsCsv(rows, withFee), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

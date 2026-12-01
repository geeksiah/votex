import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { linkEmail, sendEmail } from "@/lib/email";
import { adminClient } from "@/lib/supabase/admin";
import { settleReference, type Settled } from "@/lib/settle";

// Backstop for payments the webhook missed and the voter stopped watching (closed the tab, lost data).
// Every few minutes a scheduler calls this with CRON_SECRET; each pending order between 2 minutes and
// 48 hours old is checked with Paystack and credited (once) or marked failed, through the same path
// the webhook uses.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BATCH = 40;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || secret.length < 24 || !got) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(req: Request) {
  if (!authorised(req)) return NextResponse.json({ ok: false }, { status: 401 });
  const db = adminClient();
  if (!db) return NextResponse.json({ ok: false, error: "Not set up" }, { status: 503 });

  const now = Date.now();
  const { data, error } = await db
    .from("vote_orders")
    .select("reference")
    .eq("status", "pending")
    .lt("created_at", new Date(now - 2 * 60_000).toISOString())
    .gt("created_at", new Date(now - 48 * 3_600_000).toISOString())
    .order("created_at", { ascending: true })
    .limit(BATCH);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  const { data: tickets } = await db
    .from("ticket_orders")
    .select("reference")
    .eq("status", "pending")
    .lt("created_at", new Date(now - 2 * 60_000).toISOString())
    .order("created_at", { ascending: true })
    .limit(BATCH);

  const { data: fees } = await db
    .from("nominations")
    .select("reference")
    .eq("status", "pending_payment")
    .lt("created_at", new Date(now - 2 * 60_000).toISOString())
    .gt("created_at", new Date(now - 24 * 3_600_000).toISOString())
    .limit(BATCH);

  const counts: Partial<Record<Settled | "error", number>> = {};
  for (const { reference } of [...(data ?? []), ...(tickets ?? []), ...(fees ?? [])]) {
    let r: Settled | "error";
    try {
      r = await settleReference(reference);
    } catch {
      r = "error";
    }
    counts[r] = (counts[r] ?? 0) + 1;
  }
  // Unpaid ticket orders older than 30 minutes give their seats back (after the check above, so a late
  // payment is credited first).
  const { data: expired } = await db.rpc("expire_ticket_orders");
  await db.rpc("expire_nominations");
  // USSD sessions end on the gateway after a few minutes; forget any left behind.
  await db.from("ussd_sessions").delete().lt("updated_at", new Date(Date.now() - 3_600_000).toISOString());

  // New fraud flags: email the owners and admins of the event once.
  const { data: flags } = await db.rpc("flags_to_notify");
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
  let flagged = 0;
  for (const f of (flags as { event_id: string; event_name: string; level: string; title: string; summary: string; emails: string[] }[] | null) ?? []) {
    for (const to of f.emails) {
      const ok = await sendEmail({
        to,
        ...linkEmail({
          event: f.event_name,
          heading: `${f.level === "high" ? "Needs a look now" : "Needs a look"}: ${f.title}`,
          line: `${f.summary}. The votes still count while you decide. You can mark it as fine, hold the votes until you check, or refund payments.`,
          button: "Review in Activity",
          url: `${site}/events/${f.event_id}/activity`,
          footer: "Sent by Votex because you are an owner or admin. Turn these alerts off in Event settings → Limits.",
        }),
      });
      if (ok) flagged++;
    }
  }
  return NextResponse.json({ ok: true, checked: (data?.length ?? 0) + (tickets?.length ?? 0) + (fees?.length ?? 0), expired: expired ?? 0, flagEmails: flagged, ...counts }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = run;
export const POST = run;

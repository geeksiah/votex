import { emailService } from "@/lib/email";
import { smsReady } from "@/lib/sms";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHead, Pill, PlatformShell, page } from "@/components/platform/platform-shell";
import { formatMoney } from "@/lib/money";
import { paystackKey } from "@/lib/paystack";
import { requireStaff } from "@/lib/platform";

export const metadata: Metadata = { title: "Platform" };
export const dynamic = "force-dynamic";

const TZ = "Africa/Accra";

// P8 · Today: money through Votex, live events, payments per hour, what needs staff, and services.
export default async function PlatformOverview() {
  const { db, staff } = await requireStaff("clients");
  const now = new Date();
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const endOfDay = new Date(start.getTime() + 86_400_000);
  const [{ data: paid }, { data: tickets }, { count: live }, { count: closing }, { count: waiting }, { data: flags }, { count: clients }] = await Promise.all([
    db.from("vote_orders").select("amount_minor, fee_minor, currency, paid_at").eq("status", "paid").gte("paid_at", start.toISOString()).limit(50000),
    db.from("ticket_orders").select("amount_minor, fee_minor, currency, paid_at").eq("status", "paid").gte("paid_at", start.toISOString()).limit(50000),
    db.from("events").select("id", { count: "exact", head: true }).eq("status", "live"),
    db.from("events").select("id", { count: "exact", head: true }).eq("status", "live").gte("closes_at", now.toISOString()).lt("closes_at", endOfDay.toISOString()),
    db.from("tenants").select("id", { count: "exact", head: true }).eq("verification_status", "waiting"),
    db.from("fraud_flags").select("level, summary").in("status", ["open", "held"]).order("level").limit(50),
    db.from("tenants").select("id", { count: "exact", head: true }),
  ]);
  const rows = [...(paid ?? []), ...(tickets ?? [])].filter((r) => r.currency === "GHS");
  const total = rows.reduce((s, r) => s + Number(r.amount_minor), 0);
  const fee = rows.reduce((s, r) => s + Number(r.fee_minor ?? 0), 0);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const r of rows) if (r.paid_at) hours[new Date(r.paid_at).getUTCHours()]! += 1;
  const nowHour = now.getUTCHours();
  const max = Math.max(1, ...hours);
  const money = (m: number) => formatMoney({ minor: m, currency: "GHS" });
  const high = (flags ?? []).find((f) => f.level === "high") ?? flags?.[0];
  const needs = [
    { show: true, title: `${waiting ?? 0} ${waiting === 1 ? "client" : "clients"} to verify`, line: waiting ? "Check their documents" : "Nothing waiting", href: "/platform/verification", action: "Verify" },
    { show: true, title: `${flags?.length ?? 0} fraud ${flags?.length === 1 ? "flag" : "flags"}`, line: high ? `Top: ${high.summary}` : "Nothing open", href: "/platform/fraud", action: "Review" },
  ];
  const services: [string, string, "success" | "warning" | "muted", string][] = [
    ["Paystack", paystackKey() ? (paystackKey()!.startsWith("sk_test") ? "Test keys" : "Live keys set") : "Not set up", paystackKey() ? (paystackKey()!.startsWith("sk_test") ? "warning" : "success") : "warning", paystackKey() ? "Working" : "Needs keys"],
    emailService() ? ["Email", `${emailService()} · codes and invites`, "success", "Working"] : ["Email", "Set RESEND_API_KEY or SMTP_HOST, SMTP_USER, SMTP_PASS", "warning", "Needs setup"],
    process.env.USSD_CALLBACK_SECRET && process.env.USSD_CALLBACK_SECRET.length >= 16
      ? ["USSD provider", "Gateway callback ready at /api/ussd", "success", "Working"]
      : ["USSD provider", "USSD_CALLBACK_SECRET missing", "muted", "Not connected"],
    smsReady() ? ["SMS", "Arkesel · one-to-one messages", "success", "Working"] : ["SMS", "ARKESEL_API_KEY or SMS_SENDER_ID missing", "muted", "Not connected"],
  ];

  return (
    <PlatformShell staff={staff} active="overview">
      <div className={page}>
        <PageHead title="Today" line={`${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ }).format(now)} · all clients · amounts in GHS`} />
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          {[
            ["Voters paid", money(total), `${rows.length.toLocaleString("en-GB")} payments`],
            ["Votex fee", money(fee), "Split at checkout"],
            ["Live events", String(live ?? 0), `${closing ?? 0} close today`],
            ["Clients", String(clients ?? 0), `${waiting ?? 0} waiting for verification`],
          ].map(([l, v, n]) => (
            <div key={l} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-bg p-4 md:p-5">
              <span className="vx-caption-medium text-muted">{l}</span>
              <span className="truncate vx-heading-md text-fg tabular">{v}</span>
              <span className="vx-caption text-muted">{n}</span>
            </div>
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[1fr_310px] lg:gap-5">
          <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5 md:p-6">
            <h2 className="vx-body-lg-strong text-fg">Payments per hour</h2>
            <div className="flex h-[140px] items-end gap-1" aria-label="Payments per hour today">
              {hours.map((n, h) => (
                <span key={h} title={`${h}:00 · ${n} payments`} className={h === nowHour ? "flex-1 rounded-t-sm bg-fg" : "flex-1 rounded-t-sm bg-border-strong/60"} style={{ height: `${Math.max(4, (n / max) * 100)}%`, opacity: h > nowHour ? 0.3 : 1 }} />
              ))}
            </div>
            <div className="flex justify-between vx-caption text-muted">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>23:00</span>
            </div>
          </section>
          <section className="flex flex-col rounded-lg border border-border bg-bg p-5">
            <h2 className="pb-2 vx-body-lg-strong text-fg">Needs you</h2>
            {needs.map((n) => (
              <Link key={n.title} href={n.href} className="flex items-center gap-3 border-b border-border py-3 last:border-0 hover:opacity-80">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="vx-body-md-strong text-fg">{n.title}</span>
                  <span className="truncate vx-caption text-muted">{n.line}</span>
                </span>
                <span className="vx-body-md-strong text-fg">{n.action}</span>
              </Link>
            ))}
          </section>
        </div>
        <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5 md:p-6">
          <h2 className="vx-body-lg-strong text-fg">Services</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {services.map(([n, l, tone, state]) => (
              <div key={n} className="flex items-start gap-3">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="vx-body-md-strong text-fg">{n}</span>
                  <span className="vx-caption text-muted">{l}</span>
                </span>
                <Pill tone={tone}>{state}</Pill>
              </div>
            ))}
          </div>
        </section>
      </div>
    </PlatformShell>
  );
}

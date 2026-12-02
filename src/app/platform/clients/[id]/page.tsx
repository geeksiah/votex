import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHead, Pill, PlatformShell, page } from "@/components/platform/platform-shell";
import { Icon } from "@/components/ui/icon";
import { formatMoney } from "@/lib/money";
import { CAN, requireStaff } from "@/lib/platform";
import { COUNTRIES } from "@/lib/regions";
import { smsReady } from "@/lib/sms";
import { dateOnly, dateTime } from "@/lib/when";
import { ClientControls, ClientSms } from "./client-controls";

export const metadata: Metadata = { title: "Client" };
export const dynamic = "force-dynamic";

// P2 · One client: money through Votex, their Votex fee, account details, events, and suspend.
export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { db, staff } = await requireStaff("clients");
  const { data: t } = await db.from("tenants").select("*").eq("id", id).maybeSingle();
  if (!t) notFound();
  const [{ data: orders }, { data: events }, { data: members }, { data: settings }, { data: log }] = await Promise.all([
    db.from("vote_orders").select("amount_minor, fee_minor").eq("tenant_id", id).eq("status", "paid").limit(100000),
    db.from("events").select("id, name, slug, status, type, closes_at").eq("tenant_id", id).order("created_at", { ascending: false }).limit(50),
    db.from("tenant_members").select("user_id, role").eq("tenant_id", id),
    db.rpc("platform_settings_get"),
    db.from("platform_audit").select("action, reason, created_at, data").eq("tenant_id", id).order("created_at", { ascending: false }).limit(10),
  ]);
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const { data: sms } = await db.from("sms_log").select("status").eq("tenant_id", id).gte("created_at", monthStart).limit(100000);
  const owner = (members ?? []).find((m) => m.role === "owner");
  const ownerEmail = owner ? (await db.auth.admin.getUserById(owner.user_id)).data.user?.email ?? "" : "";
  const paid = (orders ?? []).reduce((s, o) => s + Number(o.amount_minor), 0);
  const fee = (orders ?? []).reduce((s, o) => s + Number(o.fee_minor), 0);
  const money = (m: number) => formatMoney({ minor: m, currency: t.default_currency });
  const platformFee = Number((settings as { fee_basis_points: number } | null)?.fee_basis_points ?? 1000);
  const v = (t.verification ?? {}) as Record<string, string>;
  const vLabel: Record<string, [string, "success" | "warning" | "muted" | "danger"]> = {
    verified: ["Verified", "success"],
    waiting: ["Waiting", "warning"],
    more_needed: ["Asked for more", "warning"],
    rejected: ["Rejected", "danger"],
    unverified: ["Not sent", "muted"],
  };
  const [vl, vt] = vLabel[t.verification_status] ?? ["Not sent", "muted"];

  return (
    <PlatformShell staff={staff} active="clients">
      <div className={page}>
        <Link href="/platform/clients" className="-mb-3 inline-flex items-center gap-1 vx-caption-medium text-muted hover:text-fg">
          <Icon name="chevron-left" size={16} />
          Clients
        </Link>
        <PageHead
          title={t.name}
          line={[`Client since ${dateOnly(t.created_at).replace(/^\d+ /, "")}`, COUNTRIES.find((c) => c.code === t.country)?.name ?? t.country, t.default_currency, ownerEmail ? `Owner ${ownerEmail}` : null].filter(Boolean).join(" · ")}
          action={t.suspended_at ? <Pill tone="danger">Suspended</Pill> : undefined}
        />
        {t.suspended_at ? (
          <div className="flex items-start gap-3 rounded-md bg-danger-bg p-4">
            <Icon name="pause" size={20} className="mt-px shrink-0 text-danger-fg" />
            <p className="vx-body-md text-fg">
              <span className="vx-body-md-strong">Payments are on hold since {dateTime(t.suspended_at)}.</span> {t.suspended_reason}
            </p>
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:gap-4">
          {[
            ["Voters paid", money(paid), "All events"],
            ["Votex fee earned", money(fee), `${((t.fee_basis_points ?? platformFee) / 100).toLocaleString("en-GB")}% per payment`],
            ["Events", String(events?.length ?? 0), `${(events ?? []).filter((e) => e.status === "live").length} live now`],
          ].map(([l, val, n]) => (
            <div key={l} className="flex flex-col gap-1.5 rounded-lg border border-border bg-bg p-5">
              <span className="vx-caption-medium text-muted">{l}</span>
              <span className="vx-heading-md text-fg tabular">{val}</span>
              <span className="vx-caption text-muted">{n}</span>
            </div>
          ))}
        </div>

        <ClientControls
          tenantId={id}
          fee={t.fee_basis_points}
          platformFee={platformFee}
          suspended={Boolean(t.suspended_at)}
          canFee={CAN.fee!.includes(staff.role)}
          canSuspend={CAN.suspend!.includes(staff.role)}
        />

        <ClientSms
          tenantId={id}
          on={Boolean(t.sms_enabled)}
          ussd={Boolean(t.ussd_allowed)}
          ussdReady={(process.env.USSD_CALLBACK_SECRET ?? "").length >= 16}
          sent={(sms ?? []).filter((m) => m.status === "sent").length}
          failed={(sms ?? []).filter((m) => m.status === "failed").length}
          ready={smsReady()}
          canChange={CAN.sms!.includes(staff.role)}
        />

        <section className="flex flex-col rounded-lg border border-border bg-bg px-5 pt-5 pb-2 md:px-6">
          <h2 className="pb-2 vx-body-lg-strong text-fg">Account</h2>
          {[
            ["Verification", [v.business_name, v.registration_number ? `Reg. ${v.registration_number}` : null, v.id_number ? `${v.id_type ?? "ID"} ${v.id_number}` : null].filter(Boolean).join(" · ") || "Nothing sent yet", <Pill key="v" tone={vt}>{vl}</Pill>],
            ["Payout account", t.payout_subaccount ? `${t.payout_subaccount} · ${t.payout_label ?? ""}` : "Not added", <Pill key="p" tone={t.payout_subaccount ? "success" : "muted"}>{t.payout_subaccount ? "Active" : "None"}</Pill>],
            ["Team", `${members?.length ?? 0} ${members?.length === 1 ? "person" : "people"}`, null],
          ].map(([k, line, pill]) => (
            <div key={k as string} className="flex items-center gap-3 border-b border-border py-3.5 last:border-0">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="vx-body-md-strong text-fg">{k}</span>
                <span className="truncate vx-caption text-muted">{line}</span>
              </span>
              {pill}
            </div>
          ))}
        </section>

        <section className="flex flex-col rounded-lg border border-border bg-bg p-2">
          <h2 className="px-3 pt-3 pb-2 vx-body-lg-strong text-fg">Events</h2>
          {(events ?? []).length === 0 ? <p className="px-3 pb-4 vx-body-md text-muted">No events yet.</p> : null}
          {(events ?? []).map((e) => (
            <div key={e.id} className="flex items-center gap-3 border-t border-border px-3 py-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate vx-body-md-strong text-fg">{e.name}</span>
                <span className="vx-caption text-muted">
                  {e.type.replace("_", " ")} · /{e.slug}
                </span>
              </span>
              <Pill tone={e.status === "live" ? "success" : e.status === "paused" ? "warning" : "muted"}>{e.status[0]!.toUpperCase() + e.status.slice(1)}</Pill>
              {e.status !== "draft" ? (
                <a href={`/${e.slug}`} target="_blank" rel="noreferrer" aria-label={`Open ${e.name}`} className="grid size-8 place-items-center rounded-sm text-muted hover:bg-subtle">
                  <Icon name="external" size={16} />
                </a>
              ) : null}
            </div>
          ))}
        </section>

        {(log ?? []).length ? (
          <section className="flex flex-col rounded-lg border border-border bg-bg p-2">
            <h2 className="px-3 pt-3 pb-2 vx-body-lg-strong text-fg">Staff changes</h2>
            {(log ?? []).map((l, i) => (
              <div key={i} className="flex items-start gap-3 border-t border-border px-3 py-3">
                <span className="flex-1 vx-body-md text-fg">
                  {l.action.replace(/[._]/g, " ").replace(/^./, (c: string) => c.toUpperCase())}
                  {l.reason ? <span className="text-muted"> · {l.reason}</span> : null}
                </span>
                <span className="vx-caption text-muted">{dateTime(l.created_at)}</span>
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </PlatformShell>
  );
}

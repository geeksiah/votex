import type { Metadata } from "next";
import Link from "next/link";
import { PageHead, Pill, PlatformShell, page } from "@/components/platform/platform-shell";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";
import { requireStaff } from "@/lib/platform";
import { COUNTRIES } from "@/lib/regions";

export const metadata: Metadata = { title: "Clients" };
export const dynamic = "force-dynamic";

type Filter = "all" | "waiting" | "flagged" | "suspended";

// P1 · Clients: search, chips, verification, events, Votex fee and state.
export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const sp = await searchParams;
  const { db, staff } = await requireStaff("clients");
  const filter: Filter = (["waiting", "flagged", "suspended"] as const).find((x) => x === sp.f) ?? "all";
  const q = (sp.q ?? "").trim().slice(0, 60);
  const [{ data: tenants }, { data: events }, { data: flags }, { data: settings }] = await Promise.all([
    db.from("tenants").select("id, name, country, default_currency, verification_status, fee_basis_points, suspended_at, created_at").order("created_at", { ascending: false }).limit(2000),
    db.from("events").select("tenant_id").limit(20000),
    db.from("fraud_flags").select("tenant_id").in("status", ["open", "held"]).limit(5000),
    db.rpc("platform_settings_get"),
  ]);
  const platformFee = Number((settings as { fee_basis_points: number } | null)?.fee_basis_points ?? 1000);
  const eventsBy = new Map<string, number>();
  for (const e of events ?? []) eventsBy.set(e.tenant_id, (eventsBy.get(e.tenant_id) ?? 0) + 1);
  const flagged = new Set((flags ?? []).map((f) => f.tenant_id as string));
  const all = tenants ?? [];
  const counts = { all: all.length, waiting: all.filter((t) => t.verification_status === "waiting").length, flagged: all.filter((t) => flagged.has(t.id)).length, suspended: all.filter((t) => t.suspended_at).length };
  const shown = all
    .filter((t) => (filter === "waiting" ? t.verification_status === "waiting" : filter === "flagged" ? flagged.has(t.id) : filter === "suspended" ? Boolean(t.suspended_at) : true))
    .filter((t) => !q || t.name.toLowerCase().includes(q.toLowerCase()));
  const vTone = (s: string) => (s === "verified" ? "success" : s === "waiting" || s === "more_needed" ? "warning" : s === "rejected" ? "muted" : "muted");
  const vLabel: Record<string, string> = { verified: "Verified", waiting: "Waiting", more_needed: "Asked for more", rejected: "Rejected", unverified: "Not sent" };

  return (
    <PlatformShell staff={staff} active="clients">
      <div className={page}>
        <PageHead title="Clients" line={`${counts.all} clients · ${counts.waiting} waiting for verification`} />
        <form className="flex flex-col gap-3 md:flex-row md:items-center">
          <label className="flex h-[52px] items-center gap-2.5 rounded-md bg-subtle px-4 focus-within:bg-bg focus-within:shadow-[inset_0_0_0_2px_var(--vx-color-focus)] md:w-[300px]">
            <Icon name="search" size={20} className="text-muted" />
            <input name="q" defaultValue={q} placeholder="Search clients" className="min-w-0 flex-1 bg-transparent vx-body-lg text-fg outline-none placeholder:text-muted" />
            {filter !== "all" ? <input type="hidden" name="f" value={filter} /> : null}
          </label>
          <div className="flex gap-2 overflow-x-auto">
            {(
              [
                ["all", `All`],
                ["waiting", `Waiting ${counts.waiting}`],
                ["flagged", `Flagged ${counts.flagged}`],
                ["suspended", `Suspended ${counts.suspended}`],
              ] as const
            ).map(([k, l]) => (
              <Link
                key={k}
                href={`/platform/clients${k === "all" ? "" : `?f=${k}`}${q ? `${k === "all" ? "?" : "&"}q=${encodeURIComponent(q)}` : ""}`}
                className={cx("vx-press inline-flex h-10 shrink-0 items-center rounded-full px-4 vx-body-md-medium", filter === k ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-subtle")}
              >
                {l}
              </Link>
            ))}
          </div>
        </form>
        <section className="flex flex-col rounded-lg border border-border bg-bg p-2">
          {shown.length === 0 ? (
            <p className="px-4 py-12 text-center vx-body-md text-muted">{q ? `No client matches "${q}"` : "No clients here."}</p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border">
                  {["Client", "Country", "Verification", "Events", "Votex fee", ""].map((h, i) => (
                    <th key={i} scope="col" className={cx("px-3 py-3 vx-caption-medium font-medium text-muted", (h === "Events" || h === "Votex fee") && "text-right", (h === "Country" || h === "Events") && "max-md:hidden")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} className="border-b border-border last:border-0 hover:bg-subtle/60">
                    <td className="px-3 py-3">
                      <Link href={`/platform/clients/${t.id}`} className="flex flex-col">
                        <span className="vx-body-md-strong text-fg">{t.name}</span>
                        {t.suspended_at ? <span className="vx-caption-medium text-danger-fg">Suspended</span> : flagged.has(t.id) ? <span className="vx-caption-medium text-warning-fg">Has open flags</span> : null}
                      </Link>
                    </td>
                    <td className="px-3 py-3 vx-body-md text-fg max-md:hidden">
                      {COUNTRIES.find((c) => c.code === t.country)?.name ?? t.country} · {t.default_currency}
                    </td>
                    <td className="px-3 py-3">
                      <Pill tone={vTone(t.verification_status)}>{vLabel[t.verification_status] ?? t.verification_status}</Pill>
                    </td>
                    <td className="px-3 py-3 text-right vx-body-md text-fg tabular max-md:hidden">{eventsBy.get(t.id) ?? 0}</td>
                    <td className="px-3 py-3 text-right vx-body-md text-fg tabular">{((t.fee_basis_points ?? platformFee) / 100).toLocaleString("en-GB")}%</td>
                    <td className="w-10 px-2 py-3">
                      <Link href={`/platform/clients/${t.id}`} aria-label={`Open ${t.name}`} className="grid size-8 place-items-center rounded-sm text-muted hover:bg-subtle">
                        <Icon name="chevron-right" size={18} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </PlatformShell>
  );
}

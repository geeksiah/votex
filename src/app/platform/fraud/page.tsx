import type { Metadata } from "next";
import Link from "next/link";
import { PageHead, Pill, PlatformShell, page } from "@/components/platform/platform-shell";
import { cx } from "@/lib/cx";
import { requireStaff } from "@/lib/platform";
import { dateTime } from "@/lib/when";
import { FraudDecision } from "./fraud-decision";

export const metadata: Metadata = { title: "Fraud review" };
export const dynamic = "force-dynamic";

// P7 · Fraud review: flags across all clients (clients see their own in Activity), one in detail.
export default async function FraudPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { f } = await searchParams;
  const { db, staff } = await requireStaff("fraud");
  const { data } = await db
    .from("fraud_flags")
    .select("id, tenant_id, event_id, level, status, title, summary, created_at, updated_at, note, tenants(name, suspended_at), events(name)")
    .in("status", ["open", "held"])
    .order("level")
    .order("updated_at", { ascending: false })
    .limit(200);
  const flags = data ?? [];
  const pick = flags.find((x) => x.id === f) ?? flags[0];
  const tone = (l: string) => (l === "high" ? "danger" : l === "medium" ? "warning" : "info");

  return (
    <PlatformShell staff={staff} active="fraud">
      <div className={page}>
        <PageHead title="Fraud review" line="Flags across all clients · clients also see flags on their own events" />
        {flags.length === 0 ? (
          <p className="rounded-lg border border-border bg-bg px-6 py-14 text-center vx-body-md text-muted">No open flags.</p>
        ) : (
          <>
            <section className="flex flex-col rounded-lg border border-border bg-bg p-2">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border">
                    {["Level", "Flag", "Client", "What we see", "Time"].map((h) => (
                      <th key={h} scope="col" className={cx("px-3 py-3 vx-caption-medium font-medium text-muted", (h === "What we see" || h === "Client") && "max-md:hidden")}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {flags.map((x) => (
                    <tr key={x.id} className={cx("border-b border-border last:border-0", x.id === pick?.id && "bg-subtle")}>
                      <td className="px-3 py-3">
                        <Pill tone={tone(x.level)}>{x.level[0]!.toUpperCase() + x.level.slice(1)}</Pill>
                      </td>
                      <td className="px-3 py-3">
                        <Link href={`/platform/fraud?f=${x.id}`} className="vx-body-md-strong text-fg hover:underline">
                          {x.title}
                        </Link>
                        {x.status === "held" ? <span className="block vx-caption text-warning-fg">Votes held</span> : null}
                      </td>
                      <td className="px-3 py-3 vx-body-md text-fg max-md:hidden">{(x.tenants as unknown as { name: string }).name}</td>
                      <td className="px-3 py-3 vx-body-md text-fg max-md:hidden">{x.summary}</td>
                      <td className="px-3 py-3 vx-caption text-muted">{dateTime(x.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            {pick ? (
              <section className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-5 md:p-6">
                <h2 className="vx-heading-md text-fg">
                  {pick.title} · {(pick.tenants as unknown as { name: string }).name}
                </h2>
                <p className="vx-body-md text-fg">
                  {pick.summary} in {(pick.events as unknown as { name: string }).name}. {pick.status === "held" ? "The client is holding these votes." : "The client has not reviewed it yet."}
                </p>
                <FraudDecision flagId={pick.id} tenantId={pick.tenant_id} clientName={(pick.tenants as unknown as { name: string }).name} suspended={Boolean((pick.tenants as unknown as { suspended_at: string | null }).suspended_at)} />
              </section>
            ) : null}
          </>
        )}
      </div>
    </PlatformShell>
  );
}

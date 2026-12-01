import type { Metadata } from "next";
import { PageHead, Pill, PlatformShell, page } from "@/components/platform/platform-shell";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/platform";
import { dateTime } from "@/lib/when";

export const metadata: Metadata = { title: "Payments" };
export const dynamic = "force-dynamic";

// P6 · Payments across clients: newest first, search by reference (VX-… or TK-…), status.
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ q?: string; s?: string }> }) {
  const sp = await searchParams;
  const { db, staff } = await requireStaff("payments");
  const q = (sp.q ?? "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20);
  const status = ["paid", "pending", "failed", "refunded"].includes(sp.s ?? "") ? sp.s! : null;
  let votes = db.from("vote_orders").select("reference, amount_minor, fee_minor, currency, status, method, paid_with, created_at, tenants(name), events(name)").order("created_at", { ascending: false }).limit(100);
  let tickets = db.from("ticket_orders").select("reference, amount_minor, fee_minor, currency, status, method, paid_with, created_at, tenants(name), events(name)").order("created_at", { ascending: false }).limit(100);
  if (q) {
    votes = votes.ilike("reference", `%${q}%`);
    tickets = tickets.ilike("reference", `%${q}%`);
  }
  if (status) {
    votes = votes.eq("status", status);
    tickets = tickets.eq("status", status);
  } else {
    votes = votes.neq("status", "abandoned");
    tickets = tickets.neq("status", "abandoned");
  }
  const [{ data: v }, { data: t }] = await Promise.all([votes, tickets]);
  const rows = [...(v ?? []).map((r) => ({ ...r, kind: "Votes" })), ...(t ?? []).map((r) => ({ ...r, kind: "Tickets" }))]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 150);
  const tone = (s: string) => (s === "paid" ? "success" : s === "pending" ? "warning" : s === "refunded" ? "info" : "muted");

  return (
    <PlatformShell staff={staff} active="payments">
      <div className={page}>
        <PageHead title="Payments" line="Votes and tickets across all clients · newest first" />
        <form className="flex flex-col gap-3 md:flex-row md:items-center">
          <label className="flex h-[52px] items-center gap-2.5 rounded-md bg-subtle px-4 focus-within:bg-bg focus-within:shadow-[inset_0_0_0_2px_var(--vx-color-focus)] md:w-[320px]">
            <Icon name="search" size={20} className="text-muted" />
            <input name="q" defaultValue={q} placeholder="Reference, like VX-3QF9D7K2" className="min-w-0 flex-1 bg-transparent vx-body-lg text-fg outline-none placeholder:text-muted" />
          </label>
          <div className="flex gap-2 overflow-x-auto">
            {[null, "paid", "pending", "failed", "refunded"].map((s) => (
              <a key={s ?? "all"} href={`/platform/payments${s ? `?s=${s}` : ""}`} className={cx("vx-press inline-flex h-10 shrink-0 items-center rounded-full px-4 vx-body-md-medium", status === s ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-subtle")}>
                {s ? s[0]!.toUpperCase() + s.slice(1) : "All"}
              </a>
            ))}
          </div>
        </form>
        <section className="flex flex-col overflow-x-auto rounded-lg border border-border bg-bg p-2">
          {rows.length === 0 ? (
            <p className="px-4 py-12 text-center vx-body-md text-muted">No payments{q ? ` match ${q}` : ""}.</p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border">
                  {["Time", "Reference", "Client", "Amount", "Votex fee", "How", "Status"].map((h) => (
                    <th key={h} scope="col" className={cx("px-3 py-3 vx-caption-medium font-medium whitespace-nowrap text-muted", (h === "Amount" || h === "Votex fee") && "text-right")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.reference} className="border-b border-border last:border-0">
                    <td className="px-3 py-3 vx-caption whitespace-nowrap text-muted">{dateTime(r.created_at)}</td>
                    <td className="px-3 py-3 vx-body-md-strong whitespace-nowrap text-fg">
                      {r.reference}
                      <span className="block vx-caption text-muted">{r.kind}</span>
                    </td>
                    <td className="px-3 py-3 vx-body-md text-fg">
                      {(r.tenants as unknown as { name: string } | null)?.name}
                      <span className="block vx-caption text-muted">{(r.events as unknown as { name: string } | null)?.name}</span>
                    </td>
                    <td className="px-3 py-3 text-right vx-body-md whitespace-nowrap text-fg tabular">{formatMoney({ minor: Number(r.amount_minor), currency: r.currency })}</td>
                    <td className="px-3 py-3 text-right vx-body-md whitespace-nowrap text-fg tabular">{formatMoney({ minor: Number(r.fee_minor ?? 0), currency: r.currency })}</td>
                    <td className="px-3 py-3 vx-caption text-muted">{r.paid_with ?? (r.method === "card" ? "Card" : r.method === "mobile_money" ? "Mobile money" : "—")}</td>
                    <td className="px-3 py-3">
                      <Pill tone={tone(r.status)}>{r.status[0]!.toUpperCase() + r.status.slice(1)}</Pill>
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

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Button, Spinner, buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { refundVote } from "@/lib/refund-action";
import { Icon } from "@/components/ui/icon";
import { SearchField } from "@/components/ui/search-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { formatMoney } from "@/lib/money";
import { Checkbox } from "../categories/categories-view";
import { PayBadge } from "../overview/overview-view";
import { channelLabel, methodLabel, transactionsCsv, type TxFilter, type TxRow } from "./rows";

// O14 · Transactions with "Pattern · Bulk select".
// Desktop: table with checkboxes; the toolbar turns into a dark action bar while rows are selected.
// Tablet portrait: two-line rows in a card. Phone: full-width two-line rows; press and hold (or tap Select)
// to select, export from the bottom bar; pull down (or tap Refresh) to load new payments.
// Every row opens the same detail sheet. Lists load 50 at a time on the server.

export type TransactionsData = {
  rows: TxRow[];
  /** Payments matching the filter and search. */
  total: number;
  counts: Record<TxFilter, number>;
  filter: TxFilter;
  query: string;
  shown: number;
  maxShown: number;
  summary: string;
  currency: string;
  canSeeFees: boolean;
  canRefund: boolean;
  eventId: string;
  exportUrl: string;
  /** What to do next when there are no payments: publish, add a payout account, or share the link. */
  next?: { line: string; label: string; href: string } | null;
};

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

const FILTERS: [TxFilter, string][] = [
  ["all", "All"],
  ["paid", "Paid"],
  ["pending", "Pending"],
  ["failed", "Failed"],
];

export function TransactionsView({ data }: { data: TransactionsData }) {
  const router = useRouter();
  const pathname = usePathname();
  const money = (m: number) => formatMoney({ minor: m, currency: data.currency });
  const [loading, start] = useTransition();
  const [text, setText] = useState(data.query);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [open, setOpen] = useState<TxRow | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);

  const { rows, total } = data;
  const selecting = selected.size > 0 || selectMode || allMatching;
  const selectedCount = allMatching ? total : selected.size;
  const pageAll = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const go = useCallback(
    (patch: { status?: TxFilter; q?: string; n?: number }) => {
      const next = { status: data.filter, q: data.query, n: data.shown, ...patch };
      const sp = new URLSearchParams();
      if (next.status !== "all") sp.set("status", next.status);
      if (next.q) sp.set("q", next.q);
      if (next.n > 50) sp.set("n", String(next.n));
      const qs = sp.toString();
      start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [data.filter, data.query, data.shown, pathname, router],
  );

  const clear = useCallback(() => {
    setSelected(new Set());
    setAllMatching(false);
    setSelectMode(false);
  }, []);

  // Search as you type, a moment after the last key. A new search starts again from the top.
  useEffect(() => {
    const q = text.trim();
    if (q === data.query) return;
    const t = setTimeout(() => {
      clear();
      go({ q, n: 50 });
    }, 350);
    return () => clearTimeout(t);
  }, [text, data.query, go, clear]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const refresh = useCallback(() => start(() => router.refresh()), [router]);
  const pull = usePullToRefresh(refresh, !open && !selecting);

  const toggle = (id: string) => {
    if (allMatching) {
      // Leaving "all matching": keep the loaded rows selected except this one.
      setAllMatching(false);
      setSelected(new Set(rows.filter((x) => x.id !== id).map((x) => x.id)));
      return;
    }
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const params = new URLSearchParams();
  if (data.filter !== "all") params.set("status", data.filter);
  if (data.query) params.set("q", data.query);
  const exportHref = `${data.exportUrl}${params.toString() ? `?${params}` : ""}`;

  function exportSelected() {
    if (allMatching) {
      window.location.href = exportHref;
      setToast(`Exporting ${plural(total, "payment", "payments")}`);
      clear();
      return;
    }
    const picked = rows.filter((r) => selected.has(r.id));
    const url = URL.createObjectURL(new Blob([transactionsCsv(picked, data.canSeeFees)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "transactions-selected.csv";
    a.click();
    URL.revokeObjectURL(url);
    setToast(`Exported ${plural(picked.length, "payment", "payments")}`);
    clear();
  }

  const hasAny = data.counts.all > 0 || data.query !== "";
  const filterName = data.filter === "all" ? "" : `${data.filter} `;

  return (
    <div className="flex flex-1 flex-col gap-4 px-5 pt-5 pb-8 md:gap-5 md:px-6 md:pt-7 lg:gap-6 lg:px-7 lg:pt-8 xl:px-10">
      {/* Pull to refresh (phone) */}
      {pull > 0 || (loading && !selecting) ? (
        <div aria-hidden className="-mt-2 flex justify-center text-muted md:hidden" style={{ height: loading ? 32 : pull / 2 }}>
          {loading ? <Spinner size={20} /> : <Icon name="refresh" size={20} style={{ transform: `rotate(${pull * 3}deg)`, opacity: Math.min(1, pull / 72) }} />}
        </div>
      ) : null}

      {/* Phone select bar replaces the header while selecting */}
      {selecting ? (
        <div className="-mx-5 -mt-5 flex h-14 items-center gap-3.5 bg-bg px-5 md:-mx-6 md:-mt-7 md:px-6 lg:hidden">
          <button type="button" aria-label="Stop selecting" onClick={clear} className="-ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle">
            <Icon name="close" />
          </button>
          <span className="flex-1 vx-body-lg-strong text-fg" aria-live="polite">
            {allMatching ? `All ${num(total)} selected` : `${num(selected.size)} selected`}
          </span>
          {!allMatching && total > 0 ? (
            <button type="button" onClick={() => setAllMatching(true)} className="vx-body-md-medium text-fg underline-offset-4 hover:underline">
              Select all
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Header */}
      <div className={cx("flex items-center gap-3", selecting && "max-lg:hidden")}>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.015em] text-fg md:vx-heading-xl">Transactions</h1>
          <p className="truncate vx-caption text-muted md:vx-body-md">{data.summary}</p>
        </div>
        {hasAny ? (
          <>
            <button type="button" onClick={() => setSelectMode(true)} className="px-1 py-2 vx-body-md-medium text-fg underline-offset-4 hover:underline lg:hidden">
              Select
            </button>
            <button
              type="button"
              aria-label="Refresh"
              onClick={refresh}
              disabled={loading}
              className="vx-press grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle disabled:opacity-50 lg:hidden"
            >
              <Icon name="refresh" size={20} />
            </button>
            <a href={exportHref} aria-label="Export" className="vx-press grid size-10 place-items-center rounded-full bg-primary text-on-primary md:hidden">
              <Icon name="download" size={20} />
            </a>
            <a href={exportHref} className={cx(buttonClass({ size: "md" }), "gap-2 max-md:hidden")}>
              <Icon name="download" size={18} />
              Export
            </a>
          </>
        ) : null}
      </div>

      {/* Tools, or the dark action bar while rows are selected (desktop) */}
      {hasAny ? (
        selectedCount > 0 ? (
          <div className="hidden h-[58px] items-center gap-2 rounded-md bg-primary py-2.5 pr-3 pl-4 text-on-primary lg:flex" aria-live="polite">
            <span className="vx-body-md-strong">{allMatching ? `All ${num(total)} selected` : `${num(selected.size)} selected`}</span>
            {!allMatching && pageAll && total > rows.length ? (
              <button type="button" onClick={() => setAllMatching(true)} className="ml-2 vx-body-md-medium underline-offset-4 hover:underline">
                Select all {num(total)}
              </button>
            ) : null}
            <span className="flex-1" />
            <button type="button" onClick={exportSelected} className="h-[38px] rounded-sm bg-white/12 px-3 vx-body-md-medium hover:bg-white/20">
              Export {num(selectedCount)}
            </button>
            <button type="button" aria-label="Clear selection" onClick={clear} className="grid size-9 place-items-center rounded-sm hover:bg-white/12">
              <Icon name="close" size={20} />
            </button>
          </div>
        ) : (
          <div className={cx("flex flex-col gap-3 md:gap-4 lg:flex-row lg:items-center", selecting && "max-lg:hidden")}>
            <SearchField label="Search payments" placeholder="Reference, phone or name" value={text} onValueChange={setText} maxLength={60} className="lg:w-[360px]" />
            <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] md:mx-0 md:px-0">
              {FILTERS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={data.filter === k}
                  onClick={() => {
                    clear();
                    go({ status: k, n: 50 });
                  }}
                  className={cx(
                    "h-10 shrink-0 rounded-full px-3.5 vx-body-md-medium tabular transition-colors",
                    data.filter === k ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-subtle",
                  )}
                >
                  {label} {num(data.counts[k])}
                </button>
              ))}
            </div>
            <span className="flex-1 max-lg:hidden" />
            <button
              type="button"
              aria-label="Refresh"
              onClick={refresh}
              disabled={loading}
              className="vx-press hidden size-10 place-items-center rounded-sm text-muted hover:bg-bg hover:text-fg disabled:opacity-50 lg:grid"
            >
              {loading ? <Spinner size={18} /> : <Icon name="refresh" size={20} />}
            </button>
          </div>
        )
      ) : null}

      {!hasAny ? (
        <Empty
          icon="wallet"
          title="No payments yet"
          line={data.next?.line ?? "Each payment shows here as it comes in."}
          action={
            data.next ? (
              <Link href={data.next.href} className={buttonClass({ size: "md" })}>
                {data.next.label}
              </Link>
            ) : null
          }
        />
      ) : rows.length === 0 ? (
        data.query ? (
          <Empty
            icon="search"
            title="No payments found"
            line={`Nothing matches “${data.query}”. Try a reference, the last 3 digits of a phone, or a name.`}
            action={
              <Button size="md" variant="secondary" onClick={() => setText("")}>
                Clear search
              </Button>
            }
          />
        ) : (
          <Empty icon="wallet" title={`No ${filterName}payments`} line="Payments with this status show here." />
        )
      ) : (
        <div aria-busy={loading} className={cx("flex flex-col gap-4 transition-opacity", loading && "opacity-60")}>
          {/* Desktop table */}
          <div className="hidden rounded-md border border-border bg-bg p-2 lg:block">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Payments, newest first</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className="w-11 py-2.5 pl-3">
                    <Checkbox
                      label="Select all on this page"
                      checked={pageAll || allMatching}
                      mixed={!pageAll && rows.some((r) => selected.has(r.id))}
                      onChange={() => {
                        setAllMatching(false);
                        setSelected(pageAll || allMatching ? new Set() : new Set(rows.map((r) => r.id)));
                      }}
                    />
                  </th>
                  <Th className="pl-3">Time</Th>
                  <Th>Reference</Th>
                  <Th>Voter</Th>
                  <Th>Contestant</Th>
                  <Th className="hidden xl:table-cell">Category</Th>
                  <Th right>Votes</Th>
                  <Th right>Amount</Th>
                  <Th>Status</Th>
                  <Th className="hidden xl:table-cell">Paid with</Th>
                  <th scope="col" className="w-10">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const on = allMatching || selected.has(r.id);
                  return (
                    <tr key={r.id} onClick={() => setOpen(r)} className={cx("cursor-pointer border-b border-border transition-colors last:border-0 hover:bg-subtle/60", on && "bg-subtle")}>
                      <td className="py-3 pl-3" onClick={(e) => e.stopPropagation()}>
                        <Checkbox label={`Select ${r.reference}`} checked={on} onChange={() => toggle(r.id)} />
                      </td>
                      <td className="py-3 pr-4 pl-3 whitespace-nowrap vx-body-md text-fg tabular">{r.when}</td>
                      <td className="py-3 pr-4 whitespace-nowrap vx-body-md text-muted tabular">{r.reference}</td>
                      <td className="py-3 pr-4 whitespace-nowrap vx-body-md text-fg tabular">{r.voter}</td>
                      <td className="max-w-[220px] truncate py-3 pr-4 vx-body-md-medium text-fg">{r.contestant}</td>
                      <td className="hidden max-w-[220px] truncate py-3 pr-4 vx-body-md text-fg xl:table-cell">{r.category}</td>
                      <td className="py-3 pr-6 text-right vx-body-md text-fg tabular">{num(r.votes)}</td>
                      <td className="py-3 pr-6 text-right whitespace-nowrap vx-body-md-medium text-fg tabular">{money(r.amountMinor)}</td>
                      <td className="py-3 pr-4">
                        <PayBadge status={r.status} />
                      </td>
                      <td className="hidden max-w-[200px] truncate py-3 pr-4 vx-body-md text-muted xl:table-cell">{r.paidWith ?? methodLabel(r.method)}</td>
                      <td className="py-3 pr-3 text-right">
                        <button
                          type="button"
                          aria-label={`Open payment ${r.reference}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpen(r);
                          }}
                          className="-m-2 grid size-9 place-items-center rounded-sm text-muted hover:bg-subtle"
                        >
                          <Icon name="chevron-right" size={18} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Phone and tablet: two-line rows */}
          <ul className="-mx-5 flex flex-col border-t border-border md:mx-0 md:rounded-md md:border md:bg-bg lg:hidden">
            {rows.map((r) => {
              const on = allMatching || selected.has(r.id);
              return (
                <li key={r.id} className="border-b border-border last:border-0 md:last:border-0">
                  <button
                    type="button"
                    aria-pressed={selecting ? on : undefined}
                    onPointerDown={() => {
                      held.current = false;
                      press.current = setTimeout(() => {
                        held.current = true;
                        setSelectMode(true);
                        toggle(r.id);
                        press.current = null;
                      }, 500);
                    }}
                    onPointerUp={() => press.current && clearTimeout(press.current)}
                    onPointerLeave={() => press.current && clearTimeout(press.current)}
                    onPointerCancel={() => press.current && clearTimeout(press.current)}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      if (held.current) return;
                      if (selecting) return toggle(r.id);
                      setOpen(r);
                    }}
                    className={cx("vx-press flex min-h-[72px] w-full items-center gap-3 px-5 py-3 text-left select-none md:px-4", on && "bg-subtle")}
                  >
                    {selecting ? <SelectDot on={on} /> : null}
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-baseline gap-3">
                        <span className="min-w-0 flex-1 truncate vx-body-lg-medium text-fg">
                          {r.contestant}
                          <span className="max-md:hidden text-muted"> · {r.category}</span>
                        </span>
                        <span className="shrink-0 vx-body-lg-medium text-fg tabular">{money(r.amountMinor)}</span>
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="min-w-0 flex-1 truncate vx-caption text-muted tabular">
                          <span className="md:hidden">{r.short}</span>
                          <span className="max-md:hidden">{r.when}</span> · {r.voter}
                          <span className="max-md:hidden"> · {r.reference}</span>
                        </span>
                        <PayBadge status={r.status} />
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Show more */}
          <div className="flex flex-col items-center gap-3 pt-1">
            <p className="vx-caption text-muted">
              Showing {num(rows.length)} of {num(total)}
            </p>
            {rows.length < total && rows.length < data.maxShown ? (
              <Button size="md" variant="secondary" busy={loading} onClick={() => go({ n: data.shown + 50 })}>
                Show more
              </Button>
            ) : rows.length < total ? (
              <p className="max-w-[360px] text-center vx-caption text-muted">Search or export to see the rest.</p>
            ) : null}
          </div>
        </div>
      )}

      {/* Phone and tablet bottom action while selecting */}
      {selecting ? (
        <div className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-bg px-5 pt-3 pb-[max(24px,env(safe-area-inset-bottom))] lg:hidden">
          <Button size="md" block className="h-12 gap-2" disabled={selectedCount === 0} onClick={exportSelected}>
            <Icon name="download" size={20} />
            {selectedCount === 0 ? "Export" : `Export ${num(selectedCount)}`}
          </Button>
        </div>
      ) : null}

      {open ? <PaymentDetail row={open} money={money} canSeeFees={data.canSeeFees} canRefund={data.canRefund} eventId={data.eventId} onClose={() => setOpen(null)} onRefunded={() => { setOpen(null); setToast("Refunded. The votes were taken off."); router.refresh(); }} /> : null}

      {toast ? (
        <div className="pointer-events-none fixed inset-x-4 bottom-28 z-[60] flex justify-center md:bottom-8">
          <Toast type="success" message={toast} className="vx-anim-rise pointer-events-auto shadow-sheet" />
        </div>
      ) : null}
    </div>
  );
}

function PaymentDetail({ row: r, money, canSeeFees, canRefund, eventId, onClose, onRefunded }: { row: TxRow; money: (m: number) => string; canSeeFees: boolean; canRefund: boolean; eventId: string; onClose: () => void; onRefunded: () => void }) {
  const [copied, setCopied] = useState(false);
  const [refund, setRefund] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (refund)
    return (
      <Modal
        title={`Refund ${money(r.amountMinor)}?`}
        description={`The voter gets the money back and ${plural(r.votes, "vote", "votes")} come off ${r.contestant}. It comes out of your next payout.`}
        onClose={() => setRefund(false)}
        actions={
          <>
            <Button
              size="md"
              className="bg-danger-fg max-lg:h-14"
              busy={busy}
              disabled={reason.trim().length < 3}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const res = await refundVote(eventId, r.reference, reason);
                setBusy(false);
                if (res.error) setError(res.error);
                else onRefunded();
              }}
            >
              Refund
            </Button>
            <Button size="md" variant="quiet" className="max-lg:h-12" onClick={() => setRefund(false)}>
              Cancel
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-2">
          <span className="vx-body-md-medium text-fg">Reason</span>
          <input autoFocus value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Voter paid twice by mistake" className="h-14 rounded-md border border-border-strong bg-bg px-4 text-[17px] text-fg outline-none placeholder:text-faint focus:border-2 focus:border-focus" />
        </label>
        {error ? <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 vx-body-md-medium text-danger-fg">{error}</p> : <p className="vx-caption text-muted">Saved in Activity with your name.</p>}
      </Modal>
    );
  const net = r.status === "paid" && r.providerFeeMinor !== null ? r.amountMinor - r.feeMinor - r.providerFeeMinor : null;
  const items: [string, React.ReactNode][] = [
    ["Category", r.category],
    ["Voter", r.voter],
    ["Paid with", r.paidWith ?? "—"],
    ["Method", methodLabel(r.method)],
    ["Voted from", channelLabel(r.channel)],
    ["Started", r.startedLabel],
    ...(r.paidLabel ? ([["Paid", r.paidLabel]] as [string, string][]) : []),
    ["Amount", money(r.amountMinor)],
    ["Votex fee", money(r.feeMinor)],
    ...(canSeeFees ? ([["Paystack fee", r.providerFeeMinor === null ? "—" : money(r.providerFeeMinor)]] as [string, string][]) : []),
    ...(canSeeFees && net !== null ? ([["You get", money(net)]] as [string, string][]) : []),
  ];
  return (
    <Modal
      title={money(r.amountMinor)}
      description={`${plural(r.votes, "vote", "votes")} for ${r.contestant}`}
      onClose={onClose}
      actions={
        <>
          <Button size="md" className="max-lg:h-14" onClick={onClose} data-primary>
            Done
          </Button>
          {canRefund && r.status === "paid" ? (
            <Button size="md" variant="secondary" className="max-lg:h-12" onClick={() => setRefund(true)}>
              Refund
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <PayBadge status={r.status} />
        <span className="vx-body-md text-muted tabular">{r.reference}</span>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(r.reference);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              // Copy is a convenience; the reference stays visible.
            }
          }}
          className="vx-press -my-2 inline-flex h-10 items-center gap-1.5 rounded-sm px-2 vx-body-md-medium text-fg hover:bg-subtle"
        >
          <Icon name={copied ? "check" : "copy"} size={18} />
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      {r.status === "failed" && r.failure ? (
        <p className="flex items-start gap-2.5 rounded-md bg-subtle p-3.5 vx-body-md text-fg">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-muted" />
          {r.failure}
        </p>
      ) : r.status === "pending" ? (
        <p className="flex items-start gap-2.5 rounded-md bg-warning-bg p-3.5 vx-body-md text-fg">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
          Waiting for the voter to approve. Votes count once it is paid.
        </p>
      ) : null}
      <dl className="flex flex-col">
        {items.map(([k, v]) => (
          <div key={k} className={cx("flex items-start justify-between gap-6 border-t border-border py-3", k === "You get" && "vx-body-md-strong")}>
            <dt className="shrink-0 vx-body-md text-muted">{k}</dt>
            <dd className={cx("min-w-0 text-right text-fg tabular [overflow-wrap:anywhere]", k === "You get" ? "vx-body-md-strong" : "vx-body-md-medium")}>{v}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

function Empty({ icon, title, line, action }: { icon: "wallet" | "search"; title: string; line: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
      <span aria-hidden className="grid size-16 place-items-center rounded-full bg-subtle text-fg md:bg-bg">
        <Icon name={icon} size={28} />
      </span>
      <h2 className="mt-3 vx-heading-lg text-fg">{title}</h2>
      <p className="max-w-[420px] vx-body-lg text-muted">{line}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

function Th({ children, className, right }: { children: React.ReactNode; className?: string; right?: boolean }) {
  return (
    <th scope="col" className={cx("py-2.5 vx-caption-medium font-medium whitespace-nowrap text-muted", right ? "pr-6 text-right" : "pr-4", className)}>
      {children}
    </th>
  );
}

function SelectDot({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cx("grid size-6 shrink-0 place-items-center rounded-full", on ? "bg-primary text-on-primary" : "border border-border-strong")}>
      {on ? <Icon name="check" size={14} /> : null}
    </span>
  );
}

/** Phones: pull down from the top of the page to refresh. Returns how far the finger has pulled. */
function usePullToRefresh(onRefresh: () => void, enabled: boolean): number {
  const [pull, setPull] = useState(0);
  useEffect(() => {
    if (!enabled || !window.matchMedia("(max-width: 767px)").matches) return;
    let startY: number | null = null;
    let dy = 0;
    const down = (e: TouchEvent) => {
      startY = window.scrollY <= 0 ? (e.touches[0]?.clientY ?? null) : null;
      dy = 0;
    };
    const move = (e: TouchEvent) => {
      if (startY === null) return;
      dy = Math.max(0, (e.touches[0]?.clientY ?? startY) - startY);
      setPull(Math.min(dy, 96));
    };
    const up = () => {
      if (startY !== null && dy > 72) onRefresh();
      startY = null;
      dy = 0;
      setPull(0);
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    window.addEventListener("touchcancel", up);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
      window.removeEventListener("touchcancel", up);
    };
  }, [enabled, onRefresh]);
  return pull;
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { StatusBadge, type EventStatus } from "@/components/ui/badges";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { toCsv } from "@/lib/csv";
import { cx } from "@/lib/cx";
import { formatMoney } from "@/lib/money";
import { Checkbox } from "../events/[id]/categories/categories-view";

// O15 · Finance. Payout account, money across all events, and money per event.
// Paystack splits every payment at checkout, so there is no withdraw: the organiser's share settles
// to their account the next working day. Desktop: tiles, then a table with checkboxes (export selected).
// Tablet: tiles in two columns, two-line rows. Phone: press and hold a row (or tap Select) to select.

export type FinanceData = {
  payoutLabel: string | null;
  canChangePayout: boolean;
  totals: {
    currency: string;
    payments: number;
    votes: number;
    revenueMinor: number;
    votexFeeMinor: number;
    paystackFeeMinor: number;
    paidToYouMinor: number;
  }[];
  events: {
    id: string;
    name: string;
    status: EventStatus;
    currency: string;
    payments: number;
    votes: number;
    revenueMinor: number;
    feesMinor: number;
    paidToYouMinor: number;
  }[];
};

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

export function FinanceView({ data }: { data: FinanceData | null }) {
  if (!data) {
    return (
      <Page>
        <Header />
        <div className="flex flex-col items-center gap-2 rounded-md border border-border bg-bg px-6 py-14 text-center">
          <span aria-hidden className="grid size-12 place-items-center rounded-full bg-subtle text-muted">
            <Icon name="lock" size={22} />
          </span>
          <p className="mt-2 vx-body-lg-strong text-fg">Only owners and finance can see money.</p>
          <p className="vx-body-md text-muted">Ask the owner of your team for access.</p>
        </div>
      </Page>
    );
  }

  const hasPayments = data.totals.some((t) => t.payments > 0);

  return (
    <Page>
      <Header />
      <PayoutCard label={data.payoutLabel} canChange={data.canChangePayout} />
      {hasPayments ? (
        <>
          {data.totals.map((t) => (
            <Totals key={t.currency} t={t} showCurrency={data.totals.length > 1} />
          ))}
          <EventsList events={data.events} />
        </>
      ) : (
        <div className="flex flex-col items-center gap-1 rounded-md border border-border bg-bg px-6 py-14 text-center">
          <span aria-hidden className="mb-2 grid size-12 place-items-center rounded-full bg-subtle text-muted">
            <Icon name="wallet" size={22} />
          </span>
          <p className="vx-body-lg-strong text-fg">No payments yet</p>
          <p className="max-w-[360px] vx-body-md text-muted">Money shows here once voters pay for votes in your events.</p>
          <Link href="/events" className="vx-press mt-4 inline-flex h-11 items-center rounded-md border border-border-strong px-4 vx-body-md-strong text-fg hover:bg-subtle">
            Go to your events
          </Link>
        </div>
      )}
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <div className="vx-anim-rise flex flex-1 flex-col gap-4 px-5 pt-5 pb-28 md:gap-5 md:px-6 md:pt-7 md:pb-10 lg:gap-6 lg:px-7 lg:pt-8 xl:px-10">{children}</div>;
}

function Header() {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="vx-heading-lg text-fg md:vx-heading-xl">Finance</h1>
      <p className="vx-body-md text-muted">Paystack pays your share to your account the next working day.</p>
    </div>
  );
}

function PayoutCard({ label, canChange }: { label: string | null; canChange: boolean }) {
  return (
    <section aria-labelledby="payout-title" className="flex flex-col gap-4 rounded-md border border-border bg-bg p-5 md:flex-row md:items-center md:gap-6 md:p-6">
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-md bg-subtle text-fg max-md:hidden">
        <Icon name="wallet" size={22} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 id="payout-title" className="vx-caption-medium text-muted">
          Payout account
        </h2>
        <p className={cx("truncate vx-body-lg-strong", label ? "text-fg" : "text-muted")}>{label ?? "Not added yet"}</p>
        <p className="vx-caption text-muted">
          {label ? "Your share of every payment settles here. There is nothing to withdraw." : "Add an account so voters can pay and you get paid."}
        </p>
      </div>
      {canChange ? (
        <ButtonLink href="/settings/payout?next=/finance" size="md" variant={label ? "secondary" : "primary"} className="max-md:h-12 max-md:w-full">
          {label ? "Change account" : "Add account"}
        </ButtonLink>
      ) : (
        <p className="vx-caption text-muted md:max-w-[200px] md:text-right">Only the owner can change it.</p>
      )}
    </section>
  );
}

function Totals({ t, showCurrency }: { t: FinanceData["totals"][number]; showCurrency: boolean }) {
  const money = (m: number) => formatMoney({ minor: m, currency: t.currency });
  return (
    <section aria-label={`Totals${showCurrency ? ` in ${t.currency}` : ""}`} className="flex flex-col gap-2">
      {showCurrency ? <h2 className="vx-caption-medium text-muted">In {t.currency}</h2> : null}
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Tile label="Paid to you" value={money(t.paidToYouMinor)} note="After all fees" strong />
        <Tile label="Votes revenue" value={money(t.revenueMinor)} note={`${plural(t.payments, "payment", "payments")} · ${plural(t.votes, "vote", "votes")}`} />
        <Tile label="Votex fee" value={money(t.votexFeeMinor)} note="Taken at checkout" />
        <Tile label="Paystack fee" value={money(t.paystackFeeMinor)} note="Paid from your share" />
      </div>
    </section>
  );
}

function Tile({ label, value, note, strong }: { label: string; value: string; note: string; strong?: boolean }) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5 rounded-md border p-5", strong ? "border-fg bg-bg" : "border-border bg-bg")}>
      <p className="vx-caption-medium text-muted">{label}</p>
      <p className="truncate vx-heading-lg text-fg tabular">{value}</p>
      <p className="truncate vx-caption text-muted">{note}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Money per event, with select and export (rule 8)
// ---------------------------------------------------------------------------

function EventsList({ events }: { events: FinanceData["events"] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const selecting = selectMode || selected.size > 0;
  const all = events.length > 0 && events.every((e) => selected.has(e.id));

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const toggle = (id: string) =>
    setSelected((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const clear = () => {
    setSelected(new Set());
    setSelectMode(false);
  };
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };

  const exportSelected = () => {
    const picked = events.filter((e) => selected.has(e.id));
    if (!picked.length) return;
    const money = (m: number, c: string) => formatMoney({ minor: m, currency: c });
    const csv = toCsv([
      ["event", "status", "currency", "payments", "votes", "revenue", "fees", "paid_to_you"],
      ...picked.map((e) => [e.name, e.status, e.currency, String(e.payments), String(e.votes), money(e.revenueMinor, e.currency), money(e.feesMinor, e.currency), money(e.paidToYouMinor, e.currency)]),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "finance-by-event.csv";
    a.click();
    URL.revokeObjectURL(url);
    setToast(`Exported ${plural(picked.length, "event", "events")}`);
    clear();
  };

  return (
    <section aria-labelledby="by-event" className="flex flex-col gap-3">
      {/* Title, or the action bar while events are selected */}
      {selected.size > 0 ? (
        <div className="hidden h-[58px] items-center gap-2 rounded-md bg-primary py-2.5 pr-3 pl-4 text-on-primary lg:flex" aria-live="polite">
          <span className="vx-body-md-strong">{plural(selected.size, "event", "events")} selected</span>
          <span className="flex-1" />
          <button type="button" onClick={exportSelected} className="h-[38px] rounded-sm bg-white/12 px-3 vx-body-md-medium hover:bg-white/20">
            Export {num(selected.size)}
          </button>
          <button type="button" aria-label="Clear selection" onClick={clear} className="grid size-9 place-items-center rounded-sm hover:bg-white/12">
            <Icon name="close" size={20} />
          </button>
        </div>
      ) : null}
      <div className={cx("flex items-center gap-3", selected.size > 0 && "lg:hidden")}>
        {selecting ? (
          <>
            <button type="button" aria-label="Stop selecting" onClick={clear} className="-ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle lg:hidden">
              <Icon name="close" />
            </button>
            <h2 id="by-event" className="flex-1 vx-body-lg-strong text-fg" aria-live="polite">
              {num(selected.size)} selected
            </h2>
            <button type="button" onClick={() => setSelected(all ? new Set() : new Set(events.map((e) => e.id)))} className="px-1 py-2 vx-body-md-medium text-fg underline-offset-4 hover:underline lg:hidden">
              {all ? "Select none" : "Select all"}
            </button>
          </>
        ) : (
          <>
            <h2 id="by-event" className="flex-1 vx-body-lg-strong text-fg">
              By event
            </h2>
            <button type="button" onClick={() => setSelectMode(true)} className="px-1 py-2 vx-body-md-medium text-fg underline-offset-4 hover:underline lg:hidden">
              Select
            </button>
          </>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden rounded-md border border-border bg-bg p-2 lg:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Money per event, latest payment first</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="w-11 py-2.5 pl-3">
                <Checkbox
                  label="Select all events"
                  checked={all}
                  mixed={!all && selected.size > 0}
                  onChange={() => setSelected(all ? new Set() : new Set(events.map((e) => e.id)))}
                />
              </th>
              <Th className="pl-3">Event</Th>
              <Th>Status</Th>
              <Th right>Votes</Th>
              <Th right>Revenue</Th>
              <Th right className="hidden xl:table-cell">
                Fees
              </Th>
              <Th right>Paid to you</Th>
              <th scope="col" className="w-10">
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => {
              const on = selected.has(e.id);
              const money = (m: number) => formatMoney({ minor: m, currency: e.currency });
              return (
                <tr key={e.id} className={cx("border-b border-border transition-colors last:border-0 hover:bg-subtle/60", on && "bg-subtle")}>
                  <td className="py-3 pl-3">
                    <Checkbox label={`Select ${e.name}`} checked={on} onChange={() => toggle(e.id)} />
                  </td>
                  <td className="max-w-[280px] truncate py-3 pr-4 pl-3 vx-body-md-medium text-fg">
                    <Link href={`/events/${e.id}/transactions`} className="underline-offset-4 hover:underline">
                      {e.name}
                    </Link>
                  </td>
                  <td className="py-3 pr-4">
                    <StatusBadge status={e.status} />
                  </td>
                  <td className="py-3 pr-6 text-right vx-body-md text-fg tabular">{num(e.votes)}</td>
                  <td className="py-3 pr-6 text-right whitespace-nowrap vx-body-md text-fg tabular">{money(e.revenueMinor)}</td>
                  <td className="hidden py-3 pr-6 text-right whitespace-nowrap vx-body-md text-muted tabular xl:table-cell">− {money(e.feesMinor)}</td>
                  <td className="py-3 pr-6 text-right whitespace-nowrap vx-body-md-strong text-fg tabular">{money(e.paidToYouMinor)}</td>
                  <td className="py-3 pr-3 text-right">
                    <Link href={`/events/${e.id}/transactions`} aria-label={`Payments for ${e.name}`} className="-m-2 inline-grid size-9 place-items-center rounded-sm text-muted hover:bg-subtle">
                      <Icon name="chevron-right" size={18} />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Phone and tablet: two-line rows */}
      <ul className="-mx-5 flex flex-col border-y border-border bg-bg md:mx-0 md:rounded-md md:border lg:hidden">
        {events.map((e) => {
          const on = selected.has(e.id);
          const money = (m: number) => formatMoney({ minor: m, currency: e.currency });
          const body = (
            <>
              {selecting ? <SelectDot on={on} /> : null}
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 truncate vx-body-lg-medium text-fg">{e.name}</span>
                  <span className="shrink-0 vx-body-lg-medium text-fg tabular">{money(e.paidToYouMinor)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate vx-caption text-muted tabular">
                    {plural(e.votes, "vote", "votes")} · {money(e.revenueMinor)} revenue
                  </span>
                  <StatusBadge status={e.status} />
                </span>
              </span>
              {!selecting ? <Icon name="chevron-right" size={18} className="shrink-0 text-muted" /> : null}
            </>
          );
          const rowCls = cx("vx-press flex min-h-[72px] w-full items-center gap-3 px-5 py-3 text-left select-none md:px-4", on && "bg-subtle");
          return (
            <li key={e.id} className="border-b border-border last:border-0">
              {selecting ? (
                <button type="button" aria-pressed={on} onClick={() => toggle(e.id)} className={rowCls}>
                  {body}
                </button>
              ) : (
                <Link
                  href={`/events/${e.id}/transactions`}
                  onPointerDown={() => {
                    held.current = false;
                    press.current = setTimeout(() => {
                      held.current = true;
                      setSelectMode(true);
                      toggle(e.id);
                      press.current = null;
                    }, 500);
                  }}
                  onPointerUp={cancelPress}
                  onPointerLeave={cancelPress}
                  onPointerCancel={cancelPress}
                  onContextMenu={(ev) => ev.preventDefault()}
                  onClick={(ev) => {
                    if (held.current) ev.preventDefault();
                  }}
                  className={rowCls}
                >
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>

      {/* Phone and tablet bottom action while selecting */}
      {selecting ? (
        <div className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-bg px-5 pt-3 pb-[max(24px,env(safe-area-inset-bottom))] lg:hidden">
          <Button size="md" block className="h-12 gap-2" disabled={selected.size === 0} onClick={exportSelected}>
            <Icon name="download" size={20} />
            {selected.size === 0 ? "Export" : `Export ${num(selected.size)}`}
          </Button>
        </div>
      ) : null}

      {toast ? (
        <div className="pointer-events-none fixed inset-x-4 bottom-28 z-[60] flex justify-center md:bottom-8">
          <Toast type="success" message={toast} className="vx-anim-rise pointer-events-auto shadow-sheet" />
        </div>
      ) : null}
    </section>
  );
}

function Th({ children, right, className }: { children: React.ReactNode; right?: boolean; className?: string }) {
  return (
    <th scope="col" className={cx("py-2.5 pr-4 vx-caption-medium font-medium whitespace-nowrap text-muted", right && "pr-6 text-right", className)}>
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

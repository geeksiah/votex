"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { Checkbox } from "../categories/categories-view";
import { activityCsv, type ActivityEntry, type ActivityFilter } from "./entries";

// O19 · Activity with "Pattern · Bulk select". Owners and admins only.
// One feed for every size, grouped by day under sticky day headings, newest first.
// Desktop: a checkbox per entry and the dark action bar. Tablet: the feed in a card.
// Phone: full width; press and hold an entry (or tap Select) to select, export from the bottom bar.

export type ActivityData = {
  entries: ActivityEntry[];
  /** Entries in the current filter. */
  total: number;
  counts: Record<ActivityFilter, number>;
  filter: ActivityFilter;
  shown: number;
  maxShown: number;
  exportUrl: string;
};

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

const FILTERS: [ActivityFilter, string][] = [
  ["all", "All"],
  ["voting", "Voting"],
  ["money", "Money"],
  ["changes", "Changes"],
];

const EMPTY: Record<ActivityFilter, [string, string]> = {
  all: ["No activity yet", "Publishing, pausing and price changes show here, with who did them."],
  voting: ["No voting changes yet", "Publishing, pausing, opening and closing show here."],
  money: ["No money changes yet", "Price changes and payment problems show here."],
  changes: ["No other changes yet", "Other changes to this event show here."],
};

export function ActivityView({ data, flags }: { data: ActivityData; flags?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [loading, start] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { entries, total } = data;
  const selecting = selected.size > 0 || selectMode || allMatching;
  const selectedCount = allMatching ? total : selected.size;
  const pageAll = entries.length > 0 && entries.every((e) => selected.has(e.id));
  const exportHref = `${data.exportUrl}${data.filter === "all" ? "" : `?kind=${data.filter}`}`;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const go = (patch: { kind?: ActivityFilter; n?: number }) => {
    const next = { kind: data.filter, n: data.shown, ...patch };
    const sp = new URLSearchParams();
    if (next.kind !== "all") sp.set("kind", next.kind);
    if (next.n > 50) sp.set("n", String(next.n));
    const qs = sp.toString();
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  const clear = () => {
    setSelected(new Set());
    setAllMatching(false);
    setSelectMode(false);
  };

  const toggle = (id: string) => {
    if (allMatching) {
      setAllMatching(false);
      setSelected(new Set(entries.filter((x) => x.id !== id).map((x) => x.id)));
      return;
    }
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  function exportSelected() {
    if (allMatching) {
      window.location.href = exportHref;
      setToast(`Exporting ${plural(total, "entry", "entries")}`);
      clear();
      return;
    }
    const picked = entries.filter((e) => selected.has(e.id));
    const url = URL.createObjectURL(new Blob([activityCsv(picked)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "activity-selected.csv";
    a.click();
    URL.revokeObjectURL(url);
    setToast(`Exported ${plural(picked.length, "entry", "entries")}`);
    clear();
  }

  // Entries arrive newest first; group them under their day.
  const days: { day: string; items: ActivityEntry[] }[] = [];
  for (const e of entries) {
    const last = days[days.length - 1];
    if (last && last.day === e.day) last.items.push(e);
    else days.push({ day: e.day, items: [e] });
  }

  const hasAny = data.counts.all > 0;
  const [emptyTitle, emptyLine] = EMPTY[data.filter];

  return (
    <div className="flex flex-1 flex-col gap-4 px-5 pt-5 pb-8 md:gap-5 md:px-6 md:pt-7 lg:gap-6 lg:px-7 lg:pt-8 xl:px-10">
      {/* Phone and tablet select bar replaces the header while selecting */}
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
          <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.015em] text-fg md:vx-heading-xl">Activity</h1>
          <p className="truncate vx-caption text-muted md:vx-body-md">
            Every change and every flag, kept for the audit report{hasAny ? ` · ${plural(data.counts.all, "entry", "entries")}` : ""}
          </p>
        </div>
        {hasAny ? (
          <>
            <button type="button" onClick={() => setSelectMode(true)} className="px-1 py-2 vx-body-md-medium text-fg underline-offset-4 hover:underline lg:hidden">
              Select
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

      {flags}

      {/* Filters, or the dark action bar while entries are selected (desktop) */}
      {hasAny ? (
        selectedCount > 0 ? (
          <div className="hidden h-[58px] items-center gap-2 rounded-md bg-primary py-2.5 pr-3 pl-4 text-on-primary lg:flex" aria-live="polite">
            <span className="vx-body-md-strong">{allMatching ? `All ${num(total)} selected` : `${num(selected.size)} selected`}</span>
            {!allMatching && pageAll && total > entries.length ? (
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
          <div className={cx("-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] md:mx-0 md:px-0", selecting && "max-lg:hidden")}>
            {FILTERS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={data.filter === k}
                onClick={() => {
                  clear();
                  go({ kind: k, n: 50 });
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
        )
      ) : null}

      {entries.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
          <span aria-hidden className="grid size-16 place-items-center rounded-full bg-subtle text-fg md:bg-bg">
            <Icon name="list" size={28} />
          </span>
          <h2 className="mt-3 vx-heading-lg text-fg">{emptyTitle}</h2>
          <p className="max-w-[420px] vx-body-lg text-muted">{emptyLine}</p>
        </div>
      ) : (
        <div aria-busy={loading} className={cx("flex flex-col gap-4 transition-opacity", loading && "opacity-60")}>
          <div className="-mx-5 flex flex-col md:mx-0 md:rounded-md md:border md:border-border md:bg-bg">
            {/* Desktop: select every entry shown */}
            <div className="hidden items-center gap-3 border-b border-border px-5 py-2.5 lg:flex">
              <Checkbox
                label="Select all on this page"
                checked={pageAll || allMatching}
                mixed={!pageAll && entries.some((e) => selected.has(e.id))}
                onChange={() => {
                  setAllMatching(false);
                  setSelected(pageAll || allMatching ? new Set() : new Set(entries.map((e) => e.id)));
                }}
              />
              <span className="vx-caption-medium text-muted">Select all</span>
            </div>

            {days.map((d, di) => (
              <section key={d.day} aria-labelledby={`day-${di}`}>
                <h2
                  id={`day-${di}`}
                  className={cx(
                    "sticky top-[60px] z-10 border-b border-border bg-bg px-5 py-2.5 vx-caption-strong text-muted md:top-[108px] lg:top-0",
                    di === 0 && "md:rounded-t-md lg:rounded-none",
                  )}
                >
                  {d.day}
                </h2>
                <ul className="flex flex-col">
                  {d.items.map((e) => {
                    const on = allMatching || selected.has(e.id);
                    return (
                      <li
                        key={e.id}
                        onPointerDown={(ev) => {
                          if (ev.pointerType === "mouse" || selecting) return;
                          press.current = setTimeout(() => {
                            setSelectMode(true);
                            toggle(e.id);
                            press.current = null;
                          }, 500);
                        }}
                        onPointerUp={() => press.current && clearTimeout(press.current)}
                        onPointerLeave={() => press.current && clearTimeout(press.current)}
                        onPointerCancel={() => press.current && clearTimeout(press.current)}
                        onContextMenu={(ev) => selecting || ev.preventDefault()}
                        className={cx("relative flex items-start gap-3.5 border-b border-border px-5 py-4 last:border-0 max-lg:select-none", on && "bg-subtle")}
                      >
                        <span className="hidden pt-2 lg:block">
                          <Checkbox label={`Select: ${e.text}, ${e.when}`} checked={on} onChange={() => toggle(e.id)} />
                        </span>
                        {selecting ? (
                          <button
                            type="button"
                            aria-pressed={on}
                            aria-label={`Select: ${e.text}, ${e.when}`}
                            onClick={() => toggle(e.id)}
                            className="absolute inset-0 lg:hidden"
                          />
                        ) : null}
                        {selecting ? (
                          <span aria-hidden className={cx("mt-2 grid size-6 shrink-0 place-items-center rounded-full lg:hidden", on ? "bg-primary text-on-primary" : "border border-border-strong")}>
                            {on ? <Icon name="check" size={14} /> : null}
                          </span>
                        ) : null}
                        <span
                          aria-hidden
                          className={cx(
                            "grid size-9 shrink-0 place-items-center rounded-full",
                            e.icon === "alert" || e.icon === "pause" ? "bg-warning-bg text-warning-fg" : on ? "bg-bg text-fg" : "bg-subtle text-fg",
                          )}
                        >
                          <Icon name={e.icon} size={18} />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex items-baseline gap-3">
                            <p className="min-w-0 flex-1 vx-body-md-strong text-fg md:vx-body-lg-medium">{e.text}</p>
                            <span className="shrink-0 vx-caption text-muted tabular max-md:hidden">{e.time}</span>
                          </div>
                          {e.detail ? <p className="vx-body-md text-muted">{e.detail}</p> : null}
                          {e.reason ? <p className="mt-1 border-l-2 border-border-strong pl-3 vx-body-md text-fg">Reason: {e.reason}</p> : null}
                          <p className="mt-0.5 truncate vx-caption text-muted">
                            {e.who}
                            <span className="md:hidden"> · {e.when}</span>
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          <div className="flex flex-col items-center gap-3 pt-1">
            <p className="vx-caption text-muted">
              Showing {num(entries.length)} of {num(total)}
            </p>
            {entries.length < total && entries.length < data.maxShown ? (
              <Button size="md" variant="secondary" busy={loading} onClick={() => go({ n: data.shown + 50 })}>
                Show more
              </Button>
            ) : entries.length < total ? (
              <p className="max-w-[360px] text-center vx-caption text-muted">Export to see the rest.</p>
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

      {toast ? (
        <div className="pointer-events-none fixed inset-x-4 bottom-28 z-[60] flex justify-center md:bottom-8">
          <Toast type="success" message={toast} className="vx-anim-rise pointer-events-auto shadow-sheet" />
        </div>
      ) : null}
    </div>
  );
}

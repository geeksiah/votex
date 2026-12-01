"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Photo } from "@/components/public/event-browser";
import { Icon } from "@/components/ui/icon";
import { SearchField } from "@/components/ui/search-field";
import { cx } from "@/lib/cx";
import type { PublicCategory, ResultRow } from "@/lib/public-event";

const fmt = (n: number) => new Intl.NumberFormat("en-GH").format(n);
const pct = (v: number, t: number) => (t ? Math.round((v / t) * 100) : 0);

/** Re-reads the page every few seconds while the tab is visible; the DOM stays, so bars glide. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!seconds) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

export function ResultsSidebar({ slug, categories, selectedId }: { slug: string; categories: PublicCategory[]; selectedId?: string }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => categories.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase())), [q, categories]);
  let lastGroup: string | null | undefined;
  return (
    <div className="flex flex-col">
      <h2 className="px-2.5 pb-3 vx-body-lg-strong text-fg">Results by category</h2>
      {categories.length > 6 ? <SearchField value={q} onValueChange={setQ} label="Search categories" className="mb-3 h-11" /> : null}
      <ul className="flex flex-col">
        {shown.map((c) => {
          const head = c.group !== lastGroup && c.group ? c.group : null;
          lastGroup = c.group;
          return (
            <li key={c.id}>
              {head ? <p className="px-2.5 pt-4 pb-1.5 vx-caption-medium text-muted">{head}</p> : null}
              <Link
                href={`/${slug}/results?c=${c.id}`}
                scroll={false}
                aria-current={c.id === selectedId ? "page" : undefined}
                className={cx("vx-press flex min-h-10 items-center rounded-sm px-2.5 py-2", c.id === selectedId ? "bg-subtle vx-body-md-strong text-fg" : "vx-body-md text-fg hover:bg-subtle")}
              >
                {c.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function CategoryPicker({ slug, categories, selectedId, className }: { slug: string; categories: PublicCategory[]; selectedId: string; className?: string }) {
  const router = useRouter();
  if (categories.length < 2) return null;
  return (
    <label className={cx("relative flex flex-col rounded-md border border-border-strong px-4 py-2.5 focus-within:border-2 focus-within:border-focus", className)}>
      <span className="vx-caption text-muted">Category</span>
      <select
        value={selectedId}
        onChange={(e) => router.push(`/${slug}/results?c=${e.target.value}`, { scroll: false })}
        className="appearance-none bg-transparent pr-8 vx-body-md-strong text-fg outline-none"
      >
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <Icon name="chevron-right" size={20} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 rotate-90 text-muted" />
    </label>
  );
}

export function TopThree({ rows, total, className }: { rows: ResultRow[]; total: number; className?: string }) {
  const top = rows.slice(0, 3);
  if (!total) return null;
  return (
    <div className={cx("grid grid-cols-3 gap-2.5", className)}>
      {top.map((r, i) => (
        <div key={r.contestantId} className={cx("flex min-w-0 flex-col items-center gap-2 rounded-md border px-2 py-4", i === 0 ? "border-transparent bg-subtle" : "border-border")}>
          <div className="relative">
            <Photo name={r.name} src={r.photoUrl} size="thumb" className="size-16 rounded-full" />
            <span className="absolute -right-0.5 -bottom-0.5 grid size-6 place-items-center rounded-full border-2 border-bg bg-fg text-[12px] font-semibold text-bg">{i + 1}</span>
          </div>
          <span className="w-full truncate text-center vx-caption-medium text-fg">{r.name}</span>
          <span className="vx-heading-md text-fg tabular">{r.points !== undefined ? `${r.points.toFixed(1)} pts` : `${pct(r.votes, total)}%`}</span>
        </div>
      ))}
    </div>
  );
}

export function RankList({ rows, total, tone = "light" }: { rows: ResultRow[]; total: number; tone?: "light" | "dark" }) {
  const dark = tone === "dark";
  return (
    <>
      <ol className="flex flex-col">
        {rows.map((r, i) => (
          <li key={r.contestantId} className={cx("group flex items-center gap-4 border-b py-4 last:border-0", dark ? "border-white/10" : "border-border")} title={`${fmt(r.votes)} votes`}>
            <span className={cx("w-5 shrink-0 vx-body-md-medium tabular", dark ? "text-white/50" : "text-muted")}>{i + 1}</span>
            <Photo name={r.name} src={r.photoUrl} size="thumb" className="size-11 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex items-baseline gap-3">
                <span className={cx("flex-1 truncate vx-body-lg-medium", dark ? "text-white" : "text-fg")}>{r.name}</span>
                <span className={cx("vx-body-lg-strong tabular", dark ? "text-white" : "text-fg")}>{r.points !== undefined ? `${r.points.toFixed(1)} pts` : `${pct(r.votes, total)}%`}</span>
              </div>
              <div className={cx("h-2 overflow-hidden rounded-full", dark ? "bg-white/10" : "bg-subtle")}>
                <div
                  className={cx("h-full rounded-full transition-[width] duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)]", dark ? "bg-white" : "bg-fg")}
                  style={{ width: `${total ? Math.max(r.votes ? 1 : 0, (r.votes / total) * 100) : 0}%` }}
                />
              </div>
              <span className={cx("vx-caption tabular", dark ? "text-white/60" : "text-muted")}>
                {fmt(r.votes)} {r.votes === 1 ? "vote" : "votes"}
                {r.judges !== undefined && r.judges !== null ? ` · judges ${r.judges.toFixed(1)}` : ""} · {r.code}
              </span>
            </div>
          </li>
        ))}
      </ol>
      <table className="sr-only">
        <caption>Votes per nominee</caption>
        <thead>
          <tr>
            <th scope="col">Place</th>
            <th scope="col">Name</th>
            <th scope="col">Votes</th>
            <th scope="col">Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.contestantId}>
              <td>{i + 1}</td>
              <td>{r.name}</td>
              <td>{r.votes}</td>
              <td>{pct(r.votes, total)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

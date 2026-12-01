"use client";

import { useEffect, useState } from "react";
import { Photo } from "@/components/public/event-browser";
import { EventLogo } from "@/components/ui/badges";
import { cx } from "@/lib/cx";
import type { ResultRow } from "@/lib/public-event";
import { AutoRefresh } from "../results/results-parts";

const fmt = (n: number) => new Intl.NumberFormat("en-GH").format(n);

export function LiveScreen({
  dark,
  event,
  category,
  rows,
  qr,
  link,
}: {
  dark: boolean;
  event: { name: string; accent: string | null; logoUrl: string | null; status: string; showResults: boolean };
  category: { name: string } | null;
  rows: ResultRow[];
  qr: string;
  link: string;
}) {
  const total = rows.reduce((a, r) => a + r.votes, 0);
  const pages = Math.max(1, Math.ceil(rows.length / 4));
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (pages < 2) return;
    const t = setInterval(() => setPage((p) => (p + 1) % pages), 10_000);
    return () => clearInterval(t);
  }, [pages]);
  const shown = rows.slice((page % pages) * 4, (page % pages) * 4 + 4);
  const leader = rows[0];
  const t = dark ? { bg: "bg-[#09090b]", fg: "text-white", muted: "text-white/60", line: "border-white/10", track: "bg-white/10", bar: "bg-white" } : { bg: "bg-white", fg: "text-[#09090b]", muted: "text-[#71717a]", line: "border-[#e4e4e7]", track: "bg-[#f4f4f5]", bar: "bg-[#09090b]" };

  return (
    <div className={cx("fixed inset-0 grid place-items-center overflow-hidden", t.bg)}>
      <AutoRefresh seconds={10} />
      <div className="flex aspect-video w-full max-w-[177.78dvh] gap-[3.2%] p-[2.6%]" style={{ fontSize: "min(1.6vw, 2.85dvh)" }}>
        <div className="relative h-full w-[37%] shrink-0 overflow-hidden rounded-[1.2em]">
          {leader && total ? (
            <>
              <Photo name={leader.name} src={leader.photoUrl} className="!aspect-auto h-full !rounded-none text-[5em]" />
              <span className="absolute bottom-[1.2em] left-[1.2em] rounded-[0.5em] bg-black/80 px-[0.9em] py-[0.5em] text-[1em] font-medium text-white">
                Leading · {leader.name} · {Math.round((leader.votes / total) * 100)}%
              </span>
            </>
          ) : (
            <div className={cx("grid h-full place-items-center", dark ? "bg-white/5" : "bg-[#f4f4f5]")}>
              <EventLogo name={event.name} size={64} src={event.logoUrl} accent={event.accent} className="scale-[2]" />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-[0.7em]">
            <EventLogo name={event.name} size={40} src={event.logoUrl} accent={event.accent} className="!size-[2.2em] !text-[0.75em]" />
            <span className={cx("text-[1.15em] font-medium", t.muted)}>{event.name}</span>
            <span className={cx("rounded-[0.35em] px-[0.5em] py-[0.15em] text-[0.7em] font-medium", event.status === "closed" ? "bg-white/10 text-white/70" : "bg-[#14532d] text-[#86efac]")}>
              <span aria-hidden className={cx("mr-[0.35em] inline-block size-[0.45em] rounded-full align-middle", event.status === "closed" ? "bg-white/60" : "bg-[#86efac] vx-anim-pulse")} />
              {event.status === "closed" ? "Final" : "Live"}
            </span>
          </div>
          <h1 className={cx("mt-[0.5em] truncate text-[2.7em] leading-[1.1] font-semibold tracking-[-0.02em]", t.fg)}>{category?.name ?? event.name}</h1>
          <ol className="mt-[1em] flex flex-1 flex-col">
            {event.showResults && total ? (
              shown.map((r) => {
                const place = rows.indexOf(r) + 1;
                return (
                  <li key={r.contestantId} className={cx("vx-anim-rise flex items-center gap-[1em] border-b py-[0.8em] last:border-0", t.line)}>
                    <span className={cx("w-[1.2em] text-[1.1em] tabular", t.muted)}>{place}</span>
                    <Photo name={r.name} src={r.photoUrl} size="thumb" className="!size-[2.6em] rounded-full !text-[0.8em]" />
                    <div className="flex min-w-0 flex-1 flex-col gap-[0.35em]">
                      <div className="flex items-baseline">
                        <span className={cx("flex-1 truncate text-[1.35em] font-medium", t.fg)}>{r.name}</span>
                        <span className={cx("text-[1.35em] font-semibold tabular", t.fg)}>{Math.round((r.votes / total) * 100)}%</span>
                      </div>
                      <div className={cx("h-[0.45em] overflow-hidden rounded-full", t.track)}>
                        <div className={cx("h-full rounded-full transition-[width] duration-1000 ease-out", t.bar)} style={{ width: `${(r.votes / total) * 100}%` }} />
                      </div>
                      <span className={cx("text-[0.8em] tabular", t.muted)}>
                        {fmt(r.votes)} votes · {r.code}
                      </span>
                    </div>
                  </li>
                );
              })
            ) : (
              <li className={cx("grid flex-1 place-items-center text-center text-[1.6em] font-medium", t.muted)}>
                {event.showResults ? "Votes show here as they come in" : "Results show after voting closes"}
              </li>
            )}
          </ol>
          <div className="mt-[1em] flex items-center gap-[1.2em]">
            <div className="size-[5.4em] shrink-0 overflow-hidden rounded-[0.5em] bg-white p-[0.25em] [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />
            <div className="flex min-w-0 flex-1 flex-col gap-[0.2em]">
              <span className={cx("text-[1.5em] font-semibold", t.fg)}>Scan to vote</span>
              <span className={cx("truncate text-[0.95em]", t.muted)}>
                {link}
                {total ? ` · ${fmt(total)} votes` : ""}
              </span>
            </div>
            {pages > 1 ? (
              <div className="flex items-center gap-[0.6em]">
                <span className={cx("text-[0.9em] tabular", t.muted)}>
                  {(page % pages) * 4 + 1}–{Math.min(rows.length, (page % pages) * 4 + 4)} of {rows.length}
                </span>
                {Array.from({ length: pages }, (_, i) => (
                  <span key={i} className={cx("h-[0.3em] rounded-full transition-all duration-500", i === page % pages ? `w-[1.4em] ${t.bar}` : `w-[0.5em] ${t.track}`)} />
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

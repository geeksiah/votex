"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { SearchField } from "@/components/ui/search-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import type { JudgeEntry } from "@/lib/judge-portal";
import { isComplete, scoreText, weightedScore, type Criterion } from "@/lib/judging";
import { JudgeHeader } from "../../header";
import { saveScore, setDidNotPerform } from "../../actions";

type Filter = "all" | "todo" | "done";
type Props = { judgeId: string; categoryId: string; judgeName: string; context: string; categoryName: string; criteria: Criterion[]; entries: JudgeEntry[] };

const SCORES = Array.from({ length: 11 }, (_, i) => i);

// O9b · Judge scoring. Every tap saves at once (the database checks the judge, the category and the lock),
// so a dropped tablet loses nothing. Desktop and tablet: list and scoring side by side. Phone: the list,
// then one entry at a time with number boxes, "Save and next" and "Previous".
export function JudgeScoring({ judgeId, categoryId, judgeName, context, categoryName, criteria, entries: initial }: Props) {
  const [entries, setEntries] = useState(initial);
  const done = (e: JudgeEntry) => e.skipped || isComplete(criteria, e.scores);
  const firstTodo = initial.find((e) => !done(e)) ?? initial[0];
  const [selected, setSelected] = useState<string | null>(firstTodo?.id ?? null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const submitHref = `/judge/${judgeId}/${categoryId}/submit`;

  const scoredCount = entries.filter(done).length;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => (filter === "all" || (filter === "done") === done(e)) && (!q || e.name.toLowerCase().includes(q) || e.code.toLowerCase().includes(q.replace(/\s+/g, ""))));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- done() only reads criteria, fixed for the page
  }, [entries, query, filter]);
  const current = entries.find((e) => e.id === selected) ?? null;
  const index = current ? entries.indexOf(current) : -1;

  const update = (id: string, fn: (e: JudgeEntry) => JudgeEntry) => setEntries((list) => list.map((e) => (e.id === id ? fn(e) : e)));

  function setScore(entry: JudgeEntry, criterion: string, value: number | null) {
    const before = entry;
    update(entry.id, (e) => {
      const scores = { ...e.scores };
      if (value === null) delete scores[criterion];
      else scores[criterion] = value;
      return { ...e, skipped: false, scores };
    });
    setError(null);
    start(async () => {
      const r = await saveScore(judgeId, categoryId, entry.id, criterion, value);
      if (r.error) {
        update(entry.id, () => before);
        setError(r.error);
      } else if (r.savedAt) {
        setSavedAt(new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: false }).format(new Date(r.savedAt)));
      }
    });
  }

  function setSkip(entry: JudgeEntry, skip: boolean) {
    const before = entry;
    update(entry.id, (e) => ({ ...e, skipped: skip, scores: skip ? {} : e.scores }));
    start(async () => {
      const r = await setDidNotPerform(judgeId, categoryId, entry.id, skip);
      if (r.error) {
        update(entry.id, () => before);
        setError(r.error);
      }
    });
  }

  /** The next entry still to score after this one, then from the top; null when everything is done. */
  function nextTodo(fromId: string): string | null {
    const i = entries.findIndex((e) => e.id === fromId);
    const order = [...entries.slice(i + 1), ...entries.slice(0, i)];
    return order.find((e) => !done(e))?.id ?? null;
  }

  const allDone = scoredCount === entries.length && entries.length > 0;

  const chips = (
    <div className="flex gap-2 overflow-x-auto">
      {(
        [
          ["all", `All ${entries.length}`],
          ["todo", `Not scored ${entries.length - scoredCount}`],
          ["done", `Scored ${scoredCount}`],
        ] as const
      ).map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={filter === k}
          onClick={() => setFilter(k)}
          className={cx(
            "vx-press inline-flex h-10 shrink-0 items-center rounded-full px-4 vx-body-md-medium transition-colors",
            filter === k ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-subtle",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const progress = (
    <div className="flex items-center gap-3">
      <span className="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-subtle md:max-w-[120px]">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${entries.length ? (scoredCount / entries.length) * 100 : 0}%` }} />
      </span>
      <span className="shrink-0 vx-caption text-muted tabular">
        {scoredCount} of {entries.length} scored
      </span>
    </div>
  );

  const list = (
    <ul className="flex flex-col">
      {visible.length === 0 ? <li className="px-2 py-10 text-center vx-body-md text-muted">{query ? `No entry matches "${query}"` : filter === "todo" ? "Everything is scored." : "Nothing scored yet."}</li> : null}
      {visible.map((e) => (
        <li key={e.id} className="max-md:border-b max-md:border-border">
          <button
            type="button"
            onClick={() => {
              setSelected(e.id);
              setPhoneOpen(true);
            }}
            aria-current={e.id === selected ? "true" : undefined}
            className={cx("flex w-full items-center gap-3 rounded-md px-0 py-2.5 text-left transition-colors md:px-2.5", e.id === selected ? "md:bg-subtle" : "md:hover:bg-subtle/60")}
          >
            <Photo url={e.photoUrl} size="size-11" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate vx-body-md-strong text-fg">{e.name}</span>
              <span className="vx-caption text-muted">{e.code}</span>
            </span>
            <EntryState entry={e} criteria={criteria} />
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <div className="max-md:hidden">
        <JudgeHeader name={judgeName} context={context}>
          <ButtonLink href={submitHref} variant="secondary" size="md">
            Check and submit
          </ButtonLink>
        </JudgeHeader>
      </div>

      {/* Phone: the list */}
      <div className={cx("flex flex-1 flex-col md:hidden", phoneOpen && current && "hidden")}>
        <header className="flex h-14 items-center gap-2 px-4">
          <Link href="/judge" aria-label="Back to categories" className="grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle">
            <Icon name="chevron-left" />
          </Link>
          <h1 className="truncate vx-body-lg-strong text-fg">{categoryName}</h1>
        </header>
        <div className="flex flex-col gap-3 px-6 pb-32">
          {progress}
          <SearchField label="Search name or code" value={query} onValueChange={setQuery} />
          {chips}
          {list}
        </div>
        <div className="fixed inset-x-0 bottom-0 border-t border-border bg-bg px-6 pt-4 pb-[max(16px,env(safe-area-inset-bottom))]">
          <ButtonLink href={submitHref} block>
            Check and submit
          </ButtonLink>
        </div>
      </div>

      <div className="flex flex-1 md:h-[calc(100dvh-64px)]">
        {/* Tablet and desktop: the list */}
        <aside className="hidden w-[280px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-border px-4 py-6 md:flex lg:w-[380px]">
          <div className="flex flex-col gap-2 px-1">
            <h1 className="vx-body-lg-strong text-fg">{categoryName}</h1>
            {progress}
          </div>
          <SearchField label="Name or code" value={query} onValueChange={setQuery} />
          {chips}
          {list}
        </aside>

        {/* Scoring */}
        <section className={cx("flex-1 flex-col overflow-y-auto", phoneOpen && current ? "flex" : "hidden md:flex")}>
          {current ? (
            <>
              <header className="flex h-14 items-center gap-2 px-4 md:hidden">
                <button type="button" onClick={() => setPhoneOpen(false)} aria-label="Back to the list" className="grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle">
                  <Icon name="chevron-left" />
                </button>
                <p className="truncate vx-body-lg-strong text-fg">
                  {index + 1} of {entries.length} · {categoryName}
                </p>
              </header>
              <div className="flex w-full max-w-[860px] flex-col gap-6 px-6 pt-2 pb-40 md:px-6 md:pt-8 md:pb-10 lg:px-10">
                <div className="flex items-center gap-4 md:gap-5">
                  <Photo url={current.photoUrl} size="size-14 md:size-32 lg:size-40" square />
                  <div className="flex min-w-0 flex-col gap-1">
                    <h2 className="vx-heading-md text-fg md:vx-heading-xl">{current.name}</h2>
                    <p className="vx-body-md text-muted">{[current.code, current.subtitle].filter(Boolean).join(" · ")}</p>
                  </div>
                </div>

                {current.skipped ? (
                  <div className="flex flex-col items-start gap-3 rounded-md bg-subtle p-5">
                    <p className="vx-body-md-strong text-fg">Marked &ldquo;Did not perform&rdquo;</p>
                    <p className="vx-body-md text-muted">This entry is left out of your scores.</p>
                    <Button variant="secondary" size="md" onClick={() => setSkip(current, false)}>
                      Score this entry
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-5">
                    {criteria.map((c) => (
                      <div key={c.id} className="flex items-center gap-4 md:flex-col md:items-stretch md:gap-2.5">
                        <div className="flex min-w-0 flex-1 flex-col md:flex-row md:items-baseline">
                          <span className="vx-body-md-strong text-fg md:flex-1 md:vx-body-lg-strong">{c.name}</span>
                          <span className="vx-caption text-muted md:vx-body-md">
                            weight {c.weightPct}%<span className="md:hidden"> · 0 – 10</span>
                          </span>
                        </div>
                        <ScoreTaps value={current.scores[c.id]} label={c.name} onPick={(v) => setScore(current, c.id, v)} />
                        <ScoreBox key={`${current.id}-${c.id}`} value={current.scores[c.id]} label={c.name} onCommit={(v) => setScore(current, c.id, v)} />
                      </div>
                    ))}
                    <div className="flex items-center gap-3 rounded-md bg-subtle px-4 py-4">
                      <span className="flex-1 vx-body-md text-muted">
                        Weighted score so far{savedAt ? <span className="max-md:hidden"> · saved {savedAt}</span> : null}
                      </span>
                      <span className="vx-body-lg-strong text-fg tabular">
                        {scoreText(weightedScore(criteria, current.scores))}
                        <span className="max-md:hidden"> of 10</span>
                      </span>
                    </div>
                  </div>
                )}

                {error ? <Toast type="error" message={error} /> : null}

                <div className="fixed inset-x-0 bottom-0 flex flex-col gap-1 border-t border-border bg-bg px-6 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] md:static md:flex-row-reverse md:items-center md:gap-3 md:border-0 md:p-0">
                  {allDone ? (
                    <ButtonLink href={submitHref} size="md" className="max-md:h-14 max-md:w-full">
                      Check and submit
                    </ButtonLink>
                  ) : (
                    <Button
                      size="md"
                      className="max-md:h-14 max-md:w-full"
                      onClick={() => {
                        const n = nextTodo(current.id);
                        if (n) setSelected(n);
                      }}
                    >
                      Save and next
                    </Button>
                  )}
                  <button
                    type="button"
                    disabled={index <= 0}
                    onClick={() => setSelected(entries[index - 1]!.id)}
                    className="vx-press h-11 rounded-sm px-3 vx-body-md-strong text-fg hover:bg-subtle disabled:opacity-40 md:hidden"
                  >
                    Previous
                  </button>
                  {!current.skipped ? (
                    <button type="button" onClick={() => setSkip(current, true)} className="vx-press h-11 rounded-sm px-3 vx-body-md-medium text-muted hover:bg-subtle hover:text-fg md:mr-auto">
                      Did not perform
                    </button>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            <p className="p-10 vx-body-md text-muted">No entries in this category yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Photo({ url, size, square }: { url: string | null; size: string; square?: boolean }) {
  const shape = square ? "rounded-lg" : "rounded-full";
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- contestant photos from Storage
    <img src={url} alt="" className={cx("shrink-0 bg-subtle object-cover", size, shape)} />
  ) : (
    <span aria-hidden className={cx("shrink-0 bg-subtle", size, shape)} />
  );
}

function EntryState({ entry, criteria }: { entry: JudgeEntry; criteria: Criterion[] }) {
  if (entry.skipped) return <span className="shrink-0 vx-caption text-muted">Did not perform</span>;
  if (isComplete(criteria, entry.scores)) return <span className="shrink-0 vx-body-lg-strong text-fg tabular">{scoreText(weightedScore(criteria, entry.scores))}</span>;
  if (Object.keys(entry.scores).length)
    return (
      <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm bg-warning-bg px-2 vx-caption-medium text-warning-fg">
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
        In progress
      </span>
    );
  return <span className="shrink-0 vx-body-md text-muted">Not scored</span>;
}

/** Tablet and desktop: 0–10 as taps. Tapping the chosen score again clears it. */
function ScoreTaps({ value, label, onPick }: { value: number | undefined; label: string; onPick: (v: number | null) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="hidden flex-wrap gap-[5px] md:flex lg:gap-2">
      {SCORES.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          onClick={() => onPick(value === n ? null : n)}
          className={cx(
            "vx-press grid size-9 place-items-center rounded-full border vx-body-md-medium tabular transition-colors md:size-[34px] lg:size-10",
            value === n ? "border-primary bg-primary text-on-primary" : "border-border-strong text-fg hover:bg-subtle",
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/** Phone: one number box per criterion, saved when a valid 0–10 is typed. */
function ScoreBox({ value, label, onCommit }: { value: number | undefined; label: string; onCommit: (v: number | null) => void }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  return (
    <input
      aria-label={`${label}, 0 to 10`}
      inputMode="numeric"
      maxLength={2}
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/\D/g, "").slice(0, 2);
        setText(t);
        if (t === "") onCommit(null);
        else if (Number(t) <= 10 && String(Number(t)) === t) onCommit(Number(t));
      }}
      className={cx(
        "h-14 w-[88px] shrink-0 rounded-md border bg-bg text-center vx-heading-md text-fg tabular outline-none focus:border-2 focus:border-focus md:hidden",
        text !== "" && (Number(text) > 10 || String(Number(text)) !== text) ? "border-danger-fg" : "border-border-strong",
      )}
    />
  );
}

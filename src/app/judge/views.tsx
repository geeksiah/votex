import Link from "next/link";
import { cx } from "@/lib/cx";
import type { getJudgeCategory, JudgeAssignment } from "@/lib/judge-portal";
import { isComplete, scoreText, weightedScore } from "@/lib/judging";
import { dateTime, dayTime } from "@/lib/when";
import { countryZone } from "@/lib/zoned-time";
import { SubmitBar } from "./[judge]/[category]/submit/submit-bar";
import { JudgeHeader } from "./header";

// O9b screens without data loading, so the pages (and the design fixtures) share them.

export function JudgeHomeView({ email, assignments, done }: { email: string; assignments: JudgeAssignment[]; done?: string }) {
  const name = assignments[0]?.judgeName ?? email;
  const events = [...new Map(assignments.map((a) => [a.eventId, a])).values()];

  return (
    <div className="flex min-h-dvh flex-col bg-bg md:bg-subtle">
      <JudgeHeader name={name}>
        <form action="/sign-out" method="post">
          <button type="submit" className="vx-press rounded-sm px-2 py-2 vx-body-md-medium text-muted hover:text-fg">
            Sign out
          </button>
        </form>
      </JudgeHeader>
      <main className="mx-auto flex w-full max-w-[640px] flex-col gap-6 px-6 pt-8 pb-16 md:pt-12">
        {assignments.length === 0 ? (
          <div className="flex flex-col gap-3 md:rounded-lg md:border md:border-border md:bg-bg md:p-8">
            <h1 className="vx-heading-xl text-fg">No categories yet</h1>
            <p className="vx-body-lg text-muted">
              There are no judging invites for <span className="text-fg">{email}</span>, or the event is not published yet. Ask the organiser to check the email they invited.
            </p>
          </div>
        ) : (
          <>
            <h1 className="vx-heading-xl text-fg">Akwaaba, {name.split(/\s+/).filter((w) => !/^(dr|mr|mrs|ms|prof)\.?$/i.test(w))[0] ?? name}</h1>
            {done ? (
              <p role="status" className="rounded-md bg-success-bg px-4 py-3 vx-body-md-strong text-success-fg">
                {done} submitted. Thank you.
              </p>
            ) : null}
            {events.map((ev) => {
              const list = assignments.filter((a) => a.eventId === ev.eventId);
              const { tz } = countryZone(ev.country);
              return (
                <section key={ev.eventId} className="flex flex-col gap-4">
                  <p className="-mt-3 vx-body-lg text-muted">
                    {[ev.eventName, ev.roundName, ev.roundClosesAt ? `scoring closes ${dayTime(ev.roundClosesAt, tz)}` : null].filter(Boolean).join(" · ")}
                  </p>
                  <ul className="flex flex-col gap-4">
                    {list.map((a) => (
                      <li key={a.categoryId}>
                        <CategoryCard a={a} />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
            <p className="vx-caption text-muted">You only see the categories you were asked to judge. Vote counts stay hidden from judges.</p>
          </>
        )}
      </main>
    </div>
  );
}


function CategoryCard({ a }: { a: JudgeAssignment }) {
  const pct = a.entries ? Math.round((a.scored / a.entries) * 100) : 0;
  const state = a.submittedAt ? "submitted" : a.scored > 0 ? "progress" : "new";
  const [cls, label] =
    state === "submitted" ? ["bg-success-bg text-success-fg", "Submitted"] : state === "progress" ? ["bg-warning-bg text-warning-fg", "In progress"] : ["bg-info-bg text-info-fg", "Not started"];
  return (
    <Link
      href={a.submittedAt ? `/judge/${a.judgeId}/${a.categoryId}/submit` : `/judge/${a.judgeId}/${a.categoryId}`}
      className="vx-press flex flex-col gap-4 rounded-lg border border-border bg-bg p-5 transition-colors hover:border-border-strong"
    >
      <span className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate vx-body-lg-strong text-fg">{a.categoryName}</span>
        <span className={cx("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-caption-medium", cls)}>
          <span aria-hidden className="size-1.5 rounded-full bg-current" />
          {label}
        </span>
      </span>
      <span className="flex items-center gap-3">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle">
          <span className={cx("block h-full rounded-full", a.submittedAt ? "bg-success-fg" : "bg-primary")} style={{ width: `${Math.max(pct, 1)}%` }} />
        </span>
        <span className="shrink-0 vx-caption text-muted tabular">
          {a.scored} of {a.entries} scored
        </span>
      </span>
    </Link>
  );
}

export function JudgeSubmitView({ judge, category, data }: { judge: string; category: string; data: NonNullable<Awaited<ReturnType<typeof getJudgeCategory>>> }) {
  const { assignment: a, criteria, entries, locked } = data;
  const { tz } = countryZone(a.country);
  const missing = entries.filter((e) => !e.skipped && !isComplete(criteria, e.scores));
  const scored = entries.filter((e) => !e.skipped && isComplete(criteria, e.scores)).length;

  return (
    <div className="flex min-h-dvh flex-col bg-bg md:bg-subtle">
      <JudgeHeader name={a.judgeName} context={`${a.eventName} · ${data.roundLabel}`} />
      <main className="mx-auto flex w-full max-w-[720px] flex-col px-0 md:px-6 md:py-8">
        <div className="flex flex-col gap-6 bg-bg px-6 pt-8 pb-36 md:rounded-lg md:border md:border-border md:p-8">
          <div className="flex flex-col gap-2">
            <h1 className="vx-heading-xl text-fg">{locked ? "Scores submitted" : "Check and submit"}</h1>
            <p className="vx-body-md text-muted">
              {a.categoryName} · {locked ? (a.submittedAt ? `submitted ${dateTime(a.submittedAt, tz)}. Scores are locked.` : "scores were released and are locked.") : "you cannot change scores after you submit."}
            </p>
          </div>
          <ul className="flex flex-col">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 border-b border-border py-2.5">
                {e.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- contestant photos from Storage
                  <img src={e.photoUrl} alt="" className="size-11 shrink-0 rounded-full bg-subtle object-cover" />
                ) : (
                  <span aria-hidden className="size-11 shrink-0 rounded-full bg-subtle" />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate vx-body-md-strong text-fg">{e.name}</span>
                  <span className="vx-caption text-muted">{e.code}</span>
                </span>
                {e.skipped ? (
                  <span className="vx-body-md text-muted">Did not perform</span>
                ) : isComplete(criteria, e.scores) ? (
                  <span className="vx-body-lg-strong text-fg tabular">{scoreText(weightedScore(criteria, e.scores))}</span>
                ) : (
                  <span className="vx-body-md text-muted">Not scored</span>
                )}
              </li>
            ))}
          </ul>
          {locked ? null : <SubmitBar judgeId={judge} categoryId={category} categoryName={a.categoryName} scored={scored} missing={missing.map((m) => ({ id: m.id, label: `${m.name} (${m.code})` }))} />}
        </div>
      </main>
    </div>
  );
}

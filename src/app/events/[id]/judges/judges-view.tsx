"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { DateField } from "@/app/events/wizard/wizard-fields";
import { SearchField } from "@/components/ui/search-field";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import type { Criterion } from "@/lib/judging";
import { isoToZoned, zonedToIso } from "@/lib/zoned-time";
import { addJudgesRound, inviteJudge, releaseScores, removeJudge, resendInvite, saveCriteria, updateJudge } from "./actions";

export type JudgeRow = { id: string; name: string; email: string; categoryIds: string[]; categories: string; entries: number; scored: number; status: "submitted" | "scoring" | "invited" };
export type ResultCategory = { id: string; name: string; rows: { contestantId: string; name: string; code: string; votes: number; publicPct: number; judges: number | null; final: number }[] };
type RoundInfo = { id: string; subtitle: string; share: number; closesAt: string | null; releasedLabel: string | null };
type Props = {
  event: { id: string; status: string; tz: string };
  round: RoundInfo | null;
  publicShare: number;
  criteria: Criterion[];
  judges: JudgeRow[];
  categories: { id: string; name: string }[];
  canManage: boolean;
  canRelease: boolean;
  results: ResultCategory[];
};

const num = (n: number) => n.toLocaleString("en-GB");

export function JudgesView({ event, round, publicShare, criteria, judges, categories, canManage, canRelease, results }: Props) {
  const router = useRouter();
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [editCriteria, setEditCriteria] = useState(false);
  const [judge, setJudge] = useState<JudgeRow | "new" | null>(null);
  const [release, setRelease] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const done = (text: string, type: "success" | "error" = "success") => {
    setEditCriteria(false);
    setJudge(null);
    setRelease(false);
    setToast({ type, text });
    router.refresh();
  };

  const released = Boolean(round?.releasedLabel);
  const totalScored = judges.reduce((s, j) => s + j.scored, 0);
  const totalEntries = judges.reduce((s, j) => s + j.entries, 0);
  const [jq, setJq] = useState("");
  const [jf, setJf] = useState<"all" | JudgeRow["status"]>("all");
  const shownJudges = judges.filter((j) => (jf === "all" || j.status === jf) && (!jq.trim() || `${j.name} ${j.email} ${j.categories}`.toLowerCase().includes(jq.trim().toLowerCase())));
  const allSubmitted = judges.length > 0 && judges.every((j) => j.status === "submitted");
  const criteriaOk = criteria.reduce((s, c) => s + c.weightPct, 0) === 100;

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-28 md:gap-6 md:px-8 md:pt-8 lg:pb-12">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="vx-heading-xl text-fg">Judges</h1>
          <p className="vx-body-md text-muted">{round ? round.subtitle : "Judges score each entry; their scores count for a share of the result"}</p>
        </div>
        {round && canManage && !released ? (
          <Button size="md" onClick={() => setJudge("new")} disabled={!categories.length}>
            Invite judge
          </Button>
        ) : null}
      </div>

      {toast ? <Toast type={toast.type} message={toast.text} /> : null}

      {!round ? (
        <AddRound eventId={event.id} closed={event.status === "closed"} canManage={canManage} publicShare={publicShare} onDone={() => done("Judges added. Set the criteria next.")} />
      ) : (
        <>
          <div className="grid gap-4 md:gap-6 lg:grid-cols-[340px_1fr]">
            <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5 md:p-6">
              <div className="flex items-center">
                <h2 className="flex-1 vx-body-lg-strong text-fg">Scoring criteria</h2>
                {canManage && !released ? (
                  <button type="button" onClick={() => setEditCriteria(true)} className="vx-press rounded-sm px-1 py-1 vx-body-md-strong text-fg underline-offset-4 hover:underline">
                    Edit
                  </button>
                ) : null}
              </div>
              {criteria.length ? (
                <ul className="flex flex-col gap-4">
                  {criteria.map((c) => (
                    <li key={c.id} className="flex flex-col gap-2">
                      <span className="flex items-baseline">
                        <span className="flex-1 vx-body-md-strong text-fg">{c.name}</span>
                        <span className="vx-body-md-medium text-fg tabular">{c.weightPct}%</span>
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-subtle">
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${c.weightPct}%` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex flex-col items-start gap-3">
                  <p className="vx-body-md text-muted">No criteria yet. Add what judges score, like Vocal ability or Stage presence.</p>
                  {canManage ? (
                    <Button size="md" variant="secondary" onClick={() => setEditCriteria(true)}>
                      Set criteria
                    </Button>
                  ) : null}
                </div>
              )}
              <p className="vx-caption text-muted">Each judge scores 0 – 10 per criterion. Weights add up to 100%.</p>
              {criteria.length && !criteriaOk ? <p className="vx-caption-medium text-danger-fg">Weights add up to {criteria.reduce((s, c) => s + c.weightPct, 0)}%. Edit them to make 100%.</p> : null}
            </section>

            <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5 md:p-6">
              <h2 className="vx-body-lg-strong text-fg">Scoring progress</h2>
              <p className="flex items-baseline gap-3">
                <span className="vx-display text-fg tabular max-md:text-[32px] max-md:leading-[1.1]">
                  {num(totalScored)} of {num(totalEntries)}
                </span>
                <span className="vx-body-lg text-muted">scores in</span>
              </p>
              <span className="h-1.5 overflow-hidden rounded-full bg-subtle">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${totalEntries ? (totalScored / totalEntries) * 100 : 0}%` }} />
              </span>
              {released ? (
                <div className="flex items-start gap-3 rounded-md bg-success-bg p-4">
                  <Icon name="check" size={20} className="mt-px shrink-0 text-success-fg" />
                  <div className="flex flex-col gap-1">
                    <p className="vx-body-md-strong text-fg">Scores released {round.releasedLabel}</p>
                    <p className="vx-caption text-fg">Judges cannot change scores now. The final result is below.</p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3 rounded-md bg-info-bg p-4 md:flex-row md:items-center">
                  <Icon name="alert" size={20} className="shrink-0 text-info-fg max-md:hidden" />
                  <div className="flex flex-1 flex-col gap-1">
                    <p className="vx-body-md-strong text-fg">Scores stay hidden until you release them</p>
                    <p className="vx-caption text-fg">Release unlocks when every judge has submitted. Judges cannot change scores after that.</p>
                  </div>
                  {canRelease && judges.length ? (
                    <Button size="md" variant={allSubmitted ? "primary" : "secondary"} onClick={() => setRelease(true)} disabled={!criteriaOk} className="shrink-0">
                      {allSubmitted ? "Release scores" : "Release…"}
                    </Button>
                  ) : null}
                </div>
              )}
            </section>
          </div>

          <section className="flex flex-col rounded-lg border border-border bg-bg p-2 md:p-2">
            {judges.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
                <span aria-hidden className="grid size-14 place-items-center rounded-full bg-subtle text-fg">
                  <Icon name="users" size={26} />
                </span>
                <p className="mt-1 vx-heading-md text-fg">No judges yet</p>
                <p className="max-w-[380px] vx-body-md text-muted">
                  {categories.length ? "Invite judges by email and pick the categories each one scores. They sign in with a code, no account needed." : "Add categories first, then invite judges to score them."}
                </p>
                {canManage && categories.length ? (
                  <Button size="md" className="mt-4" onClick={() => setJudge("new")}>
                    Invite judge
                  </Button>
                ) : null}
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-2 p-2 md:flex-row md:items-center">
                  <SearchField value={jq} onValueChange={setJq} label="Search judges" className="md:h-11 md:w-[280px]" />
                  <div role="radiogroup" aria-label="Filter judges" className="flex gap-2 overflow-x-auto [scrollbar-width:none] md:ml-auto">
                    {(["all", "invited", "scoring", "submitted"] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={jf === k}
                        onClick={() => setJf(k)}
                        className={cx("vx-press shrink-0 rounded-sm px-3.5 py-2 vx-body-md-medium", jf === k ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-subtle")}
                      >
                        {{ all: "All", invited: "Invited", scoring: "Scoring", submitted: "Submitted" }[k]} {k === "all" ? judges.length : judges.filter((j) => j.status === k).length}
                      </button>
                    ))}
                  </div>
                </div>
                {shownJudges.length === 0 ? <p className="px-3 py-10 text-center vx-body-md text-muted">No judges match.</p> : null}
                <table className="hidden w-full border-collapse text-left md:table">
                  <thead>
                    <tr className="border-b border-border">
                      {["Judge", "Categories", "Scored", "Status"].map((h) => (
                        <th key={h} scope="col" className="px-3 py-3 vx-caption-medium font-medium text-muted">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shownJudges.map((j) => (
                      <tr
                        key={j.id}
                        onClick={canManage && !released ? () => setJudge(j) : undefined}
                        className={cx("border-b border-border last:border-0", canManage && !released && "cursor-pointer hover:bg-subtle/60")}
                      >
                        <td className="px-3 py-3.5">
                          <p className="vx-body-md-strong text-fg">{j.name}</p>
                          <p className="vx-caption text-muted">{j.email}</p>
                        </td>
                        <td className="px-3 py-3.5 vx-body-md text-fg">{j.categories || "—"}</td>
                        <td className="px-3 py-3.5">
                          <Scored j={j} />
                        </td>
                        <td className="px-3 py-3.5">
                          <State status={j.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="flex flex-col md:hidden">
                  {shownJudges.map((j) => (
                    <li key={j.id} className="border-b border-border last:border-0">
                      <button type="button" disabled={!canManage || released} onClick={() => setJudge(j)} className="flex w-full flex-col gap-2 px-3 py-3.5 text-left">
                        <span className="flex items-center gap-3">
                          <span className="min-w-0 flex-1 truncate vx-body-md-strong text-fg">{j.name}</span>
                          <State status={j.status} />
                        </span>
                        <span className="truncate vx-caption text-muted">{j.categories}</span>
                        <Scored j={j} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {results.length ? (
            <section className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="vx-heading-md text-fg">Final result</h2>
                <p className="vx-body-md text-muted">
                  Public vote {publicShare}% + judges {round.share}%. Public points are each entry&apos;s share of the category&apos;s votes; judges&apos; points are their average score × 10.
                </p>
              </div>
              {results.map((c) => (
                <div key={c.id} className="flex flex-col rounded-lg border border-border bg-bg p-2">
                  <p className="px-3 pt-3 pb-2 vx-body-lg-strong text-fg">{c.name}</p>
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-border">
                        {["", "Votes", "Judges", "Final"].map((h, i) => (
                          <th key={h || i} scope="col" className={cx("px-3 py-2 vx-caption-medium font-medium text-muted", i > 0 && "text-right")}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {c.rows.map((r, i) => (
                        <tr key={r.contestantId} className="border-b border-border last:border-0">
                          <td className="px-3 py-2.5">
                            <span className="flex items-center gap-3">
                              <span className="w-5 vx-body-md-strong text-muted tabular">{i + 1}</span>
                              <span className="flex min-w-0 flex-col">
                                <span className="truncate vx-body-md-strong text-fg">{r.name}</span>
                                <span className="vx-caption text-muted">{r.code}</span>
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right vx-body-md text-fg tabular">
                            {num(r.votes)} <span className="text-muted max-md:hidden">({r.publicPct.toFixed(1)}%)</span>
                          </td>
                          <td className="px-3 py-2.5 text-right vx-body-md text-fg tabular">{r.judges === null ? "—" : r.judges.toFixed(2)}</td>
                          <td className="px-3 py-2.5 text-right vx-body-md-strong text-fg tabular">{r.final.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </section>
          ) : null}
        </>
      )}

      {editCriteria && round ? <CriteriaEditor eventId={event.id} tz={event.tz} round={round} criteria={criteria} onClose={() => setEditCriteria(false)} onDone={() => done("Judging saved")} /> : null}
      {judge && round ? (
        <JudgeEditor
          eventId={event.id}
          roundId={round.id}
          judge={judge === "new" ? null : judge}
          categories={categories}
          onClose={() => setJudge(null)}
          onDone={(t, type) => done(t, type)}
        />
      ) : null}
      {release && round ? <ReleaseDialog eventId={event.id} roundId={round.id} waiting={judges.filter((j) => j.status !== "submitted")} onClose={() => setRelease(false)} onDone={() => done("Scores released")} /> : null}
    </div>
  );
}

function Scored({ j }: { j: JudgeRow }) {
  const pct = j.entries ? (j.scored / j.entries) * 100 : 0;
  return (
    <span className="flex items-center gap-3">
      <span className="h-1.5 w-full max-w-[100px] overflow-hidden rounded-full bg-subtle">
        <span className={cx("block h-full rounded-full", j.status === "submitted" ? "bg-success-fg" : "bg-primary")} style={{ width: `${Math.max(pct, 1)}%` }} />
      </span>
      <span className="shrink-0 vx-body-md text-fg tabular">
        {j.scored} of {j.entries}
      </span>
    </span>
  );
}

function State({ status }: { status: JudgeRow["status"] }) {
  const [cls, label] = status === "submitted" ? ["bg-success-bg text-success-fg", "Submitted"] : status === "scoring" ? ["bg-warning-bg text-warning-fg", "Scoring"] : ["bg-info-bg text-info-fg", "Invited"];
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-caption-medium whitespace-nowrap", cls)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function AddRound({ eventId, closed, canManage, publicShare, onDone }: { eventId: string; closed: boolean; canManage: boolean; publicShare: number; onDone: () => void }) {
  const [share, setShare] = useState("30");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="flex flex-col items-center gap-2 rounded-lg border border-border bg-bg px-6 py-14 text-center">
      <span aria-hidden className="grid size-14 place-items-center rounded-full bg-subtle text-fg">
        <Icon name="chart" size={26} />
      </span>
      <p className="mt-1 vx-heading-md text-fg">No judges on this event</p>
      <p className="max-w-[440px] vx-body-md text-muted">
        Add judges to score each entry on criteria you set. Their scores count for a share of the final result; the public vote{publicShare ? ` (now ${publicShare}%)` : ""} makes up the rest.
      </p>
      {closed ? (
        <p className="mt-2 vx-body-md-strong text-fg">Voting has closed, so judges cannot be added now.</p>
      ) : canManage ? (
        <div className="mt-4 flex w-full max-w-[360px] flex-col gap-3 text-left">
          <TextField label="Judges count for (%)" value={share} onChange={(e) => setShare(e.target.value.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" valueSize="md" helper={`Public vote gets ${Math.max(0, 100 - (Number(share) || 0))}%`} />
          {error ? <Toast type="error" message={error} /> : null}
          <Button
            busy={pending}
            onClick={() =>
              start(async () => {
                const r = await addJudgesRound(eventId, Number(share));
                if (r.error) setError(r.error);
                else onDone();
              })
            }
          >
            Add judges
          </Button>
        </div>
      ) : (
        <p className="mt-2 vx-body-md text-muted">Ask an owner or admin to add judges.</p>
      )}
    </section>
  );
}

type Draft = { key: string; id: string | null; name: string; weight: string };

function CriteriaEditor({ eventId, tz, round, criteria, onClose, onDone }: { eventId: string; tz: string; round: RoundInfo; criteria: Criterion[]; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<Draft[]>(
    criteria.length ? criteria.map((c) => ({ key: c.id, id: c.id, name: c.name, weight: String(c.weightPct) })) : [{ key: "n0", id: null, name: "", weight: "100" }],
  );
  const [share, setShare] = useState(String(round.share));
  const [closes, setCloses] = useState(round.closesAt ? isoToZoned(round.closesAt, tz) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sum = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const set = (key: string, patch: Partial<Draft>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <Modal
      title="Scoring criteria"
      description="What judges score, 0 – 10 each. Criteria cannot change once a judge starts scoring."
      onClose={onClose}
      wide
      actions={
        <Button
          data-primary
          block
          busy={pending}
          onClick={() =>
            start(async () => {
              const r = await saveCriteria(
                eventId,
                round.id,
                rows.map((x) => ({ id: x.id, name: x.name, weightPct: Number(x.weight) })),
                Number(share),
                closes ? zonedToIso(closes, tz) : null,
              );
              if (r.error) setError(r.error);
              else onDone();
            })
          }
        >
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-3">
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-start gap-2">
              <TextField label={`Criterion ${i + 1}`} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} placeholder={["Vocal ability", "Stage presence", "Song quality"][i] ?? "Criterion"} valueSize="md" maxLength={60} className="flex-1" />
              <TextField label="Weight %" value={r.weight} onChange={(e) => set(r.key, { weight: e.target.value.replace(/\D/g, "").slice(0, 3) })} inputMode="numeric" valueSize="md" className="w-[104px]" />
              <button
                type="button"
                aria-label={`Remove ${r.name || `criterion ${i + 1}`}`}
                disabled={rows.length === 1}
                onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
                className="vx-press mt-[30px] grid size-12 shrink-0 place-items-center rounded-sm text-muted hover:bg-subtle hover:text-fg disabled:opacity-30"
              >
                <Icon name="trash" size={20} />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-center">
          {rows.length < 8 ? (
            <button type="button" onClick={() => setRows((list) => [...list, { key: `n${Date.now()}`, id: null, name: "", weight: "" }])} className="vx-press inline-flex items-center gap-1.5 rounded-sm px-1 py-2 vx-body-md-strong text-fg">
              <Icon name="plus" size={18} />
              Add criterion
            </button>
          ) : null}
          <span className="flex-1" />
          <span className={cx("vx-body-md-strong tabular", sum === 100 ? "text-success-fg" : "text-danger-fg")}>Total {sum}%</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <TextField label="Judges count for (%)" value={share} onChange={(e) => setShare(e.target.value.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" valueSize="md" helper={`Public vote gets ${Math.max(0, 100 - (Number(share) || 0))}%`} />
          <DateField label="Scoring closes (optional)" value={closes} onChange={setCloses} tz={tz} short />
        </div>
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

function JudgeEditor({
  eventId,
  roundId,
  judge,
  categories,
  onClose,
  onDone,
}: {
  eventId: string;
  roundId: string;
  judge: JudgeRow | null;
  categories: { id: string; name: string }[];
  onClose: () => void;
  onDone: (text: string, type?: "success" | "error") => void;
}) {
  const [name, setName] = useState(judge?.name ?? "");
  const [email, setEmail] = useState(judge?.email ?? "");
  const [picked, setPicked] = useState<string[]>(judge?.categoryIds ?? (categories.length === 1 ? [categories[0]!.id] : []));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <Modal
      title={judge ? judge.name : "Invite judge"}
      description={judge ? judge.email : "They get an email with a link to the judge portal and sign in with a code."}
      onClose={onClose}
      actions={
        <div className="flex w-full flex-col gap-2">
          <Button
            data-primary
            block
            busy={pending}
            onClick={() =>
              start(async () => {
                if (judge) {
                  const r = await updateJudge(eventId, judge.id, { name, categoryIds: picked });
                  if (r.error) setError(r.error);
                  else onDone("Judge saved");
                } else {
                  const r = await inviteJudge(eventId, roundId, { name, email, categoryIds: picked });
                  if (r.error) setError(r.error);
                  else onDone(r.emailed ? `Invite sent to ${email.trim()}` : `${name.trim()} added. Email is not set up, so send them the link: ${window.location.origin}/judge/sign-in`, r.emailed ? "success" : "error");
                }
              })
            }
          >
            {judge ? "Save" : "Send invite"}
          </Button>
          {judge ? (
            <div className="flex items-center justify-between">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await resendInvite(eventId, judge.id);
                    if (r.error) setError(r.error);
                    else onDone(`Invite sent again to ${judge.email}`);
                  })
                }
                className="vx-press h-11 rounded-sm px-2 vx-body-md-strong text-fg hover:bg-subtle"
              >
                Send invite again
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await removeJudge(eventId, judge.id);
                    if (r.error) setError(r.error);
                    else onDone(`${judge.name} removed`);
                  })
                }
                className="vx-press h-11 rounded-sm px-2 vx-body-md-strong text-danger-fg hover:bg-subtle"
              >
                Remove judge
              </button>
            </div>
          ) : null}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Abena Ofori" valueSize="md" maxLength={80} autoFocus />
        {judge ? null : (
          <TextField label="Email" type="email" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="abena@gmail.com" valueSize="md" />
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 vx-body-md-strong text-fg">Categories they score</legend>
          {categories.map((c) => (
            <label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-1 hover:bg-subtle">
              <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} className="size-5 accent-[var(--vx-color-primary)]" />
              <span className="vx-body-md text-fg">{c.name}</span>
            </label>
          ))}
        </fieldset>
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

function ReleaseDialog({ eventId, roundId, waiting, onClose, onDone }: { eventId: string; roundId: string; waiting: JudgeRow[]; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Modal
      role="alertdialog"
      title="Release judges' scores?"
      description={
        waiting.length
          ? `${waiting.length} ${waiting.length === 1 ? "judge has" : "judges have"} not submitted: ${waiting.map((w) => w.name).join(", ")}. Their unsubmitted scores are left out.`
          : "Every judge has submitted. Scores lock and count towards the final result."
      }
      onClose={onClose}
      actions={
        <Button
          data-primary
          block
          busy={pending}
          disabled={waiting.length > 0 && reason.trim().length < 3}
          onClick={() =>
            start(async () => {
              const r = await releaseScores(eventId, roundId, reason);
              if (r.error) setError(r.error);
              else onDone();
            })
          }
        >
          {waiting.length ? "Release anyway" : "Release scores"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {waiting.length ? <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Judge unwell, could not finish" valueSize="md" maxLength={200} helper="Saved in Activity" /> : null}
        <p className="vx-body-md text-muted">This cannot be undone.</p>
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

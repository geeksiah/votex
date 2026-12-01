"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { StatusBadge } from "@/components/ui/badges";
import { Button, ButtonLink } from "@/components/ui/button";
import { ChoiceCard, Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { formatMoney } from "@/lib/money";

// O4 · Event overview. Live layout approved 22 Nov 2026; draft, scheduled, paused and closed states
// from Figma "O4 · Event states". One primary action per state:
// draft → Publish · scheduled → (quiet) Open voting now · live → Pause voting · paused → Open voting · closed → View results.
// Desktop 1280: header, tiles, chart beside leaders, payments. Tablet: stacked, no payments table.
// Phone: a status card that holds the action, tiles, leaders.

export type Check = { key: string; done: boolean; title: string; detail: string; href?: string; action?: string };

export type OverviewState =
  | { kind: "draft"; checks: Check[]; opensAt: string | null; opensLabel: string | null }
  | { kind: "scheduled"; opensAt: string; opensLabel: string; opensLong: string }
  | { kind: "live"; closesLabel: string | null }
  | { kind: "paused"; since: string; by: string; reason: string }
  | { kind: "closed"; closedLabel: string; closedShort: string };

export type OverviewData = {
  eventName: string;
  state: OverviewState;
  statusLine: string;
  phoneStatusLine: string;
  stats: {
    votes: number;
    votesToday: number;
    revenueMinor: number;
    afterFeesMinor: number;
    voters: number;
    votersToday: number;
  } | null;
  tickets: { sold: number; total: number; revenueMinor: number } | null;
  /** Votes per hour, oldest first; the last label is "Now" while voting runs. */
  hourly: { label: string; votes: number }[];
  axis: string[];
  leaders: { categoryId: string; category: string; rows: { name: string; votes: number }[] } | null;
  categories: { id: string; name: string }[];
  payments: { id: string; time: string; voter: string; contestant: string; votes: number; amountMinor: number; status: "paid" | "pending" | "failed" | "refunded" }[];
  currency: string;
  publicUrl: string | null;
  resultsUrl: string | null;
  transactionsUrl: string;
  canEdit: boolean;
  isPaidVoting: boolean;
  /** Open fraud flags: a "needs a look" line linking to Activity (owners and admins). */
  flags?: { open: number; top: string; href: string } | null;
  /** Free polls: people (email checked) instead of money. */
  isFreePoll?: boolean;
  /** Elections: turnout from the voter register instead of votes and money. Choices stay secret. */
  election?: { registered: number; voted: number; blocked: number; registerUrl: string } | null;
  /** Tickets-only events: sales and check-in instead of votes. */
  ticketsOnly?: { sold: number; total: number; revenueMinor: number; checkedIn: number; url: string } | null;
  /** Nominations-only events: what came in and what is left to review. */
  nominationsOnly?: { total: number; toReview: number; shortlisted: number; url: string } | null;
  /** Drafts: where to go next, with counts, and a preview of the event page only the team can see. */
  setup?: { href: string; title: string; detail: string; icon: "list" | "users" | "settings" | "share" | "eye" | "chart" | "ticket" | "check" }[] | null;
};

export type OverviewActions = {
  publish: (when: "set_time" | "now") => Promise<{ error?: string }>;
  pause: (reason: string) => Promise<{ error?: string }>;
  open: () => Promise<{ error?: string }>;
  chooseCategory?: (id: string) => void;
};

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);

export function OverviewView({ data, actions }: { data: OverviewData; actions?: OverviewActions }) {
  const { state } = data;
  const money = (m: number, whole = false) => {
    const s = formatMoney({ minor: m, currency: data.currency });
    return whole ? s.replace(/\.00$/, "") : s;
  };
  const [dialog, setDialog] = useState<null | "publish" | "blocked" | "pause" | "open-now">(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [busy, start] = useTransition();
  const [picker, setPicker] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const run = (fn: () => Promise<{ error?: string }>, done: string) =>
    start(async () => {
      const r = await fn();
      if (r.error) setToast({ type: "error", message: r.error });
      else {
        setDialog(null);
        setToast({ type: "success", message: done });
      }
    });

  const left = state.kind === "draft" ? state.checks.filter((c) => !c.done).length : 0;
  const ready = state.kind === "draft" && left === 0;
  const closed = state.kind === "closed";

  // The header action (tablet and desktop) and the phone card action are the same action.
  const primary = (() => {
    if (!data.canEdit && state.kind !== "closed") return null;
    switch (state.kind) {
      case "draft":
        return { label: "Publish", onClick: () => setDialog(ready ? "publish" : "blocked"), phone: "primary" as const };
      case "live":
        return { label: "Pause voting", onClick: () => setDialog("pause"), phone: "secondary" as const };
      case "paused":
        return { label: "Open voting", onClick: () => actions && run(actions.open, "Voting is open"), phone: "primary" as const };
      case "closed":
        return data.resultsUrl ? { label: "View results", href: data.resultsUrl, phone: "primary" as const } : null;
      default:
        return null;
    }
  })();

  const leadersTitle = closed ? "Final result" : data.leaders?.category ?? "Leaders";

  return (
    <div className="vx-anim-rise flex flex-1 flex-col gap-4 px-5 pt-5 pb-8 max-md:bg-subtle md:gap-5 md:px-6 md:pt-7 lg:gap-6 lg:px-7 lg:pt-8 xl:px-10">
      {/* Header (tablet and desktop) */}
      <div className="hidden items-center gap-4 md:flex">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="vx-heading-xl text-fg">Overview</h1>
          <p className="truncate vx-body-md text-muted">{data.statusLine}</p>
        </div>
        {data.publicUrl ? (
          <a href={data.publicUrl} target="_blank" rel="noreferrer" className="hidden vx-body-md-medium text-fg underline-offset-4 hover:underline lg:inline">
            View public page
          </a>
        ) : null}
        {primary ? (
          "href" in primary && primary.href ? (
            <ButtonLink href={primary.href} size="md">
              {primary.label}
            </ButtonLink>
          ) : (
            <Button size="md" onClick={"onClick" in primary ? primary.onClick : undefined} busy={busy && state.kind === "paused"} data-primary>
              {primary.label}
            </Button>
          )
        ) : null}
      </div>

      {/* Phone status card: the state and its one action */}
      <div className="flex flex-col rounded-md border border-border bg-bg p-4 md:hidden">
        <div className="flex items-center gap-2.5">
          <StatusBadge status={state.kind} />
          <span className="min-w-0 truncate vx-body-md text-muted">{data.phoneStatusLine}</span>
        </div>
        {state.kind === "draft" ? <Checklist checks={state.checks} className="mt-3" phone /> : null}
        {state.kind === "scheduled" ? (
          <>
            <Countdown to={state.opensAt} className="mt-3 vx-heading-lg" />
            {data.canEdit ? (
              <button type="button" onClick={() => setDialog("open-now")} className="vx-press mt-3 h-11 rounded-sm vx-body-md-strong text-fg hover:bg-subtle">
                Open voting now
              </button>
            ) : null}
          </>
        ) : null}
        {state.kind === "paused" ? <p className="mt-3 vx-body-md text-muted">Reason: {state.reason}</p> : null}
        {primary ? (
          "href" in primary && primary.href ? (
            <ButtonLink href={primary.href} size="md" block className="mt-3 h-12">
              {primary.label}
            </ButtonLink>
          ) : (
            <Button
              size="md"
              variant={primary.phone}
              block
              className="mt-3 h-12"
              onClick={"onClick" in primary ? primary.onClick : undefined}
             
              busy={busy && state.kind === "paused"}
            >
              {primary.label}
            </Button>
          )
        ) : null}
        {state.kind === "draft" && left > 0 ? (
          <p className="mt-3 vx-caption text-muted">
            Finish {left} {left === 1 ? "thing" : "things"} to publish.
          </p>
        ) : null}
      </div>

      {data.flags && data.flags.open > 0 ? (
        <Link href={data.flags.href} className="vx-press flex items-center gap-3 rounded-md border border-danger-fg/30 bg-danger-bg p-4 transition-colors hover:border-danger-fg/60">
          <Icon name="alert" size={20} className="shrink-0 text-danger-fg" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="vx-body-md-strong text-fg">
              {data.flags.open} {data.flags.open === 1 ? "thing needs" : "things need"} a look
            </span>
            <span className="truncate vx-caption text-fg">{data.flags.top}</span>
          </span>
          <span className="shrink-0 vx-body-md-strong text-fg max-md:hidden">Review</span>
          <Icon name="chevron-right" size={18} className="shrink-0 text-muted" />
        </Link>
      ) : null}

      {/* Draft checklist (tablet and desktop) */}
      {state.kind === "draft" ? (
        <div className="hidden flex-col rounded-md border border-border bg-bg px-6 pt-5 pb-2 md:flex">
          <div className="flex items-center pb-2">
            <p className="flex-1 vx-body-lg-strong text-fg">Before you publish</p>
            <p className="vx-body-md-medium text-muted">{left === 0 ? "Ready to publish" : `${left} ${left === 1 ? "thing" : "things"} left`}</p>
          </div>
          <Checklist checks={state.checks} />
        </div>
      ) : null}

      {/* Scheduled countdown (tablet and desktop) */}
      {state.kind === "scheduled" ? (
        <div className="hidden items-center gap-6 rounded-md border border-border bg-bg p-6 md:flex">
          <div className="flex flex-1 flex-col gap-1.5">
            <p className="vx-body-md text-muted">Voting opens in</p>
            <Countdown to={state.opensAt} className="vx-heading-xl" />
            <p className="vx-body-md text-muted">{state.opensLong}</p>
          </div>
          {data.canEdit ? (
            <button type="button" onClick={() => setDialog("open-now")} className="vx-body-md-medium text-fg underline-offset-4 hover:underline">
              Open voting now
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Paused note (tablet and desktop) */}
      {state.kind === "paused" ? (
        <div className="hidden items-start gap-3 rounded-md bg-warning-bg p-3.5 md:flex" role="status">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
          <div className="flex flex-col gap-0.5 text-fg">
            <p className="vx-body-md-strong">
              Paused by {state.by} at {state.since}
            </p>
            <p className="vx-caption">
              Reason: {state.reason}
              <span className="max-lg:hidden"> Voters see &quot;Voting is paused. Back soon.&quot;</span>
            </p>
          </div>
        </div>
      ) : null}

      {/* Elections: turnout only (no money; results are hidden until close) */}
      {data.election ? (
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          <Tile label="On the register" phoneLabel="Register" value={num(data.election.registered)} note={`${num(data.election.blocked)} blocked`} />
          <Tile label="Voted" value={num(data.election.voted)} note={`${data.election.registered ? Math.round((data.election.voted / data.election.registered) * 100) : 0}% turnout`} />
          <Tile label="Not yet" value={num(Math.max(0, data.election.registered - data.election.voted - data.election.blocked))} note={closed ? "Final" : "Can still vote"} />
          <Link href={data.election.registerUrl} className="vx-press flex flex-col justify-center gap-1 rounded-lg border border-border bg-bg p-5 hover:bg-subtle">
            <span className="vx-body-md-strong text-fg">Voter register</span>
            <span className="vx-caption text-muted">Who voted, never how</span>
          </Link>
        </div>
      ) : null}

      {data.nominationsOnly ? (
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          <Tile label="Nominations" value={num(data.nominationsOnly.total)} note="Email checked" />
          <Tile label="To review" value={num(data.nominationsOnly.toReview)} note="Waiting for you" />
          <Tile label="Shortlisted" value={num(data.nominationsOnly.shortlisted)} note="Now contestants" />
          <Link href={data.nominationsOnly.url} className="vx-press flex flex-col justify-center gap-1 rounded-lg border border-border bg-bg p-5 hover:bg-subtle">
            <span className="vx-body-md-strong text-fg">Review nominations</span>
            <span className="vx-caption text-muted">Shortlist, reject, merge</span>
          </Link>
        </div>
      ) : null}

      {data.ticketsOnly ? (
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          <Tile label="Tickets sold" phoneLabel="Sold" value={`${num(data.ticketsOnly.sold)} of ${num(data.ticketsOnly.total)}`} phoneValue={num(data.ticketsOnly.sold)} note={`${data.ticketsOnly.total ? Math.round((data.ticketsOnly.sold / data.ticketsOnly.total) * 100) : 0}% sold`} />
          <Tile label="Ticket sales" phoneLabel="Sales" value={money(data.ticketsOnly.revenueMinor)} phoneValue={money(data.ticketsOnly.revenueMinor, true)} note="Before fees" />
          <Tile label="Checked in" value={num(data.ticketsOnly.checkedIn)} note={`of ${num(data.ticketsOnly.sold)}`} />
          <Link href={data.ticketsOnly.url} className="vx-press flex flex-col justify-center gap-1 rounded-lg border border-border bg-bg p-5 hover:bg-subtle">
            <span className="vx-body-md-strong text-fg">Tickets and attendees</span>
            <span className="vx-caption text-muted">Types, sales and the scanner</span>
          </Link>
        </div>
      ) : null}

      {/* Key numbers (once voting has started) */}
      {data.stats && !data.election && !data.ticketsOnly && !data.nominationsOnly ? (
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          <Tile label="Votes" value={num(data.stats.votes)} note={closed ? "Final" : `+${num(data.stats.votesToday)} today`} />
          {data.isFreePoll ? (
            <>
              <Tile label="People" value={num(data.stats.voters)} note="Email checked" />
              <Tile label="Today" value={num(data.stats.votesToday)} note="Free votes" />
            </>
          ) : (
            <>
              <Tile label="Revenue" value={money(data.stats.revenueMinor)} phoneValue={money(data.stats.revenueMinor, true)} note={`${money(data.stats.afterFeesMinor, true)} after fees`} phoneNote="before fees" />
              <Tile label="Voters" value={num(data.stats.voters)} note={closed ? "Final" : `${num(data.stats.votersToday)} new today`} />
            </>
          )}
          {data.tickets ? (
            <Tile
              label="Tickets sold"
              phoneLabel="Tickets"
              value={`${num(data.tickets.sold)} of ${num(data.tickets.total)}`}
              phoneValue={num(data.tickets.sold)}
              note={money(data.tickets.revenueMinor, true)}
              phoneNote={`of ${num(data.tickets.total)}`}
            />
          ) : (
            <Tile label="Average" value={data.stats.voters ? num(Math.round(data.stats.votes / data.stats.voters)) : "0"} note="votes per voter" />
          )}
        </div>
      ) : null}

      {state.kind === "draft" && data.setup ? <DraftLinks links={data.setup} /> : null}

      {data.election || data.ticketsOnly || data.nominationsOnly || state.kind === "draft" ? null : (
      <div className="flex flex-col gap-4 xl:flex-row">
        <Card className="hidden flex-1 md:flex" title={closed ? "Votes on the last day" : "Votes in the last 24 hours"} padded="lg">
          {data.hourly.some((h) => h.votes > 0) ? (
            <VotesChart hourly={data.hourly} axis={data.axis} />
          ) : (
            <Empty title="No votes yet" line="Votes per hour show here once voting opens." />
          )}
        </Card>
        <Card
          className="xl:w-[393px] xl:shrink-0"
          title={leadersTitle}
          padded="lg"
          action={
            data.leaders && !closed && data.categories.length > 1 ? (
              <button type="button" onClick={() => setPicker(true)} className="vx-body-md-medium text-fg underline-offset-4 hover:underline">
                Change
              </button>
            ) : null
          }
        >
          {data.leaders && data.leaders.rows.some((r) => r.votes > 0) ? (
            <Leaders rows={data.leaders.rows} />
          ) : (
            <Empty
              title={state.kind === "scheduled" ? "No leaders yet" : "No votes yet"}
              line={state.kind === "scheduled" ? "The top 4 in each category show here." : "Leaders show here as votes come in."}
              phoneTitle="No votes yet"
              phoneLine="Leaders show here once voting opens."
            />
          )}
        </Card>
      </div>
      )}

      {/* Recent payments (tablet landscape and desktop) */}
      {data.isPaidVoting && state.kind !== "draft" ? (
        <Card
          className="hidden lg:flex"
          title="Recent payments"
          action={
            data.payments.length ? (
              <Link href={data.transactionsUrl} className="vx-body-md-medium text-fg underline-offset-4 hover:underline">
                See all
              </Link>
            ) : null
          }
        >
          {data.payments.length ? <Payments rows={data.payments} money={money} /> : <Empty title="No payments yet" line="Each payment shows here as it comes in." />}
        </Card>
      ) : null}

      {/* Dialogs */}
      {dialog === "publish" && state.kind === "draft" && actions ? (
        <PublishDialog name={data.eventName} opensLabel={state.opensAt && new Date(state.opensAt) > new Date() ? state.opensLabel : null} busy={busy} onClose={() => setDialog(null)} onPublish={(w) => run(() => actions.publish(w), w === "now" ? "Published. Voting is open" : "Published")} />
      ) : null}
      {dialog === "blocked" && state.kind === "draft" ? (
        <Modal
          title={`Finish ${left} ${left === 1 ? "thing" : "things"} to publish`}
          description="Voters can only find and use the event once these are done."
          onClose={() => setDialog(null)}
          actions={
            <Button size="md" variant="secondary" className="max-lg:h-12" onClick={() => setDialog(null)}>
              Close
            </Button>
          }
        >
          <Checklist checks={state.checks.filter((c) => !c.done)} />
        </Modal>
      ) : null}
      {dialog === "pause" && actions ? <PauseDialog busy={busy} onClose={() => setDialog(null)} onPause={(r) => run(() => actions.pause(r), "Voting is paused")} /> : null}
      {dialog === "open-now" && state.kind === "scheduled" && actions ? (
        <Modal
          title="Open voting now?"
          description={`Voting starts straight away instead of ${state.opensLabel}.`}
          onClose={() => setDialog(null)}
          actions={
            <>
              <Button size="md" className="max-lg:h-14" busy={busy} onClick={() => run(actions.open, "Voting is open")} data-primary>
                Open voting
              </Button>
              <Button size="md" variant="quiet" className="max-lg:h-12" onClick={() => setDialog(null)}>
                Cancel
              </Button>
            </>
          }
        />
      ) : null}
      {picker ? (
        <Modal title="Show leaders for" onClose={() => setPicker(false)}>
          <div className="-mx-2 flex max-h-[50dvh] flex-col overflow-y-auto">
            {data.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setPicker(false);
                  actions?.chooseCategory?.(c.id);
                }}
                className={cx("vx-press flex h-12 items-center justify-between rounded-sm px-3 text-left vx-body-lg-medium hover:bg-subtle", c.id === data.leaders?.categoryId ? "text-fg" : "text-muted")}
              >
                <span className="truncate">{c.name}</span>
                {c.id === data.leaders?.categoryId ? <Icon name="check" size={20} /> : null}
              </button>
            ))}
          </div>
        </Modal>
      ) : null}

      {toast ? (
        <div className="pointer-events-none fixed inset-x-4 bottom-24 z-[60] flex justify-center md:bottom-8">
          <Toast type={toast.type} message={toast.message} className="vx-anim-rise pointer-events-auto shadow-sheet" />
        </div>
      ) : null}
    </div>
  );
}

function DraftLinks({ links }: { links: NonNullable<OverviewData["setup"]> }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="vx-body-lg-strong text-fg">Set up</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            target={l.icon === "eye" ? "_blank" : undefined}
            className="vx-press group flex items-center gap-3.5 rounded-md border border-border bg-bg p-4 transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-sm"
          >
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-fg transition-colors group-hover:bg-primary group-hover:text-on-primary">
              <Icon name={l.icon} size={20} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="vx-body-md-strong text-fg">{l.title}</span>
              <span className="truncate vx-caption text-muted">{l.detail}</span>
            </span>
            <Icon name={l.icon === "eye" ? "external" : "chevron-right"} size={18} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>
    </section>
  );
}

function Card({ title, action, children, className, padded = "md" }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string; padded?: "md" | "lg" }) {
  return (
    <section className={cx("flex flex-col rounded-md border border-border bg-bg", padded === "lg" ? "p-4 md:p-6" : "p-5", className)}>
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 flex-1 truncate vx-body-lg-strong text-fg">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ title, line, phoneTitle, phoneLine }: { title: string; line: string; phoneTitle?: string; phoneLine?: string }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-10 text-center">
      <p className="vx-body-md-strong text-fg">
        {phoneTitle ? (
          <>
            <span className="md:hidden">{phoneTitle}</span>
            <span className="max-md:hidden">{title}</span>
          </>
        ) : (
          title
        )}
      </p>
      <p className="vx-body-md text-muted">
        {phoneLine ? (
          <>
            <span className="md:hidden">{phoneLine}</span>
            <span className="max-md:hidden">{line}</span>
          </>
        ) : (
          line
        )}
      </p>
    </div>
  );
}

function Checklist({ checks, className, phone }: { checks: Check[]; className?: string; phone?: boolean }) {
  return (
    <ul className={cx("flex flex-col", className)}>
      {checks.map((c) => (
        <li key={c.key} className={cx("flex items-center gap-3.5 border-t border-border", phone ? "py-4" : "py-3.5")}>
          {c.done ? (
            <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-success-bg text-success-fg">
              <Icon name="check" size={14} />
            </span>
          ) : (
            <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-subtle">
              <span className="size-2 rounded-full bg-faint" />
            </span>
          )}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="vx-body-md-strong text-fg">
              {c.title}
              <span className="sr-only">{c.done ? " (done)" : " (to do)"}</span>
            </span>
            <span className="vx-caption text-muted">{c.detail}</span>
          </span>
          {!c.done && c.href ? (
            <Link href={c.href} className="vx-press inline-flex h-10 shrink-0 items-center gap-1 rounded-md border border-border-strong bg-bg px-3.5 vx-body-md-strong text-fg transition-colors hover:bg-subtle">
              <span className="lg:hidden">{c.action?.split(" ")[0] ?? "Add"}</span>
              <span className="max-lg:hidden">{c.action ?? "Add"}</span>
              <Icon name="chevron-right" size={16} className="-mr-1 text-muted" />
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** "3 days 14 h 20 min", ticking every 30 seconds. */
function Countdown({ to, className }: { to: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const ms = Math.max(0, new Date(to).getTime() - now);
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const text = ms === 0 ? "Opening now" : [d ? `${d} ${d === 1 ? "day" : "days"}` : "", d || h ? `${h} h` : "", `${m} min`].filter(Boolean).join(" ");
  return (
    <p className={cx("text-fg tabular", className)} aria-live="off">
      {text}
    </p>
  );
}

function Leaders({ rows }: { rows: { name: string; votes: number }[] }) {
  const total = rows.reduce((s, r) => s + r.votes, 0) || 1;
  return (
    <ol className="mt-3 flex flex-col gap-3.5 md:mt-4">
      {rows.map((r, i) => (
        <li key={r.name + i} className={cx("flex flex-col gap-1.5", i >= 3 && "max-md:hidden", i >= 4 && "md:hidden")}>
          <div className="flex items-center gap-2">
            <span className={cx("flex-1 truncate vx-body-md text-fg", i === 0 ? "font-semibold" : "font-medium")}>
              {i + 1}&nbsp;&nbsp;{r.name}
            </span>
            <span className="vx-body-md-medium text-muted tabular">
              {num(r.votes)} · {Math.round((r.votes / total) * 100)}%
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-[3px] bg-subtle">
            <div className="h-full origin-left rounded-[3px] bg-fg transition-[width] duration-700 ease-out" style={{ width: `${(r.votes / total) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function Payments({ rows, money }: { rows: OverviewData["payments"]; money: (m: number) => string }) {
  return (
    <table className="mt-2 w-full border-collapse text-left">
      <thead>
        <tr className="border-b border-border">
          {["Time", "Voter", "Contestant", "Votes", "Amount", "Status"].map((h) => (
            <th key={h} scope="col" className={cx("py-2.5 pr-4 vx-caption-medium font-medium text-muted", (h === "Votes" || h === "Amount") && "pr-6 text-right")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id} className="border-b border-border last:border-0">
            <td className="w-[88px] py-3 pr-4 vx-body-md text-fg tabular">{p.time}</td>
            <td className="w-[136px] py-3 pr-4 vx-body-md text-fg tabular">{p.voter}</td>
            <td className="py-3 pr-4 vx-body-md text-fg">{p.contestant}</td>
            <td className="w-[80px] py-3 pr-6 text-right vx-body-md text-fg tabular">{num(p.votes)}</td>
            <td className="w-[126px] py-3 pr-6 text-right vx-body-md-medium text-fg tabular">{money(p.amountMinor)}</td>
            <td className="w-[112px] py-3">
              <PayBadge status={p.status} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PayBadge({ status }: { status: "paid" | "pending" | "failed" | "abandoned" | "refunded" }) {
  const s =
    status === "paid"
      ? { box: "bg-success-bg text-success-fg", dot: "bg-success-fg", label: "Paid" }
      : status === "pending"
        ? { box: "bg-warning-bg text-warning-fg", dot: "bg-warning-fg", label: "Pending" }
        : status === "refunded"
          ? { box: "bg-info-bg text-info-fg", dot: "bg-info-fg", label: "Refunded" }
          : { box: "bg-subtle text-muted", dot: "bg-muted", label: status === "failed" ? "Failed" : "Not paid" };
  return (
    <span className={cx("inline-flex h-6 items-center gap-1.5 rounded-sm px-2 vx-caption-medium", s.box)}>
      <span aria-hidden className={cx("size-1.5 rounded-full", s.dot, status === "pending" && "vx-anim-pulse")} />
      {s.label}
    </span>
  );
}

function Tile({ label, phoneLabel, value, note, phoneValue, phoneNote }: { label: string; phoneLabel?: string; value: string; note: string; phoneValue?: string; phoneNote?: string }) {
  const swap = (phone: string | undefined, wide: string) =>
    phone ? (
      <>
        <span className="md:hidden">{phone}</span>
        <span className="max-md:hidden">{wide}</span>
      </>
    ) : (
      wide
    );
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border bg-bg p-5">
      <p className="vx-caption-medium text-muted">{swap(phoneLabel, label)}</p>
      <p className="truncate vx-heading-lg text-fg tabular">{swap(phoneValue, value)}</p>
      <p className="truncate vx-caption text-muted">{swap(phoneNote, note)}</p>
    </div>
  );
}

// One bar per hour, the busiest hour in black, hover or tap for the count.
function VotesChart({ hourly, axis }: { hourly: { label: string; votes: number }[]; axis: string[] }) {
  const max = Math.max(1, ...hourly.map((h) => h.votes));
  const peak = hourly.findIndex((h) => h.votes === max);
  const [active, setActive] = useState<number | null>(null);
  const shown = active ?? peak;
  const tipLeft = ((shown + 0.5) / hourly.length) * 100;
  return (
    <div className="mt-4 flex flex-col gap-2">
      <div className="relative h-[140px]" onMouseLeave={() => setActive(null)}>
        {[0, 1, 2].map((i) => (
          <span key={i} aria-hidden className="absolute inset-x-0 h-px bg-border" style={{ top: `${(i / 2) * 100}%` }} />
        ))}
        <div className="absolute inset-0 flex items-end gap-[4px]" role="img" aria-label={`Votes per hour. Busiest: ${hourly[peak]?.label}, ${hourly[peak]?.votes} votes.`}>
          {hourly.map((h, i) => (
            <button
              key={h.label + i}
              type="button"
              aria-label={`${h.label}: ${h.votes} votes`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
              className={cx("flex-1 rounded-t-[3px] transition-[height,background-color] duration-500 ease-out", i === shown ? "bg-fg" : "bg-border-strong hover:bg-muted")}
              style={{ height: `${Math.max(2, (h.votes / max) * 100)}%` }}
            />
          ))}
        </div>
        {hourly[shown] ? (
          <div
            className="pointer-events-none absolute -top-2 flex -translate-y-full flex-col gap-0.5 rounded-sm bg-primary px-2.5 py-2 text-on-primary transition-[left] duration-150"
            style={{ left: `${tipLeft}%`, transform: `translate(${tipLeft > 75 ? "-100%" : tipLeft < 25 ? "0" : "-50%"}, -100%)` }}
          >
            <span className="vx-caption whitespace-nowrap">{hourly[shown].label}</span>
            <span className="vx-body-md-strong whitespace-nowrap">{num(hourly[shown].votes)} votes</span>
          </div>
        ) : null}
      </div>
      <div className="flex justify-between vx-caption text-muted">
        {axis.map((a) => (
          <span key={a}>{a}</span>
        ))}
      </div>
    </div>
  );
}

function PublishDialog({ name, opensLabel, busy, onClose, onPublish }: { name: string; opensLabel: string | null; busy: boolean; onClose: () => void; onPublish: (w: "set_time" | "now") => void }) {
  const [when, setWhen] = useState<"set_time" | "now">(opensLabel ? "set_time" : "now");
  return (
    <Modal
      title={
        <>
          <span className="lg:hidden">Publish this event?</span>
          <span className="max-lg:hidden">Publish {name}?</span>
        </>
      }
      description={opensLabel ? "People can find the event page as soon as you publish. When should voting open?" : "People can find the event page and vote as soon as you publish."}
      onClose={onClose}
      actions={
        <>
          <Button size="md" className="max-lg:h-14" busy={busy} onClick={() => onPublish(when)} data-primary>
            Publish
          </Button>
          <Button size="md" variant="secondary" className="max-lg:h-12 max-lg:border-0" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      {opensLabel ? (
        <div role="radiogroup" aria-label="When voting opens" className="flex flex-col gap-3">
          <ChoiceCard name="when" value="set_time" checked={when === "set_time"} onChange={() => setWhen("set_time")} label="At the set time" detail={opensLabel} />
          <ChoiceCard name="when" value="now" checked={when === "now"} onChange={() => setWhen("now")} label="Now" detail="Voting starts straight away" />
        </div>
      ) : null}
    </Modal>
  );
}

function PauseDialog({ busy, onClose, onPause }: { busy: boolean; onClose: () => void; onPause: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const short = reason.trim().length < 3;
  return (
    <Modal
      title="Pause voting?"
      description={'Voters see "Voting is paused. Back soon." Votes already paid for still count.'}
      onClose={onClose}
      actions={
        <>
          <Button
            size="md"
            className="max-lg:h-14"
            busy={busy}
            onClick={() => {
              setTried(true);
              if (!short) onPause(reason.trim());
            }}
          >
            Pause voting
          </Button>
          <Button size="md" variant="secondary" className="max-lg:h-12 max-lg:border-0" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-2">
        <span className="vx-body-md-medium text-fg">Reason</span>
        <input
          autoFocus
          value={reason}
          maxLength={300}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              setTried(true);
              if (!short) onPause(reason.trim());
            }
          }}
          aria-invalid={tried && short}
          placeholder="Checking late MTN MoMo payments"
          className={cx(
            "h-14 rounded-md border bg-bg px-4 text-[17px] text-fg outline-none placeholder:text-faint focus:border-2 focus:border-focus",
            tried && short ? "border-2 border-danger-fg" : "border-border-strong",
          )}
        />
      </label>
      {tried && short ? <p className="vx-caption text-danger-fg">Enter a reason.</p> : <p className="vx-caption text-muted">Saved in Activity with your name and the time.</p>}
    </Modal>
  );
}

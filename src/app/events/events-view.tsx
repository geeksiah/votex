import Link from "next/link";
import { DashboardShell } from "@/components/dashboard/shell";
import { EventLogo, StatusBadge } from "@/components/ui/badges";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LinkPending } from "@/components/motion/link-pending";
import { cx } from "@/lib/cx";
import { UrlSearch } from "@/components/ui/url-search";
import { EventMenu } from "./event-menu";
import { eventDateLine, type EventStatusValue } from "@/lib/event-display";

// O2 · Events home (approved 22 Nov 2026). Desktop 1280: 3-column cards. Tablet 1024/768: 2 columns.
// Phones: list rows with the primary action pinned at the bottom. Empty: "Create your first event".

export type EventListItem = {
  id: string;
  name: string;
  type: "paid_voting" | "election" | "free_poll" | "nominations" | "tickets";
  status: EventStatusValue;
  opens_at: string | null;
  closes_at: string | null;
  accent: string | null;
  coverUrl: string | null;
  logoUrl: string | null;
  /** Wizard step to reopen; null once the wizard is finished. */
  setupStep: number | null;
  /** Votes counted so far (published events). */
  votes?: number;
  slug?: string;
};

export type EventFilter = "all" | EventStatusValue;

const FILTERS: { key: EventFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "scheduled", label: "Scheduled" },
  { key: "draft", label: "Draft" },
  { key: "closed", label: "Closed" },
];

export function parseFilter(v: string | undefined): EventFilter {
  return FILTERS.some((f) => f.key === v) ? (v as EventFilter) : "all";
}

type Props = {
  organisation: string;
  person: { email: string; role: string };
  canCreate: boolean;
  events: EventListItem[];
  filter: EventFilter;
  query?: string;
  /** Owners and admins: duplicate and delete. */
  canManage?: boolean;
};

export function EventsView({ organisation, person, canCreate, events, filter, query = "", canManage = canCreate }: Props) {
  const count = (s: EventFilter) => (s === "all" ? events.length : events.filter((e) => e.status === s).length);
  const needle = query.trim().toLowerCase();
  const shown = (filter === "all" ? events : events.filter((e) => e.status === filter)).filter((e) => !needle || e.name.toLowerCase().includes(needle) || (e.slug ?? "").toLowerCase().includes(needle));
  const live = count("live");
  const summary = `${events.length} ${events.length === 1 ? "event" : "events"}${live ? ` · ${live} live now` : ""}`;

  return (
    <DashboardShell organisation={organisation} person={person} active="events">
      {events.length === 0 ? (
        <Empty canCreate={canCreate} />
      ) : (
        <div className="flex flex-1 flex-col gap-3 px-5 pt-5 pb-[120px] md:gap-5 md:px-8 md:pt-7 md:pb-10 lg:gap-6 lg:px-7 lg:pt-8 xl:px-10">
          <div className="flex items-center">
            <div className="flex flex-1 flex-col gap-1">
              <h1 className="vx-heading-xl text-fg">Events</h1>
              <p className="vx-body-md text-muted">{summary}</p>
            </div>
            {canCreate ? (
              <ButtonLink href="/events/new" size="md" className="max-md:hidden">
                New event
              </ButtonLink>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <UrlSearch label="Search events" className="md:order-2 md:ml-auto md:h-11 md:w-[280px]" />
          <nav aria-label="Filter events" className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
            {FILTERS.map((f) => {
              const on = f.key === filter;
              return (
                <Link
                  key={f.key}
                  href={`/events${f.key === "all" ? (needle ? `?q=${encodeURIComponent(query)}` : "") : `?status=${f.key}${needle ? `&q=${encodeURIComponent(query)}` : ""}`}`}
                  aria-current={on ? "page" : undefined}
                  className={cx(
                    "shrink-0 rounded-sm px-3.5 py-2 vx-body-md-medium",
                    on ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-bg",
                  )}
                >
                  {f.label} {count(f.key)}
                </Link>
              );
            })}
          </nav>
          </div>

          {shown.length === 0 ? (
            <div className="flex flex-col items-center gap-1 py-16 text-center">
              <p className="vx-body-lg-strong text-fg">{needle ? `No event called "${query}"` : "No events here"}</p>
              <p className="vx-body-md text-muted">{needle ? "Check the spelling, or look under another status." : "Try another status."}</p>
            </div>
          ) : null}

          <div className="mt-1 flex flex-col gap-3 md:mt-0 md:grid md:grid-cols-2 md:gap-5 xl:grid-cols-3">
            {shown.map((e) => (
              <EventCard key={e.id} event={e} canManage={canManage} />
            ))}
          </div>
        </div>
      )}

      {canCreate ? (
        <div className="fixed inset-x-0 bottom-0 border-t border-border bg-bg px-5 pt-4 pb-[max(34px,env(safe-area-inset-bottom))] md:hidden">
          <ButtonLink href="/events/new" block>
            New event
          </ButtonLink>
        </div>
      ) : null}
    </DashboardShell>
  );
}

function thirdLine(e: EventListItem): string {
  if (e.status === "draft") return e.setupStep !== null ? "Finish setting up" : "Add categories and contestants";
  if (e.votes) return `${new Intl.NumberFormat("en-GH").format(e.votes)} ${e.votes === 1 ? "vote" : "votes"}`;
  if (e.type === "election") return "No ballots yet";
  return "No votes yet";
}

function EventCard({ event: e, canManage }: { event: EventListItem; canManage: boolean }) {
  const body = (
    <>
      {/* Phone thumbnail */}
      <div className="md:hidden">
        {e.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- organiser uploads from Storage
          <img src={e.coverUrl} alt="" className="size-16 rounded-[10px] object-cover" />
        ) : (
          <EventLogo name={e.name} size={64} src={e.logoUrl} accent={e.accent} />
        )}
      </div>
      {/* Tablet and desktop cover */}
      <div className="relative hidden aspect-[2/1] overflow-hidden md:block">
        {e.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- organiser uploads from Storage
          <img src={e.coverUrl} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center bg-subtle">
            <EventLogo name={e.name} size={56} src={e.logoUrl} accent={e.accent} />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1 md:gap-2 md:px-[18px] md:pt-4 md:pb-[18px]">
        <StatusBadge status={e.status} />
        <h2 className="vx-body-md-strong text-fg md:vx-body-lg-strong">{e.name}</h2>
        <p className="hidden vx-body-md text-muted md:block">{eventDateLine(e)}</p>
        <p className="vx-caption text-muted md:mt-1 md:vx-body-md-medium md:text-fg">{thirdLine(e)}</p>
      </div>
    </>
  );
  const cls =
    "vx-press flex items-center gap-3.5 overflow-hidden rounded-md border border-border bg-surface p-3.5 transition-[border-color,box-shadow] md:flex-col md:items-stretch md:gap-0 md:p-0 md:hover:shadow-[0_4px_16px_rgb(0_0_0/0.06)]";
  // Unfinished drafts reopen the wizard; every other event opens its overview.
  const href = e.status === "draft" && e.setupStep !== null ? `/events/${e.id}/setup` : `/events/${e.id}/overview`;
  return (
    <div className="relative">
      <Link href={href} className={cx(cls, "hover:border-border-strong max-md:pr-14")}>
        {body}
        <LinkPending className="absolute top-3 left-3 size-4 text-accent max-md:hidden" />
      </Link>
      <EventMenu event={e} slug={e.slug ?? null} canManage={canManage} className="absolute top-1/2 right-2 -translate-y-1/2 md:top-3 md:right-3 md:translate-y-0" />
    </div>
  );
}

function Empty({ canCreate }: { canCreate: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center gap-2 px-8 pt-[120px] text-center">
      <span aria-hidden className="grid size-16 place-items-center rounded-full bg-bg text-fg">
        <Icon name="calendar" size={28} />
      </span>
      <h1 className="mt-3 vx-heading-lg text-fg">Create your first event</h1>
      <p className="max-w-[420px] vx-body-lg text-muted">
        Set up voting, tickets or an election in a few minutes. You can save and finish later.
      </p>
      {canCreate ? (
        <ButtonLink href="/events/new" size="md" className="mt-4 max-md:hidden">
          New event
        </ButtonLink>
      ) : null}
    </div>
  );
}

import Link from "next/link";
import { EventLogo } from "@/components/ui/badges";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";
import type { PublicEvent } from "@/lib/public-event";
import { dateOnly, dayTime } from "@/lib/when";

// B1 header: the event brings the colour (logo), the platform stays neutral. Results only when public.
export function statusLine(e: PublicEvent): string {
  if (e.type === "nominations") return votingLine(e).replace(/^Voting/, "Nominations").replace("Nominations is", "Nominations are").replace("Nominations has", "Nominations have").replace("Nominations closes", "Nominations close").replace("Nominations opens", "Nominations open");
  if (e.type === "tickets") return e.show.startsAt ? dayTime(e.show.startsAt) : "Tickets";
  return votingLine(e);
}

function votingLine(e: PublicEvent): string {
  if (e.status === "paused") return "Voting is paused. Back soon.";
  if (e.status === "closed") return e.closesAt ? `Voting closed ${dateOnly(e.closesAt)}` : "Voting has closed";
  if (e.status === "scheduled" && e.opensAt) return `Voting opens ${dayTime(e.opensAt)}`;
  if (e.closesAt) return `Voting closes ${dayTime(e.closesAt)}`;
  return "Voting is open";
}

export function PublicHeader({ event, back, backMobileOnly, codeButton = true, className }: { event: PublicEvent; back?: string; backMobileOnly?: boolean; codeButton?: boolean; className?: string }) {
  return (
    <header className={cx("sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur", className)}>
      <div className="mx-auto flex h-[72px] max-w-[1280px] items-center gap-3 px-5 md:px-8">
        {back ? (
          <Link href={back} aria-label="Back" className={cx("vx-press -ml-2 grid size-10 shrink-0 place-items-center rounded-sm text-fg hover:bg-subtle", backMobileOnly && "lg:hidden")}>
            <Icon name="chevron-left" size={22} />
          </Link>
        ) : null}
        <Link href={`/${event.slug}`} className="flex min-w-0 flex-1 items-center gap-3">
          <EventLogo name={event.name} size={40} src={event.logoUrl} accent={event.accent} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate vx-body-md-strong text-fg">{event.name}</span>
            <span className={cx("truncate vx-caption", event.status === "paused" ? "text-warning-fg" : "text-muted")}>
              {event.status === "live" ? <span aria-hidden className="mr-1.5 inline-block size-1.5 -translate-y-px rounded-full bg-success-fg align-middle vx-anim-pulse" /> : null}
              {statusLine(event)}
            </span>
          </span>
        </Link>
        {event.showResults ? (
          <Link href={`/${event.slug}/results`} className="vx-press flex h-10 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-body-md-medium text-fg hover:bg-subtle">
            <Icon name="chart" size={20} />
            Results
          </Link>
        ) : null}
        {codeButton && event.status === "live" ? (
          <ButtonLink href={`/${event.slug}/code`} size="md" className="max-lg:hidden">
            Vote by code
          </ButtonLink>
        ) : null}
      </div>
    </header>
  );
}

export function Blocked({ title, line, slug }: { title: string; line: string; slug?: string }) {
  return (
    <div className="vx-anim-rise flex flex-col items-center gap-2 px-8 py-16 text-center">
      <span aria-hidden className="mb-2 grid size-16 place-items-center rounded-full bg-subtle text-fg">
        <Icon name={title.includes("paused") ? "pause" : "calendar"} size={28} />
      </span>
      <h1 className="vx-heading-lg text-fg">{title}</h1>
      <p className="max-w-[360px] vx-body-lg text-muted">{line}</p>
      {slug ? (
        <Link href={`/${slug}`} className="mt-4 vx-body-md-strong text-fg underline-offset-4 hover:underline">
          See all categories
        </Link>
      ) : null}
    </div>
  );
}

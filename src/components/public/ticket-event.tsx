import Link from "next/link";
import { Photo } from "@/components/public/event-browser";
import { PublicHeader } from "@/components/public/public-header";
import { TicketShop, type ShopType } from "@/components/public/tickets";
import { EventLogo } from "@/components/ui/badges";
import { ButtonLink } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { formatMoney } from "@/lib/money";
import type { PublicEvent } from "@/lib/public-event";
import type { PublicTicketType } from "@/lib/tickets";
import { dayTime, timeOnly } from "@/lib/when";

// Figma B8 · Event detail (tickets). Phones: the event, then "Get tickets" pinned. Desktop: the event on
// the left and the tickets card beside it, so buying never leaves the page.

const longDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" }).format(new Date(iso)).replace(",", "");

export function showWhen(e: PublicEvent): string {
  const s = e.show.startsAt;
  if (!s) return "";
  return `${e.show.name ? `${e.show.name} · ` : ""}${dayTime(s)}`;
}

export function shopTypes(types: PublicTicketType[]): ShopType[] {
  return types.map((t) => ({ ...t, opensLabel: t.opensAt ? dayTime(t.opensAt) : null }));
}

export function TicketEventPage({ event, types, hasVoting }: { event: PublicEvent; types: PublicTicketType[]; hasVoting: boolean }) {
  const money = (m: number) => formatMoney({ minor: m, currency: event.currency });
  const onSale = types.filter((t) => t.state === "on_sale");
  const from = onSale.length ? Math.min(...onSale.map((t) => t.priceMinor)) : null;
  const soldOut = types.length > 0 && types.every((t) => t.state === "sold_out");
  const s = event.show;
  const title = s.name ?? event.name;
  const votesLine = types.find((t) => t.votesIncluded > 0);
  const priceLine =
    types.length === 0
      ? "Tickets go on sale soon."
      : soldOut
        ? "All tickets have been sold."
        : `${types.map((t) => t.name).join(", ").replace(/, ([^,]*)$/, " and $1")}.${votesLine ? ` ${votesLine.name} includes ${votesLine.votesIncluded} votes.` : ""}`;
  const rows: { icon: IconName; title: string; line: string; link?: { href: string; label: string; external?: boolean } }[] = [];
  if (s.startsAt)
    rows.push({
      icon: "calendar",
      title: longDate(s.startsAt),
      line: `${timeOnly(s.startsAt)}${s.endsAt ? ` – ${timeOnly(s.endsAt)}` : ""}${s.doorsAt ? ` · doors open ${timeOnly(s.doorsAt)}` : ""}`,
      link: { href: `/${event.slug}/calendar.ics`, label: "Add to calendar" },
    });
  if (s.venue)
    rows.push({
      icon: "home",
      title: s.venue,
      line: s.address ?? "",
      link: { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([s.venue, s.address].filter(Boolean).join(", "))}`, label: "Get directions", external: true },
    });
  rows.push({ icon: "ticket", title: soldOut ? "Sold out" : from !== null ? `From ${from ? money(from) : "free"}` : "Tickets", line: priceLine });

  const subtitle = [s.name ?? "Tickets", s.startsAt ? dayTime(s.startsAt) : null].filter(Boolean).join(" · ");

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader event={event} codeButton={false} className="max-md:hidden" />
      <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col md:grid md:grid-cols-[minmax(0,1fr)_400px] md:gap-10 md:px-8 md:pt-8 md:pb-16">
        <div className="flex flex-col">
          {event.coverUrl ? (
            <Photo name={title} src={event.coverUrl} className="!aspect-[16/9] !rounded-none md:!rounded-lg" />
          ) : (
            <div className="grid aspect-[16/9] place-items-center bg-subtle md:rounded-lg">
              <EventLogo name={event.name} size={64} src={event.logoUrl} accent={event.accent} className="scale-150" />
            </div>
          )}
          <div className="flex flex-col px-5 pt-5 md:px-0 md:pt-7">
            <span className="flex items-center gap-2 md:hidden">
              <EventLogo name={event.name} size={32} src={event.logoUrl} accent={event.accent} className="!size-6 !text-[10px]" />
              <span className="vx-caption text-muted">{event.name}</span>
            </span>
            <h1 className="mt-2 vx-heading-xl text-fg md:mt-0">{title}</h1>
            {event.description ? <p className="mt-2 vx-body-md text-muted">{event.description}</p> : null}
            <ul className="mt-5 flex flex-col">
              {rows.map((r) => (
                <li key={r.icon} className="flex gap-3 border-b border-border py-4 last:border-0">
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-sm border border-border text-fg">
                    <Icon name={r.icon} size={18} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="vx-body-md-strong text-fg">{r.title}</span>
                    {r.line ? <span className="vx-caption text-muted">{r.line}</span> : null}
                    {r.link ? (
                      <a href={r.link.href} target={r.link.external ? "_blank" : undefined} rel={r.link.external ? "noopener" : undefined} className="mt-1 self-start vx-body-md-strong text-fg underline-offset-4 hover:underline">
                        {r.link.label}
                      </a>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Desktop: the tickets card stays in view */}
        <aside className="hidden md:block">
          <div className="sticky top-24">
            <TicketShop eventId={event.id} slug={event.slug} currency={event.currency} subtitle={subtitle} types={shopTypes(types)} variant="card" />
          </div>
        </aside>

        {/* Phones: one action pinned */}
        <div className="sticky bottom-0 mt-auto flex flex-col items-center gap-1 border-t border-border bg-bg px-5 pt-4 pb-[max(12px,env(safe-area-inset-bottom))] md:hidden">
          {soldOut || !onSale.length ? (
            <span aria-disabled className="flex h-14 w-full items-center justify-center rounded-md border border-border-strong vx-body-lg-strong text-muted">
              {soldOut ? "Sold out" : "Not on sale yet"}
            </span>
          ) : (
            <ButtonLink href={`/${event.slug}/tickets`} block>
              Get tickets · from {from ? money(from) : "free"}
            </ButtonLink>
          )}
          {hasVoting ? (
            <Link href={`/${event.slug}`} className="vx-press flex h-11 items-center rounded-sm px-3 vx-body-md-strong text-fg hover:bg-subtle">
              Vote for nominees
            </Link>
          ) : null}
        </div>
      </main>
    </div>
  );
}

/** On a voting event's page: a quiet card that leads to the tickets for the show night. */
export function TicketsTeaser({ event, types }: { event: PublicEvent; types: PublicTicketType[] }) {
  const onSale = types.filter((t) => t.state === "on_sale");
  if (!types.length) return null;
  const from = onSale.length ? Math.min(...onSale.map((t) => t.priceMinor)) : null;
  return (
    <Link href={`/${event.slug}/tickets`} className="vx-press mb-6 flex items-center gap-3 rounded-md border border-border p-4 hover:bg-subtle">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-sm bg-subtle text-fg">
        <Icon name="ticket" size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="vx-body-md-strong text-fg">{event.show.name ?? "Tickets"}</span>
        <span className="truncate vx-caption text-muted">
          {[event.show.startsAt ? dayTime(event.show.startsAt) : null, event.show.venue, onSale.length ? `from ${from ? formatMoney({ minor: from, currency: event.currency }) : "free"}` : "Sold out"].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="vx-body-md-strong text-fg max-md:hidden">Get tickets</span>
      <Icon name="chevron-right" size={18} className="text-muted" />
    </Link>
  );
}

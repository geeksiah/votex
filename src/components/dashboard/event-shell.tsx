"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";
import { EventLogo, StatusBadge, type EventStatus } from "@/components/ui/badges";
import { Modal } from "@/components/ui/dialog";
import { Icon, type IconName } from "@/components/ui/icon";
import { LinkPending } from "@/components/motion/link-pending";
import { cx } from "@/lib/cx";
import { initials } from "@/lib/event-display";
import { SidebarPerson } from "./account-menu";

// Pages inside one event. Desktop: side menu with the organisation, "All events", the event and its
// sections. Tablet 768: event top bar with tabs. Phone: event top bar and a bottom tab bar with "More".
// Every item opens a working page; sections that do not apply to the event type are not shown.
export type EventSection = "overview" | "categories" | "contestants" | "nominations" | "judges" | "register" | "tickets" | "transactions" | "offline" | "share" | "activity" | "settings";

type Item = { key: EventSection; label: string; icon: IconName; href: string };

type Props = {
  organisation: string;
  person: { email: string; role: string };
  event: { id: string; name: string; status: string; accent: string | null; logoUrl: string | null; type?: string };
  active: EventSection;
  children: ReactNode;
  /**
   * The page draws its own top bar: true on phones (e.g. contestants of one category), "touch" on phones
   * and tablets (e.g. the CSV import, a full-screen flow).
   */
  bare?: boolean | "touch";
};

const badge = (s: string) => s as EventStatus;

export function eventSections(id: string, type?: string): Item[] {
  const base = `/events/${id}`;
  const voting = type !== "tickets";
  const items: (Item | false)[] = [
    { key: "overview", label: "Overview", icon: "home", href: `${base}/overview` },
    voting && { key: "categories", label: type === "election" ? "Positions" : "Categories", icon: "list", href: `${base}/categories` },
    voting && { key: "contestants", label: type === "election" ? "Candidates" : "Contestants", icon: "users", href: `${base}/contestants` },
    (type === "nominations" || type === "paid_voting" || type === "free_poll") && { key: "nominations", label: "Nominations", icon: "check", href: `${base}/nominations` },
    (type === "paid_voting" || type === "free_poll") && { key: "judges", label: "Judges", icon: "chart", href: `${base}/judges` },
    type === "election" && { key: "register", label: "Voter register", icon: "check", href: `${base}/register` },
    type !== "election" && { key: "tickets", label: "Tickets", icon: "ticket", href: `${base}/tickets` },
    type === "paid_voting" && { key: "transactions", label: "Transactions", icon: "wallet", href: `${base}/transactions` },
    (type === "paid_voting" || type === "free_poll") && { key: "offline", label: "Offline votes", icon: "card", href: `${base}/offline` },
    { key: "share", label: "Share & embed", icon: "share", href: `${base}/share` },
    { key: "activity", label: "Activity", icon: "alert", href: `${base}/activity` },
    { key: "settings", label: "Event settings", icon: "settings", href: `${base}/settings` },
  ];
  return items.filter(Boolean) as Item[];
}

// Desktop menu: Overview, then groups that open one at a time (the one holding the current page starts
// open), so the menu fits without a scrollbar.
const GROUPS: { id: string; label: string; keys: EventSection[] }[] = [
  { id: "event", label: "Event", keys: ["categories", "contestants", "nominations", "judges", "register"] },
  { id: "money", label: "Money", keys: ["tickets", "transactions", "offline"] },
  { id: "manage", label: "Share & settings", keys: ["share", "activity", "settings"] },
];

function NavLink({ it, on }: { it: Item; on: boolean }) {
  return (
    <Link
      href={it.href}
      aria-current={on ? "page" : undefined}
      className={cx(
        "vx-press flex h-10 items-center gap-3 rounded-sm px-3 transition-colors",
        on ? "bg-subtle vx-body-md-strong text-fg" : "vx-body-md-medium text-muted hover:bg-subtle hover:text-fg",
      )}
    >
      <Icon name={it.icon} size={20} />
      <span className="flex-1">{it.label}</span>
      <LinkPending />
    </Link>
  );
}

function SideNav({ items, active }: { items: Item[]; active: EventSection }) {
  const groups = GROUPS.map((g) => ({ ...g, items: items.filter((i) => g.keys.includes(i.key)) })).filter((g) => g.items.length);
  const holding = groups.find((g) => g.keys.includes(active))?.id ?? groups[0]?.id ?? null;
  const [open, setOpen] = useState<string | null>(holding);
  const overview = items.find((i) => i.key === "overview");
  return (
    <nav aria-label="Event" className="flex flex-col gap-0.5">
      {overview ? <NavLink it={overview} on={active === "overview"} /> : null}
      {groups.map((g) => {
        const isOpen = open === g.id;
        const hasActive = g.keys.includes(active);
        return (
          <div key={g.id} className="flex flex-col pt-2">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : g.id)}
              className="vx-press flex h-8 items-center gap-2 rounded-sm px-3 text-left vx-caption-medium text-muted transition-colors hover:text-fg"
            >
              <span className="flex-1">{g.label}</span>
              {!isOpen && hasActive ? <span aria-hidden className="size-1.5 rounded-full bg-fg" /> : null}
              <Icon name="chevron-right" size={16} className={cx("transition-transform duration-200", isOpen && "rotate-90")} />
            </button>
            <div className={cx("grid transition-[grid-template-rows] duration-200 ease-out", isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
              <div className="flex min-h-0 flex-col gap-0.5 overflow-hidden" inert={!isOpen}>
                {g.items.map((it) => (
                  <NavLink key={it.key} it={it} on={it.key === active} />
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

// The frame lives in the event layout, so moving between sections keeps the menu on screen and only the
// page area changes (with a skeleton while it loads). Pages still wrap themselves in <EventShell>: inside
// the frame it only passes its children through; on its own (design fixtures) it draws the frame.
const InFrame = createContext(false);

const SECTIONS: EventSection[] = ["overview", "categories", "contestants", "nominations", "judges", "register", "tickets", "transactions", "offline", "share", "activity", "settings"];
/** Full-screen pages inside an event that draw no frame. */
const FRAMELESS = /^\/events\/[^/]+\/(setup|check-in|share\/print)(\/|$)/;

export function EventFrame({ organisation, person, event, children }: Omit<Props, "active" | "bare">) {
  const pathname = usePathname();
  const search = useSearchParams();
  if (FRAMELESS.test(pathname)) return <>{children}</>;
  const seg = pathname.split("/")[3] as EventSection | undefined;
  const active = seg && SECTIONS.includes(seg) ? seg : "overview";
  const bare = /\/(contestants|register)\/import(\/|$)/.test(pathname) ? "touch" : seg === "contestants" && search.get("category") ? true : undefined;
  return (
    <InFrame.Provider value>
      <Frame organisation={organisation} person={person} event={event} active={active} bare={bare}>
        {children}
      </Frame>
    </InFrame.Provider>
  );
}

export function EventShell(props: Props) {
  const inFrame = useContext(InFrame);
  if (inFrame) return <>{props.children}</>;
  return <Frame {...props} />;
}

function Frame({ organisation, person, event, active, children, bare }: Props) {
  const items = eventSections(event.id, event.type);
  const tabs = items.filter((i) => ["overview", "categories", "contestants", "nominations", "register", "tickets", "transactions", "share"].includes(i.key));
  const phoneTabs: Item[] = [
    items.find((i) => i.key === "overview")!,
    ...items.filter((i) => i.key === "categories" || i.key === "transactions" || i.key === "register" || (event.type === "nominations" && i.key === "nominations") || (event.type === "tickets" && (i.key === "tickets" || i.key === "share"))),
  ].slice(0, 3);
  const inPhoneTabs = phoneTabs.some((t) => t.key === active || (t.key === "categories" && active === "contestants"));
  const [more, setMore] = useState(false);

  return (
    <div className="flex min-h-dvh flex-col bg-bg md:bg-subtle lg:flex-row">
      {/* Desktop side menu */}
      <aside className="sticky top-0 hidden h-dvh w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border bg-bg px-4 py-5 lg:flex xl:w-[248px]">
        <div className="flex items-center gap-2.5 pb-4 pl-2">
          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-sm bg-primary vx-caption-strong text-on-primary">
            {initials(organisation)}
          </span>
          <span className="truncate vx-body-md-strong text-fg">{organisation}</span>
        </div>
        <Link href="/events" className="flex items-center gap-1.5 rounded-sm pb-3 pl-2 vx-caption-medium text-muted transition-colors hover:text-fg">
          <Icon name="chevron-left" size={16} />
          All events
        </Link>
        <div className="flex items-center gap-2.5 pb-4 pl-2">
          <EventLogo name={event.name} size={32} src={event.logoUrl} accent={event.accent} />
          <div className="flex min-w-0 flex-col items-start gap-1">
            <span className="max-w-full truncate vx-body-md-strong text-fg" title={event.name}>
              {event.name}
            </span>
            <StatusBadge status={badge(event.status)} />
          </div>
        </div>
        <SideNav items={items} active={active} />
        <span className="min-h-6 flex-1" />
        <SidebarPerson person={{ name: null, ...person }} />
      </aside>

      {/* Tablet top bar and tabs */}
      <div className={cx("sticky top-0 z-20 hidden flex-col bg-bg md:flex lg:hidden", bare === "touch" && "md:hidden")}>
        <header className="flex h-16 items-center gap-3 px-6">
          <Link href="/events" aria-label="All events" className="vx-press -ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle">
            <Icon name="chevron-left" size={22} />
          </Link>
          <EventLogo name={event.name} size={32} src={event.logoUrl} accent={event.accent} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate vx-body-md-strong text-fg">{event.name}</span>
            <span className="truncate vx-caption text-muted">{organisation}</span>
          </span>
          <StatusBadge status={badge(event.status)} />
        </header>
        <nav aria-label="Event" className="flex gap-6 overflow-x-auto border-b border-border px-6 [scrollbar-width:none]">
          {tabs.map((t) => {
            const on = t.key === active;
            return (
              <Link
                key={t.key}
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={cx("flex shrink-0 flex-col gap-2.5 pt-3 transition-colors", on ? "vx-body-md-strong text-fg" : "vx-body-md-medium text-muted hover:text-fg")}
              >
                <span className="flex items-center gap-1.5">
                  {t.label}
                  <LinkPending className="size-3" />
                </span>
                <span className={cx("h-0.5 w-full rounded-full transition-colors", on ? "bg-fg" : "bg-transparent")} />
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMore(true)}
            className={cx("flex shrink-0 flex-col gap-2.5 pt-3 transition-colors", !tabs.some((t) => t.key === active) ? "vx-body-md-strong text-fg" : "vx-body-md-medium text-muted hover:text-fg")}
          >
            More
            <span className={cx("h-0.5 w-full rounded-full", !tabs.some((t) => t.key === active) ? "bg-fg" : "bg-transparent")} />
          </button>
        </nav>
      </div>

      {/* Phone top bar */}
      <header className={cx("sticky top-0 z-20 flex h-[60px] items-center gap-2.5 border-b border-border bg-bg/95 px-5 backdrop-blur md:hidden", bare && "max-md:hidden")}>
        <Link href="/events" aria-label="All events" className="vx-press -ml-2 grid size-10 shrink-0 place-items-center rounded-sm text-fg hover:bg-subtle">
          <Icon name="chevron-left" size={22} />
        </Link>
        <EventLogo name={event.name} size={32} src={event.logoUrl} accent={event.accent} />
        <span className="min-w-0 flex-1 truncate vx-body-md-strong text-fg">{event.name}</span>
      </header>

      <main key={active} className={cx("vx-anim-rise flex min-w-0 flex-1 flex-col md:pb-0", bare ? "pb-8" : "pb-28")}>
        {children}
      </main>

      {/* Phone tab bar */}
      <nav aria-label="Event" className={cx("fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-bg/95 pt-2 pb-[max(20px,env(safe-area-inset-bottom))] backdrop-blur md:hidden", bare && "max-md:hidden")}>
        {phoneTabs.map((t) => {
          const on = t.key === active || (t.key === "categories" && active === "contestants");
          return (
            <Link key={t.key} href={t.href} aria-current={on ? "page" : undefined} className={cx("vx-press flex flex-1 flex-col items-center gap-1 py-1.5", on ? "text-fg" : "text-faint")}>
              <span className="relative">
                <Icon name={t.icon} size={24} />
                <LinkPending className="absolute -top-1 -right-2 size-3" />
              </span>
              <span className={cx(on ? "vx-caption-strong text-fg" : "vx-caption-medium text-muted")}>{t.key === "transactions" ? "Money" : t.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => setMore(true)} className={cx("vx-press flex flex-1 flex-col items-center gap-1 py-1.5", !inPhoneTabs ? "text-fg" : "text-faint")}>
          <Icon name="more" size={24} />
          <span className={cx(!inPhoneTabs ? "vx-caption-strong text-fg" : "vx-caption-medium text-muted")}>More</span>
        </button>
      </nav>

      {more ? (
        <Modal title={event.name} onClose={() => setMore(false)}>
          <nav aria-label="All sections" className="-mx-3 flex flex-col">
            {items.map((it) => (
              <Link
                key={it.key}
                href={it.href}
                onClick={() => setMore(false)}
                aria-current={it.key === active ? "page" : undefined}
                className={cx("vx-press flex h-12 items-center gap-3 rounded-sm px-3 vx-body-lg-medium hover:bg-subtle", it.key === active ? "bg-subtle text-fg" : "text-fg")}
              >
                <Icon name={it.icon} size={20} className="text-muted" />
                {it.label}
              </Link>
            ))}
            <span aria-hidden className="mx-3 my-2 h-px bg-border" />
            <Link href="/events" className="vx-press flex h-12 items-center gap-3 rounded-sm px-3 vx-body-lg-medium text-fg hover:bg-subtle">
              <Icon name="calendar" size={20} className="text-muted" />
              All events
            </Link>
            <form action="/sign-out" method="post">
              <button type="submit" className="vx-press flex h-12 w-full items-center gap-3 rounded-sm px-3 text-left vx-body-lg-medium text-fg hover:bg-subtle">
                <Icon name="sign-out" size={20} className="text-muted" />
                Sign out
              </button>
            </form>
          </nav>
        </Modal>
      ) : null}
    </div>
  );
}

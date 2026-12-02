"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { SearchField } from "@/components/ui/search-field";
import { cx } from "@/lib/cx";
import { formatMoney } from "@/lib/money";
import type { PublicCategory, PublicContestant, PublicEvent } from "@/lib/public-event";

// B1 Event categories and B2 Category. Phones: a list of categories (grouped, searchable, header and
// search pinned), then one category's contestants. Tablet landscape and desktop: categories in a left
// pane beside the chosen category's contestants. ~100 categories stay usable through search and groups.

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function priceLine(event: PublicEvent, c: PublicCategory) {
  const price = c.priceMinor ? `${formatMoney({ minor: c.priceMinor, currency: event.currency })} per vote` : "Free";
  return `${price} · ${plural(c.entries, event.type === "election" ? "candidate" : "nominee", event.type === "election" ? "candidates" : "nominees")}`;
}

/**
 * Where links point. The public site uses "/{slug}"; the embed passes "/embed/{slug}" and its own query
 * (theme and so on) so voters stay inside the frame.
 */
type LinkProps = { hrefBase?: string; hrefQuery?: string };
const withQuery = (path: string, q?: string) => (q ? `${path}${path.includes("?") ? "&" : "?"}${q}` : path);

function grouped(cats: PublicCategory[]) {
  // One section per group, in the order groups first appear; categories keep their own order inside.
  const out: { group: string | null; items: PublicCategory[] }[] = [];
  for (const c of cats) {
    const hit = out.find((g) => g.group === c.group);
    if (hit) hit.items.push(c);
    else out.push({ group: c.group, items: [c] });
  }
  return out;
}

export function CategoryList({
  event,
  categories,
  selectedId,
  compact,
  hrefBase,
  hrefQuery,
}: { event: PublicEvent; categories: PublicCategory[]; selectedId?: string; compact?: boolean } & LinkProps) {
  const base = hrefBase ?? `/${event.slug}`;
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? categories.filter((c) => c.name.toLowerCase().includes(s) || (c.group ?? "").toLowerCase().includes(s)) : categories;
  }, [q, categories]);
  const groups = grouped(shown);
  const groupCount = new Set(categories.map((c) => c.group).filter(Boolean)).size;

  return (
    <div className="flex flex-col">
      {compact ? (
        <div className="flex items-center justify-between px-2.5 pb-3">
          <h2 className="vx-body-lg-strong text-fg">Categories</h2>
          <span className="vx-body-md text-muted tabular">{categories.length}</span>
        </div>
      ) : (
        <div className="flex flex-col gap-1 pb-5">
          <h1 className="vx-heading-xl text-fg">Categories</h1>
          <p className="vx-body-md text-muted">
            {plural(categories.length, "category", "categories")}
            {groupCount > 1 ? ` in ${groupCount} groups` : ""}
          </p>
        </div>
      )}
      {categories.length > 1 ? (
        <div className={cx("sticky z-10 bg-bg pb-3", compact ? "top-0" : "top-[72px] -mx-5 px-5 pt-1")}>
          <SearchField value={q} onValueChange={setQ} label="Search categories" className={compact ? "h-11" : undefined} />
        </div>
      ) : null}
      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-12 text-center">
          <p className="vx-body-md-strong text-fg">No category called &quot;{q}&quot;</p>
          <p className="vx-body-md text-muted">Check the spelling or try another word.</p>
        </div>
      ) : (
        groups.map((g, gi) => (
          <section key={`${g.group}-${gi}`} className={cx(gi > 0 && "mt-4")} aria-label={g.group ?? "Categories"}>
            {g.group ? (
              <p className={cx("vx-caption-medium text-muted", compact ? "px-2.5 pb-1.5" : "pt-2 pb-1")}>
                {g.group} · {g.items.length}
              </p>
            ) : null}
            <ul className="flex flex-col">
              {g.items.map((c) =>
                compact ? (
                  <li key={c.id}>
                    <Link
                      href={withQuery(`${base}/c/${c.id}`, hrefQuery)}
                      aria-current={c.id === selectedId ? "page" : undefined}
                      className={cx(
                        "vx-press flex min-h-10 items-center rounded-sm px-2.5 py-2 transition-colors",
                        c.id === selectedId ? "bg-subtle vx-body-md-strong text-fg" : "vx-body-md text-fg hover:bg-subtle",
                      )}
                    >
                      {c.name}
                    </Link>
                  </li>
                ) : (
                  <li key={c.id} className="border-b border-border last:border-0">
                    <Link href={withQuery(`${base}/c/${c.id}`, hrefQuery)} className="vx-press -mx-2 flex items-center gap-3 rounded-sm px-2 py-3.5 transition-colors hover:bg-subtle">
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="vx-body-lg-medium text-fg">{c.name}</span>
                        <span className="vx-caption text-muted">{priceLine(event, c)}</span>
                      </span>
                      <Icon name="chevron-right" size={20} className="shrink-0 text-muted" />
                    </Link>
                  </li>
                ),
              )}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

export function ContestantGrid({
  event,
  category,
  contestants,
  activeCode,
  hrefBase,
  hrefQuery,
}: { event: PublicEvent; category: PublicCategory; contestants: PublicContestant[]; activeCode?: string } & LinkProps) {
  const base = hrefBase ?? `/${event.slug}`;
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? contestants.filter((k) => k.name.toLowerCase().includes(s) || k.code.toLowerCase().includes(s)) : contestants;
  }, [q, contestants]);
  return (
    <div className="flex flex-col gap-5 md:gap-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="vx-heading-xl text-fg">{category.name}</h1>
          <p className="vx-body-md text-muted">{priceLine(event, category)}</p>
        </div>
        {contestants.length > 1 ? <SearchField value={q} onValueChange={setQ} label="Search name or code" className="lg:h-11 lg:w-[260px]" /> : null}
      </div>
      {list.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-12 text-center">
          <p className="vx-body-md-strong text-fg">{contestants.length ? `No one called "${q}"` : "No nominees yet"}</p>
          <p className="vx-body-md text-muted">{contestants.length ? "Check the name or the code." : "Check back soon."}</p>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 md:gap-x-5 md:gap-y-7 xl:grid-cols-4">
          {list.map((k, i) => (
            <li key={k.id} className="vx-anim-rise" style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}>
              <Link
                href={withQuery(`${base}/v/${k.code}?c=${category.id}`, hrefQuery)}
                scroll={false}
                aria-current={k.code === activeCode ? "true" : undefined}
                className="group vx-press flex flex-col gap-3 rounded-md outline-offset-4"
              >
                <Photo name={k.name} src={k.photoUrl} className={cx("transition-transform duration-300 group-hover:scale-[1.015]", k.code === activeCode && "ring-2 ring-fg ring-offset-2")} />
                <span className="flex flex-col gap-0.5 px-0.5">
                  <span className="truncate vx-body-lg-medium text-fg">{k.name}</span>
                  <span className="vx-caption text-muted tabular">{k.code}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Photo({ name, src, className, size = "card" }: { name: string; src: string | null; className?: string; size?: "card" | "thumb" | "round" }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  const shape = size === "card" ? "aspect-[4/5] w-full rounded-md" : size === "thumb" ? "size-12 rounded-[10px]" : "size-24 rounded-full";
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- organiser uploads from Storage
    <img src={src} alt="" loading="lazy" className={cx("bg-subtle object-cover", shape, className)} />
  ) : (
    <span aria-hidden className={cx("grid place-items-center bg-subtle font-semibold text-faint", size === "card" ? "text-[32px]" : "text-[15px]", shape, className)}>
      {initials}
    </span>
  );
}

/** Desktop and tablet landscape: categories beside the chosen category. Phones: one or the other. */
export function BrowserLayout({ sidebar, children, overlay }: { sidebar: ReactNode; children: ReactNode; overlay?: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-1">
      <aside className="sticky top-[72px] hidden h-[calc(100dvh-72px)] w-[280px] shrink-0 overflow-y-auto border-r border-border px-2.5 pt-7 pb-10 lg:block">{sidebar}</aside>
      <main className="min-w-0 flex-1 px-5 pt-6 pb-32 md:px-8 md:pt-8 lg:px-10 lg:pb-16">{children}</main>
      {overlay}
    </div>
  );
}

/** The event's cover photo at the top of its page, with the name over it. Nothing when there is no cover. */
export function EventHero({ event }: { event: PublicEvent }) {
  if (!event.coverUrl) return null;
  return (
    <div className="mx-auto w-full max-w-[1280px] md:px-8 md:pt-6">
      <div className="relative overflow-hidden bg-subtle md:rounded-lg">
        {/* eslint-disable-next-line @next/next/no-img-element -- organiser upload from Storage */}
        <img src={event.coverUrl} alt="" className="aspect-[16/9] w-full object-cover md:aspect-[21/8]" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-5 md:p-8">
          <p className="text-[24px] leading-[1.15] font-semibold tracking-[-0.015em] text-white md:text-[36px]">{event.name}</p>
          {event.description ? <p className="line-clamp-2 max-w-[640px] vx-body-md text-white/85 md:vx-body-lg">{event.description}</p> : null}
        </div>
      </div>
    </div>
  );
}

export function CodeBar({ slug }: { slug: string }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-bg/95 px-5 pt-4 pb-[max(24px,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
      <ButtonLink href={`/${slug}/code`} block>
        Vote by code
      </ButtonLink>
    </div>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { ContestantGrid } from "@/components/public/event-browser";
import { Notice } from "@/components/public/notice";
import { statusLine } from "@/components/public/public-header";
import { EventLogo } from "@/components/ui/badges";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";
import { votingBlock, type PublicCategory, type PublicContestant, type PublicEvent } from "@/lib/public-event";
import { EmbedFrame } from "./embed-frame";

// Shared pieces of the embed (master plan §10): the same browsing and voting as the public site, without
// the site header, compact, and with links that stay inside the frame.

export type EmbedSearch = { c?: string; theme?: string; bg?: string; all?: string };

/**
 * Reads the embed options from the address. `q` is carried on every link inside the frame; `all` means
 * the host embedded the whole event, so a category page offers a way back to all categories.
 */
export function embedOptions(sp: EmbedSearch) {
  const theme = sp.theme === "dark" ? "dark" : sp.theme === "light" ? "light" : null;
  const transparent = sp.bg === "transparent";
  const all = sp.all === "1";
  const base = new URLSearchParams();
  if (theme) base.set("theme", theme);
  if (transparent) base.set("bg", "transparent");
  const withAll = new URLSearchParams(base);
  withAll.set("all", "1");
  return { theme, transparent, all, qBase: base.toString(), qAll: withAll.toString(), q: all ? withAll.toString() : base.toString() } as const;
}

export type EmbedOptions = ReturnType<typeof embedOptions>;

export const href = (path: string, q: string) => (q ? `${path}${path.includes("?") ? "&" : "?"}${q}` : path);

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");

/** Sets the theme before the first paint (the frame effect keeps it right after in-frame navigation). */
function ThemeScript({ theme, transparent }: { theme: "light" | "dark" | null; transparent: boolean }) {
  const js = [
    theme ? `document.documentElement.dataset.theme=${JSON.stringify(theme)};` : "",
    transparent ? `document.documentElement.style.background="transparent";document.body.style.background="transparent";` : "",
  ].join("");
  return js ? <script dangerouslySetInnerHTML={{ __html: js }} /> : null;
}

export function EmbedPage({ event, opts, back, backClassName, children }: { event: PublicEvent; opts: EmbedOptions; back?: string; backClassName?: string; children: ReactNode }) {
  return (
    <>
      <ThemeScript theme={opts.theme} transparent={opts.transparent} />
      <EmbedFrame theme={opts.theme} transparent={opts.transparent}>
        <header className="flex items-center gap-3 px-5 pt-4 pb-1 md:px-6">
          {back ? (
            <Link href={back} aria-label="Back" className={cx("vx-press -ml-2 grid size-10 shrink-0 place-items-center rounded-sm text-fg hover:bg-subtle", backClassName)}>
              <Icon name="chevron-left" size={22} />
            </Link>
          ) : null}
          <EventLogo name={event.name} size={32} src={event.logoUrl} accent={event.accent} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate vx-body-md-strong text-fg">{event.name}</span>
            <span className={cx("truncate vx-caption", event.status === "paused" ? "text-warning-fg" : "text-muted")}>{statusLine(event)}</span>
          </span>
          {event.showResults ? (
            <a
              href={`${SITE}/${event.slug}/results`}
              target="_blank"
              rel="noopener"
              className="vx-press flex h-10 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-body-md-medium text-fg hover:bg-subtle"
            >
              <Icon name="chart" size={20} />
              <span className="max-sm:sr-only">Results</span>
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : null}
        </header>
        <main className="flex min-w-0 flex-col px-5 pt-4 pb-6 md:px-6">{children}</main>
      </EmbedFrame>
    </>
  );
}

/** One category's contestants, as on the public site. */
export function EmbedCategory({ event, category, contestants, opts }: { event: PublicEvent; category: PublicCategory; contestants: PublicContestant[]; opts: EmbedOptions }) {
  const block = votingBlock(event);
  return (
    <>
      {block ? <Notice title={block.title} line={block.line} className="mb-5" /> : null}
      <ContestantGrid event={event} category={category} contestants={contestants} hrefBase={`/embed/${event.slug}`} hrefQuery={opts.q} />
    </>
  );
}

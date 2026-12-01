"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Photo } from "@/components/public/event-browser";
import { CodeTag } from "@/components/ui/badges";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { SearchField } from "@/components/ui/search-field";
import { cx } from "@/lib/cx";

// O16 · Share & embed. Desktop 1280: event link beside the live screen, then categories, contestants and
// the embed (settings beside the code). Tablet: the same cards stacked, lists keep their columns.
// Phone: stacked cards; press and hold a row (or tap Select) to pick many, act from the bottom bar.
// Drafts: everything shows, nothing can be copied until the event is published.

export type ShareData = {
  eventId: string;
  slug: string;
  /** "https://votex.eventpeepo.com", no trailing slash. */
  site: string;
  published: boolean;
  type: string;
  categories: { id: string; name: string; group: string | null }[];
  contestants: { id: string; name: string; code: string; photoUrl: string | null; categoryIds: string[] }[];
  /** Hidden categories and contestants, left out of the lists. */
  hidden: number;
  /** "*800*24#" when USSD voting is on and the event has its code. */
  ussdDial?: string | null;
};

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);
const bare = (u: string) => u.replace(/^https?:\/\//, "");
const qrSrc = (u: string, format: "svg" | "png") => `/api/qr?format=${format}&text=${encodeURIComponent(u)}`;

export function ShareView({ data }: { data: ShareData }) {
  const { site, slug, published } = data;
  const voting = data.type !== "tickets";
  const election = data.type === "election";
  const words = election
    ? { cats: "Positions", cat: "position", catsLower: "positions", cons: "Candidates", con: "candidate", consLower: "candidates" }
    : { cats: "Categories", cat: "category", catsLower: "categories", cons: "Contestants", con: "contestant", consLower: "contestants" };
  const eventUrl = `${site}/${slug}`;
  const catName = useMemo(() => new Map(data.categories.map((c) => [c.id, c.name])), [data.categories]);

  // One list selects at a time; starting in one clears the other.
  const [sel, setSel] = useState<{ list: "cat" | "con"; ids: Set<string>; mode: boolean } | null>(null);
  const selection = (list: "cat" | "con") => ({
    ids: sel?.list === list ? sel.ids : new Set<string>(),
    mode: sel?.list === list && (sel.mode || sel.ids.size > 0),
    set: (ids: Set<string>, mode = true) => setSel(ids.size || mode ? { list, ids, mode } : null),
    clear: () => setSel(null),
  });

  const catItems: Item[] = data.categories.map((c) => ({ id: c.id, title: c.name, sub: c.group, url: `${eventUrl}/c/${c.id}`, file: `${slug}-${c.name}` }));
  const conItems: Item[] = data.contestants.map((k) => ({
    id: k.id,
    title: k.name,
    code: k.code,
    photoUrl: k.photoUrl,
    sub: k.categoryIds.map((c) => catName.get(c)).filter(Boolean).join(", ") || null,
    url: `${eventUrl}/v/${k.code}${k.categoryIds.length === 1 ? `?c=${k.categoryIds[0]}` : ""}`,
    file: `${slug}-${k.code}`,
  }));

  return (
    <div className="flex flex-1 flex-col gap-4 px-5 pt-5 pb-8 md:gap-5 md:px-6 md:pt-7 lg:gap-6 lg:px-7 lg:pt-8 xl:px-10">
      <div className={cx("flex flex-col gap-1", sel?.mode && "max-md:hidden")}>
        <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.015em] text-fg md:vx-heading-xl">Share & embed</h1>
        <p className="vx-body-md text-muted">Share links and QR codes. Put voting on your website.</p>
      </div>

      {!published ? (
        <div role="status" className="flex flex-col gap-3 rounded-md bg-info-bg p-4 md:flex-row md:items-center md:gap-4 md:px-5">
          <Icon name="lock" size={20} className="shrink-0 text-info-fg max-md:hidden" />
          <div className="flex flex-1 flex-col gap-0.5">
            <p className="vx-body-md-strong text-fg">Publish the event to share it.</p>
            <p className="vx-caption text-muted">Links and QR codes work once the event is published.</p>
          </div>
          <Link href={`/events/${data.eventId}/overview`} className="vx-body-md-strong text-fg underline underline-offset-4">
            Go to overview
          </Link>
        </div>
      ) : null}

      <div className="grid gap-4 md:gap-5 lg:grid-cols-2 lg:gap-6">
        <Card title="Event link">
          <div className="mt-4 flex items-center gap-4 md:gap-5">
            <QrPreview url={eventUrl} published={published} label="QR code for the event link" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="truncate vx-body-lg-strong text-fg">{bare(eventUrl)}</p>
              <p className="vx-caption text-muted">Voters see every {words.cat} here.</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2.5 md:flex">
            <CopyButton text={eventUrl} disabled={!published} variant="primary" label="Copy link" />
            <QrDownload url={eventUrl} file={`${slug}-qr`} published={published} />
          </div>
          <ul className="mt-5 flex flex-col border-t border-border">
            {!election ? <LinkRow label="Results" url={`${eventUrl}/results`} published={published} /> : null}
            {voting ? <LinkRow label="Vote by code" url={`${eventUrl}/code`} published={published} /> : null}
            {data.ussdDial ? (
              <li className="flex items-center gap-2 border-b border-border py-2 last:border-0">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="vx-body-md-medium text-fg">USSD</span>
                  <span className="truncate vx-caption text-muted">
                    Dial <span className="tabular text-fg">{data.ussdDial}</span>, then a {words.con}&apos;s code
                  </span>
                </span>
                <CopyIcon text={data.ussdDial} label="Copy USSD code" disabled={!published} />
              </li>
            ) : null}
          </ul>
        </Card>

        {voting ? <LiveCard url={`${eventUrl}/live`} published={published} /> : null}
      </div>

      {voting ? (
        <LinkList
          kind="cat"
          title={words.cats}
          noun={[words.cat, words.catsLower]}
          items={catItems}
          published={published}
          printHref={(ids) => `/events/${data.eventId}/share/print?cats=${ids ?? "all"}`}
          selection={selection("cat")}
          empty={`Add ${words.catsLower} to get a link for each.`}
        />
      ) : null}

      {voting ? (
        <LinkList
          kind="con"
          title={words.cons}
          noun={[words.con, words.consLower]}
          items={conItems}
          published={published}
          printHref={(ids) => `/events/${data.eventId}/share/print?ids=${ids ?? "all"}`}
          selection={selection("con")}
          empty={`Add ${words.consLower} to get a link and QR code for each.`}
          footnote={data.hidden > 0 ? `Hidden ${words.catsLower} and ${words.consLower} are not listed.` : undefined}
        />
      ) : null}

      {voting ? <EmbedCard site={site} slug={slug} published={published} categories={data.categories} allLabel={`All ${words.catsLower}`} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Pieces

function Card({ title, line, action, children, className }: { title: string; line?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cx("flex flex-col rounded-md border border-border bg-bg p-4 md:p-6", className)}>
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="vx-body-lg-strong text-fg">{title}</h2>
          {line ? <p className="vx-body-md text-muted">{line}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and some in-app browsers: copy through a hidden text box.
    const box = document.createElement("textarea");
    box.value = text;
    box.setAttribute("readonly", "");
    box.style.cssText = "position:fixed;opacity:0;left:-9999px";
    document.body.appendChild(box);
    box.select();
    const ok = document.execCommand("copy");
    box.remove();
    return ok;
  }
}

/** Copies, then says "Copied" with a check for 2 seconds. */
function useCopied() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(t);
  }, [done]);
  return { done, copy: async (text: string) => setDone(await copyText(text)) };
}

function CopyButton({ text, label, disabled, variant = "secondary", className }: { text: string; label: string; disabled?: boolean; variant?: "primary" | "secondary"; className?: string }) {
  const { done, copy } = useCopied();
  return (
    <Button size="md" variant={variant} disabled={disabled} onClick={() => copy(text)} className={cx("md:min-w-[148px]", className)}>
      <Icon name={done ? "check" : "copy"} size={18} />
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </Button>
  );
}

/** A square icon button: copy, open or download for one row. */
const iconBtn = "vx-press grid size-10 shrink-0 place-items-center rounded-sm text-fg hover:bg-subtle disabled:opacity-40 aria-disabled:opacity-40 aria-disabled:pointer-events-none";

function CopyIcon({ text, label, disabled }: { text: string; label: string; disabled?: boolean }) {
  const { done, copy } = useCopied();
  return (
    <button type="button" aria-label={done ? "Copied" : label} title={label} disabled={disabled} onClick={() => copy(text)} className={iconBtn}>
      <Icon name={done ? "check" : "copy"} size={20} className={done ? "text-success-fg" : undefined} />
    </button>
  );
}

function IconLink({ href, label, icon, download, newTab, published }: { href: string; label: string; icon: IconName; download?: string; newTab?: boolean; published: boolean }) {
  if (!published)
    return (
      <span aria-disabled="true" aria-label={label} role="link" className={iconBtn}>
        <Icon name={icon} size={20} />
      </span>
    );
  return (
    <a href={href} download={download} target={newTab ? "_blank" : undefined} rel={newTab ? "noopener" : undefined} aria-label={label} title={label} className={iconBtn}>
      <Icon name={icon} size={20} />
    </a>
  );
}

function QrDownload({ url, file, published }: { url: string; file: string; published: boolean }) {
  const cls = cx(buttonClass({ variant: "secondary", size: "md" }), "md:min-w-[148px]");
  return published ? (
    <a href={qrSrc(url, "png")} download={`${file}.png`} className={cls}>
      <Icon name="download" size={18} />
      Download QR
    </a>
  ) : (
    <span aria-disabled="true" role="link" className={cls}>
      <Icon name="download" size={18} />
      Download QR
    </span>
  );
}

function QrPreview({ url, published, label }: { url: string; published: boolean; label: string }) {
  return (
    <span className="grid size-[88px] shrink-0 place-items-center rounded-md border border-border bg-white p-1.5 md:size-[104px]">
      {published ? (
        // eslint-disable-next-line @next/next/no-img-element -- generated on our own route
        <img src={qrSrc(url, "svg")} alt={label} className="size-full" />
      ) : (
        <Icon name="qr" size={40} className="text-[#a1a1aa]" />
      )}
    </span>
  );
}

function LinkRow({ label, url, published }: { label: string; url: string; published: boolean }) {
  return (
    <li className="flex items-center gap-2 border-b border-border py-2 last:border-0">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="vx-body-md-medium text-fg">{label}</span>
        <span className="truncate vx-caption text-muted">{bare(url)}</span>
      </span>
      <CopyIcon text={url} label={`Copy ${label.toLowerCase()} link`} disabled={!published} />
      <IconLink href={url} label={`Open ${label.toLowerCase()} in a new tab`} icon="external" newTab published={published} />
    </li>
  );
}

// ---------------------------------------------------------------------------------------------------
// Live screen

function LiveCard({ url, published }: { url: string; published: boolean }) {
  const screens = [
    { theme: "dark", label: "Open dark screen", bg: "bg-[#09090b]", bar: "bg-white", track: "bg-white/15", text: "bg-white/60" },
    { theme: "light", label: "Open light screen", bg: "bg-white border border-border", bar: "bg-[#09090b]", track: "bg-[#f4f4f5]", text: "bg-[#71717a]" },
  ] as const;
  return (
    <Card title="Live screen" line="Show this on a TV or LED wall.">
      <div className="mt-4 grid grid-cols-2 gap-3">
        {screens.map((s) => {
          const inner = (
            <>
              <span aria-hidden className={cx("flex aspect-video w-full flex-col justify-center gap-[7%] rounded-sm px-[10%]", s.bg)}>
                <span className={cx("h-[6%] w-[40%] rounded-full", s.text)} />
                {[88, 64, 40].map((w) => (
                  <span key={w} className={cx("h-[8%] w-full rounded-full", s.track)}>
                    <span className={cx("block h-full rounded-full", s.bar)} style={{ width: `${w}%` }} />
                  </span>
                ))}
              </span>
              <span className="flex items-center gap-1.5 vx-body-md-medium text-fg">
                {s.label}
                <Icon name="external" size={16} className="text-muted" />
              </span>
            </>
          );
          const cls = "vx-press flex flex-col gap-2.5 rounded-md p-2 -m-2 text-left hover:bg-subtle";
          return published ? (
            <a key={s.theme} href={`${url}?theme=${s.theme}`} target="_blank" rel="noopener" className={cls}>
              {inner}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <span key={s.theme} aria-disabled="true" className={cx(cls, "pointer-events-none opacity-40")}>
              {inner}
            </span>
          );
        })}
      </div>
      <ul className="mt-5 flex flex-col border-t border-border">
        <LinkRow label="Live screen" url={url} published={published} />
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------
// Categories and contestants: a link and QR code per row, many at once with bulk select

type Item = { id: string; title: string; sub: string | null; url: string; file: string; code?: string; photoUrl?: string | null };
type Selection = { ids: Set<string>; mode: boolean; set: (ids: Set<string>, mode?: boolean) => void; clear: () => void };

const PAGE = 50;

function LinkList({
  kind,
  title,
  noun,
  items,
  published,
  printHref,
  selection,
  empty,
  footnote,
}: {
  kind: "cat" | "con";
  title: string;
  noun: [string, string];
  items: Item[];
  published: boolean;
  printHref: (ids: string | null) => string;
  selection: Selection;
  empty: string;
  footnote?: string;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const people = kind === "con";

  const matches = useMemo(() => {
    const s = query.trim().toLowerCase();
    if (!s) return items;
    return items.filter((i) => i.title.toLowerCase().includes(s) || (i.code ?? "").toLowerCase().includes(s) || (i.sub ?? "").toLowerCase().includes(s));
  }, [items, query]);
  const shown = matches.slice(0, limit);
  const { ids, mode } = selection;
  const picked = items.filter((i) => ids.has(i.id));
  const pageAll = shown.length > 0 && shown.every((i) => ids.has(i.id));
  const allPicked = picked.length === items.length;
  const count = (n: number) => `${num(n)} ${n === 1 ? noun[0] : noun[1]}`;

  // Phone select mode stays on until closed; desktop checkboxes leave it when nothing is ticked.
  const toggle = (id: string, keepMode = true) => {
    const next = new Set(ids);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selection.set(next, keepMode);
  };
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };
  const linksText = picked.map((i) => `${i.title}${i.code ? ` (${i.code})` : ""}: ${i.url}`).join("\n");
  const print = printHref(allPicked ? null : picked.map((i) => i.id).join(","));
  const qrLabel = `Download ${num(picked.length)} QR ${picked.length === 1 ? "code" : "codes"}`;

  return (
    <Card
      title={title}
      line={items.length ? `${count(items.length)} · a link and QR code for each` : undefined}
      action={
        items.length && published && !mode ? (
          <button type="button" onClick={() => selection.set(new Set(), true)} className="h-10 vx-body-md-medium text-fg underline-offset-4 hover:underline md:hidden">
            Select
          </button>
        ) : null
      }
    >
      {items.length === 0 ? (
        <p className="mt-4 rounded-md bg-subtle p-4 vx-body-md text-muted">{empty}</p>
      ) : (
        <>
          {/* Search, or the dark action bar while rows are selected (tablet and desktop) */}
          {ids.size > 0 ? (
            <div className="mt-4 hidden min-h-[58px] flex-wrap items-center gap-2 rounded-md bg-primary py-2.5 pr-3 pl-4 text-on-primary md:flex">
              <span className="vx-body-md-strong">{num(ids.size)} selected</span>
              {!allPicked ? (
                <button type="button" onClick={() => selection.set(new Set(items.map((i) => i.id)))} className="ml-2 vx-body-md-medium underline-offset-4 hover:underline">
                  Select all {num(items.length)}
                </button>
              ) : null}
              <span className="flex-1" />
              <BarCopy text={linksText} label={`Copy ${picked.length === 1 ? "link" : "links"}`} />
              <Link href={print} className="flex h-[38px] items-center gap-2 rounded-sm bg-on-primary px-3 vx-body-md-strong text-primary hover:opacity-90">
                <Icon name="qr" size={18} />
                {qrLabel}
              </Link>
              <button type="button" aria-label="Clear selection" onClick={selection.clear} className="grid size-9 place-items-center rounded-sm hover:bg-white/12">
                <Icon name="close" size={20} />
              </button>
            </div>
          ) : items.length > 6 ? (
            <SearchField
              label={`Search ${noun[1]}`}
              placeholder={people ? "Search name, code or category" : `Search ${noun[1]}`}
              value={query}
              onValueChange={(v) => {
                setQuery(v);
                setLimit(PAGE);
              }}
              className="mt-4 md:max-w-[400px]"
            />
          ) : null}

          {/* Phone: select mode heading */}
          {mode ? (
            <div className="mt-4 flex h-11 items-center gap-3 md:hidden">
              <button type="button" aria-label="Stop selecting" onClick={selection.clear} className="-ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle">
                <Icon name="close" />
              </button>
              <span className="flex-1 vx-body-lg-strong text-fg">{num(ids.size)} selected</span>
              <button type="button" onClick={() => selection.set(new Set(matches.map((i) => i.id)))} className="vx-body-md-medium text-fg underline-offset-4 hover:underline">
                Select all
              </button>
            </div>
          ) : null}

          {matches.length === 0 ? (
            <div className="flex flex-col items-center gap-1 py-10 text-center">
              <p className="vx-body-md-strong text-fg">No match for &quot;{query}&quot;</p>
              <p className="vx-body-md text-muted">Check the spelling or try the code.</p>
            </div>
          ) : (
            <div className="mt-3 flex flex-col">
              {/* Tablet and desktop: header with select all on this page */}
              <div className="hidden h-10 items-center gap-3 border-b border-border px-1 md:flex">
                {published ? (
                  <Checkbox
                    label="Select all on this page"
                    checked={pageAll}
                    mixed={!pageAll && shown.some((i) => ids.has(i.id))}
                    onChange={() => {
                      const next = new Set(ids);
                      for (const i of shown) {
                        if (pageAll) next.delete(i.id);
                        else next.add(i.id);
                      }
                      selection.set(next, false);
                    }}
                  />
                ) : null}
                <span className="flex-1 vx-caption-medium text-muted">Name</span>
                <span className="hidden w-[300px] vx-caption-medium text-muted xl:block">Link</span>
                <span className="w-[136px] text-right vx-caption-medium text-muted">Share</span>
              </div>

              <div role="list" className="flex flex-col">
                {shown.map((i) => {
                  const on = ids.has(i.id);
                  return (
                    <div
                      key={i.id}
                      role="listitem"
                      onPointerDown={(e) => {
                        if (!published || mode || e.pointerType === "mouse") return;
                        press.current = setTimeout(() => {
                          selection.set(new Set([...ids, i.id]));
                          press.current = null;
                        }, 500);
                      }}
                      onPointerUp={cancelPress}
                      onPointerLeave={cancelPress}
                      onPointerCancel={cancelPress}
                      onContextMenu={(e) => mode && e.preventDefault()}
                      className={cx(
                        "relative flex min-h-[68px] items-center gap-3 border-b border-border px-1 py-2.5 select-none last:border-0 [-webkit-touch-callout:none] md:select-auto",
                        on && "bg-subtle",
                      )}
                    >
                      {published ? (
                        <span className="hidden md:block">
                          <Checkbox label={`Select ${i.title}`} checked={on} onChange={() => toggle(i.id, false)} />
                        </span>
                      ) : null}
                      {mode ? <SelectDot on={on} /> : null}
                      {people ? <Photo name={i.title} src={i.photoUrl ?? null} size="thumb" /> : null}
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate vx-body-lg-medium text-fg">{i.title}</span>
                          {i.code ? <CodeTag code={i.code} className="shrink-0" /> : null}
                        </span>
                        {i.sub ? <span className="truncate vx-caption text-muted">{i.sub}</span> : null}
                      </span>
                      <span className="hidden w-[300px] truncate vx-body-md text-muted xl:block">{bare(i.url)}</span>
                      <span className={cx("flex shrink-0 items-center md:w-[136px] md:justify-end", mode && "max-md:hidden")}>
                        <CopyIcon text={i.url} label={`Copy link for ${i.title}`} disabled={!published} />
                        <IconLink href={qrSrc(i.url, "png")} download={`${i.file.replace(/[^\w-]+/g, "-")}-qr.png`} label={`Download QR code for ${i.title}`} icon="download" published={published} />
                        <span className="max-md:hidden">
                          <IconLink href={i.url} label={`Open ${i.title} in a new tab`} icon="external" newTab published={published} />
                        </span>
                      </span>
                      {/* Phone select mode: the whole row toggles */}
                      {mode ? <button type="button" aria-pressed={on} aria-label={`Select ${i.title}`} onClick={() => toggle(i.id)} className="absolute inset-0 md:hidden" /> : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {matches.length > shown.length ? (
            <Button variant="secondary" size="md" onClick={() => setLimit(limit + PAGE)} className="mt-4 self-center">
              Show {num(Math.min(PAGE, matches.length - shown.length))} more
            </Button>
          ) : null}
          {footnote ? <p className="mt-4 vx-caption text-muted">{footnote}</p> : null}
        </>
      )}

      {/* Phone: actions for the selected rows */}
      {mode ? (
        <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2.5 border-t border-border bg-bg px-5 pt-3 pb-[max(24px,env(safe-area-inset-bottom))] md:hidden">
          <CopyButton text={linksText} label="Copy links" disabled={!picked.length} className="flex-1 px-3" />
          {picked.length ? (
            <ButtonLink href={print} size="md" className="flex-[1.4] px-3">
              {qrLabel}
            </ButtonLink>
          ) : (
            <Button size="md" disabled className="flex-[1.4] px-3">
              Download QR codes
            </Button>
          )}
        </div>
      ) : null}
    </Card>
  );
}

function BarCopy({ text, label }: { text: string; label: string }) {
  const { done, copy } = useCopied();
  return (
    <button type="button" onClick={() => copy(text)} className="flex h-[38px] items-center gap-2 rounded-sm bg-white/12 px-3 vx-body-md-medium hover:bg-white/20">
      <Icon name={done ? "check" : "copy"} size={18} />
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </button>
  );
}

function Checkbox({ label, checked, mixed, onChange }: { label: string; checked: boolean; mixed?: boolean; onChange: () => void }) {
  return (
    <label className="grid size-10 shrink-0 cursor-pointer place-items-center">
      <input type="checkbox" aria-label={label} checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        aria-hidden
        className={cx(
          "grid size-5 place-items-center rounded-[6px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus",
          checked || mixed ? "bg-primary text-on-primary" : "border border-border-strong bg-bg",
        )}
      >
        {checked ? <Icon name="check" size={14} /> : mixed ? <span className="h-0.5 w-2.5 rounded-[1px] bg-on-primary" /> : null}
      </span>
    </label>
  );
}

function SelectDot({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cx("grid size-6 shrink-0 place-items-center rounded-full md:hidden", on ? "bg-primary text-on-primary" : "border border-border-strong")}>
      {on ? <Icon name="check" size={14} /> : null}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------
// Embed

function EmbedCard({ site, slug, published, categories, allLabel }: { site: string; slug: string; published: boolean; categories: ShareData["categories"]; allLabel: string }) {
  const [category, setCategory] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const query = [category && `c=${category}`, `theme=${theme}`].filter(Boolean).join("&");
  const script = `<script src="${site}/votex.js" data-event="${slug}"${category ? ` data-category="${category}"` : ""} data-theme="${theme}" async></script>`;
  const iframe = `<iframe src="${site}/embed/${slug}?${query}" title="Vote" width="100%" height="760" style="border:0" loading="lazy" allow="payment"></iframe>`;
  const shortcode = `[votex event="${slug}"${category ? ` category="${category}"` : ""}]`;

  return (
    <Card title="Embed on your website" line="Voters vote on your site. Payment stays secure.">
      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] lg:gap-8">
        <div className="flex flex-col gap-5">
          <label className="flex flex-col gap-1.5">
            <span className="vx-body-md-medium text-fg">Show</span>
            <span className="relative flex">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-[52px] w-full appearance-none rounded-md border border-border-strong bg-bg pr-11 pl-4 vx-body-lg text-fg outline-none focus-visible:border-2 focus-visible:border-focus"
              >
                <option value="">{allLabel}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <Icon name="chevron-right" size={20} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 rotate-90 text-muted" />
            </span>
          </label>

          <div className="flex flex-col gap-1.5">
            <span id="embed-theme" className="vx-body-md-medium text-fg">
              Look
            </span>
            <div role="radiogroup" aria-labelledby="embed-theme" className="grid grid-cols-2 gap-2">
              {(["light", "dark"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={theme === t}
                  onClick={() => setTheme(t)}
                  className={cx("vx-press flex h-[52px] items-center gap-2.5 rounded-md px-4 vx-body-md-medium", theme === t ? "border-2 border-focus text-fg" : "border border-border-strong text-fg hover:bg-subtle")}
                >
                  <span aria-hidden className={cx("size-5 rounded-full border border-border-strong", t === "light" ? "bg-white" : "bg-[#09090b]")} />
                  {t === "light" ? "Light" : "Dark"}
                </button>
              ))}
            </div>
          </div>

          {published ? (
            <a href={`/embed/${slug}?${query}`} target="_blank" rel="noopener" className="flex items-center gap-1.5 self-start vx-body-md-strong text-fg underline-offset-4 hover:underline">
              See how it looks
              <Icon name="external" size={16} />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Snippet title="Paste this where voting should show" code={script} published={published} copyLabel="Copy code" />
          <Snippet title="Site does not allow scripts? Use this instead" code={iframe} published={published} copyLabel="Copy" quiet />
          <div className="flex flex-col gap-3 rounded-md border border-border p-4">
            <div className="flex flex-col gap-1">
              <span className="vx-body-md-strong text-fg">WordPress</span>
              <p className="vx-body-md text-muted">Install the Votex plugin, then add the Votex voting block or paste this shortcode.</p>
            </div>
            <div className="flex items-center gap-2 rounded-sm bg-subtle py-1 pr-1 pl-3">
              <code className="min-w-0 flex-1 truncate vx-body-md text-fg">{shortcode}</code>
              <CopyIcon text={shortcode} label="Copy shortcode" disabled={!published} />
            </div>
            <a href="/downloads/votex-wordpress.zip" download className={cx(buttonClass({ variant: "secondary", size: "md" }), "self-start")}>
              <Icon name="download" size={18} />
              Download plugin
            </a>
          </div>
        </div>
      </div>
    </Card>
  );
}

function Snippet({ title, code, published, copyLabel, quiet }: { title: string; code: string; published: boolean; copyLabel: string; quiet?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <p className={cx("flex-1", quiet ? "vx-body-md text-muted" : "vx-body-md-medium text-fg")}>{title}</p>
        {quiet ? null : <CopyButton text={code} label={copyLabel} disabled={!published} className="max-md:hidden" />}
        {quiet ? <CopyIcon text={code} label="Copy the frame code" disabled={!published} /> : null}
      </div>
      <pre className={cx("overflow-x-auto rounded-md bg-subtle p-4 font-mono text-[13px] leading-[1.6] break-all whitespace-pre-wrap text-fg", !published && "opacity-60")}>
        <code>{code}</code>
      </pre>
      {quiet ? null : <CopyButton text={code} label={copyLabel} disabled={!published} className="md:hidden" />}
    </div>
  );
}

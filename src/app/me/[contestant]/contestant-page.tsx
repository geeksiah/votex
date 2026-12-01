"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { EventLogo } from "@/components/ui/badges";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import type { Portal } from "@/lib/contestant-portal";

const num = (n: number) => n.toLocaleString("en-GB");
const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
};

export function ContestantPage({ p, statusLine, voteUrl }: { p: Portal; statusLine: string; voteUrl: string }) {
  const [catId, setCatId] = useState(p.categories[0]?.id ?? "");
  const [copied, setCopied] = useState<string | null>(null);
  const cat = p.categories.find((c) => c.id === catId) ?? p.categories[0];
  const displayUrl = voteUrl.replace(/^https?:\/\//, "");
  const shareText = `Vote for ${p.name}${cat ? ` in ${cat.name}` : ""} at ${p.event.name}. Code ${p.code}. ${voteUrl}${p.event.ussdDial ? ` No data? Dial ${p.event.ussdDial} and enter ${p.code}.` : ""}`;
  const style = p.event.accent ? ({ "--vx-color-accent": p.event.accent } as React.CSSProperties) : undefined;

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${what} copied`);
    } catch {
      setCopied("Could not copy. Press and hold to copy instead.");
    }
  };

  const stats: [string, string][] = cat
    ? [
        ...(cat.votes !== null ? ([[num(cat.votes), "votes"], [`+${num(cat.today ?? 0)}`, "today"]] as [string, string][]) : []),
        ...(cat.rank !== null ? ([[ordinal(cat.rank), `of ${cat.of}`]] as [string, string][]) : []),
      ]
    : [];

  const ways: [string, string, string][] = [
    [displayUrl, "Your link", voteUrl],
    [p.code, "Your voting code", p.code],
    ...(p.event.ussdDial ? ([[`${p.event.ussdDial} then ${p.code}`, "No data? Dial (USSD)", p.event.ussdDial]] as [string, string, string][]) : []),
  ];

  return (
    <div style={style} className="flex min-h-dvh flex-col bg-bg lg:flex-row">
      {/* Photo with name */}
      <section className="relative h-[420px] shrink-0 overflow-hidden bg-subtle lg:sticky lg:top-0 lg:h-dvh lg:w-[44%]">
        {p.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- contestant photo from Storage
          <img src={p.photoUrl} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <div className="absolute inset-0 bg-accent" />
        )}
        <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/75" />
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-6 text-white lg:p-12">
          <span className="flex items-center gap-2">
            <EventLogo name={p.event.name} size={32} src={p.event.logoUrl} accent={p.event.accent} className="!size-6 !rounded-[6px] !text-[10px]" />
            <span className="vx-caption-medium">{p.event.name}</span>
          </span>
          <h1 className="vx-heading-xl lg:text-[44px] lg:leading-[1.1]">{p.name}</h1>
          <p className="vx-body-md text-white/85">
            {p.categories.map((c) => c.name).join(", ")} · Code {p.code}
          </p>
        </div>
      </section>

      {/* Details */}
      <main className="flex flex-1 flex-col gap-6 px-6 pt-6 pb-16 lg:max-w-[640px] lg:px-16 lg:pt-16">
        <div className="flex items-center gap-3">
          <p className="flex-1 vx-body-md text-muted">{statusLine}</p>
          <form action="/sign-out" method="post">
            <button type="submit" className="vx-press rounded-sm px-1 py-2 vx-body-md-strong text-fg hover:underline">
              Sign out
            </button>
          </form>
        </div>

        {p.categories.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto">
            {p.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === cat?.id}
                onClick={() => setCatId(c.id)}
                className={cx("vx-press h-10 shrink-0 rounded-full px-4 vx-body-md-medium", c.id === cat?.id ? "bg-primary text-on-primary" : "border border-border-strong text-fg")}
              >
                {c.name}
              </button>
            ))}
          </div>
        ) : null}

        {stats.length ? (
          <dl className="grid grid-cols-3 gap-4">
            {stats.map(([v, l]) => (
              <div key={l} className="flex flex-col gap-0.5">
                <dt className="sr-only">{l}</dt>
                <dd className="vx-heading-md text-fg tabular">{v}</dd>
                <span className="vx-caption text-muted">{l}</span>
              </div>
            ))}
          </dl>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" className={cx(buttonClass({ size: "md" }), "flex-1 lg:flex-none")}>
            Share to WhatsApp
          </a>
          {p.shareCards ? (
            <Link href={`/me/${p.id}/cards`} className={cx(buttonClass({ size: "md", variant: "secondary" }), "max-lg:hidden")}>
              Download share cards
            </Link>
          ) : null}
          <button type="button" onClick={() => copy(voteUrl, "Link")} className={cx(buttonClass({ size: "md", variant: "secondary" }), "flex-1 lg:flex-none")}>
            Copy link
          </button>
        </div>
        {p.shareCards ? (
          <Link href={`/me/${p.id}/cards`} className={cx(buttonClass({ size: "md", variant: "secondary", block: true }), "-mt-3 lg:hidden")}>
            <Icon name="download" size={18} />
            Share cards for your status
          </Link>
        ) : null}

        <section className="flex flex-col">
          <h2 className="pb-2 vx-body-lg-strong text-fg">How fans vote for you</h2>
          {ways.map(([v, l, raw]) => (
            <div key={l} className="flex items-center gap-3 border-b border-border py-3.5">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate vx-body-md-strong text-fg">{v}</span>
                <span className="vx-caption text-muted">{l}</span>
              </span>
              <button type="button" onClick={() => copy(raw, l.startsWith("No data") ? "USSD code" : l.replace(/^Your /, "").replace(/^./, (c) => c.toUpperCase()))} className="vx-press rounded-sm px-2 py-2 vx-body-md-strong text-fg hover:bg-subtle">
                Copy
              </button>
            </div>
          ))}
          <p className="pt-3 vx-caption text-muted">Fans can also open {p.event.name}, tap &ldquo;Vote by code&rdquo; and enter {p.code}.</p>
        </section>

        {copied ? (
          <div className="pointer-events-none fixed inset-x-4 bottom-6 z-50 flex justify-center">
            <Toast type="success" message={copied} className="vx-anim-rise shadow-sheet" />
          </div>
        ) : null}
      </main>
    </div>
  );
}

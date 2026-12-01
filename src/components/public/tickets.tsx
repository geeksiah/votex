"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import { cx } from "@/lib/cx";
import { formatMoney } from "@/lib/money";

// Figma B8 · Tickets. Choose tickets → your details (and how to pay) → Paystack → your tickets.
// Phones: one step per screen, action pinned at the bottom. Desktop: the same card beside the event.

export type ShopType = {
  id: string;
  name: string;
  description: string | null;
  priceMinor: number;
  left: number;
  maxPerOrder: number;
  votesIncluded: number;
  showRemaining: boolean;
  state: "on_sale" | "sold_out" | "not_yet" | "ended";
  opensLabel: string | null;
};

type Props = {
  eventId: string;
  slug: string;
  currency: string;
  subtitle: string;
  types: ShopType[];
  channel?: "web" | "embed";
  /** Desktop shows the shop as a card beside the event; phones as a page. */
  variant?: "page" | "card";
  backHref?: string;
};

export function TicketShop({ eventId, currency, subtitle, types, channel = "web", variant = "page" }: Props) {
  const [qty, setQty] = useState<Record<string, number>>(() => {
    const first = types.find((t) => t.state === "on_sale");
    return first && types.filter((t) => t.state === "on_sale").length === 1 ? { [first.id]: 1 } : {};
  });
  const [step, setStep] = useState<"choose" | "details">("choose");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [method, setMethod] = useState<"mobile_money" | "card">("mobile_money");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (m: number) => formatMoney({ minor: m, currency });
  const count = Object.values(qty).reduce((a, b) => a + b, 0);
  const total = types.reduce((a, t) => a + t.priceMinor * (qty[t.id] ?? 0), 0);
  const summary = types
    .filter((t) => qty[t.id])
    .map((t) => `${qty[t.id]} × ${t.name}`)
    .join(", ");
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);

  async function buy() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tickets/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          items: Object.entries(qty)
            .filter(([, q]) => q > 0)
            .map(([type, quantity]) => ({ type, quantity })),
          name,
          phone,
          email,
          method: total > 0 ? method : null,
          channel,
        }),
      });
      const b = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !b.url) throw new Error(b.error ?? "Try again");
      if (channel === "embed" && /^https?:/.test(b.url)) window.open(b.url, "_top");
      else window.location.href = b.url;
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "Try again");
    }
  }

  const card = variant === "card";

  if (step === "details")
    return (
      <form
        className={cx("vx-anim-rise flex flex-1 flex-col", card && "rounded-lg border border-border p-6")}
        onSubmit={(e) => {
          e.preventDefault();
          void buy();
        }}
      >
        <button type="button" onClick={() => setStep("choose")} className="-ml-2 mb-3 flex h-10 items-center gap-1 self-start rounded-sm px-2 vx-body-md-medium text-fg hover:bg-subtle">
          <Icon name="chevron-left" size={20} />
          Tickets
        </button>
        <h1 className={card ? "vx-heading-lg text-fg" : "vx-heading-xl text-fg"}>Your details</h1>
        <p className="mt-1 vx-body-md text-muted">
          {summary} · {total ? money(total) : "Free"}
        </p>
        <div className="mt-6 flex flex-col gap-4">
          <TextField label="Full name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" valueSize="md" maxLength={80} required autoFocus />
          <TextField label="Phone number" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" inputMode="tel" valueSize="md" placeholder="024 551 2290" />
          <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" valueSize="md" required helper="We send your tickets here." error={email && !emailOk ? "Enter a full email address" : undefined} />
        </div>
        {total > 0 ? (
          <fieldset className="mt-6 flex flex-col gap-2">
            <legend className="mb-2 vx-body-md-medium text-fg">Pay with</legend>
            {(
              [
                ["mobile_money", "Mobile money", "MTN MoMo, Telecel Cash, AT Money", "phone"],
                ["card", "Card", "Visa, Mastercard", "card"],
              ] as const
            ).map(([v, label, line, icon]) => (
              <label key={v} className={cx("vx-press flex cursor-pointer items-center gap-3 rounded-md p-4", method === v ? "border-2 border-fg p-[15px]" : "border border-border")}>
                <input type="radio" name="method" value={v} checked={method === v} onChange={() => setMethod(v)} className="sr-only" />
                <Icon name={icon} size={22} className="shrink-0 text-fg" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="vx-body-md-strong text-fg">{label}</span>
                  <span className="vx-caption text-muted">{line}</span>
                </span>
                <span aria-hidden className={cx("grid size-5 shrink-0 place-items-center rounded-full", method === v ? "bg-fg" : "border-[1.5px] border-border-strong")}>
                  {method === v ? <span className="size-2 rounded-full bg-bg" /> : null}
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {error ? (
          <p role="alert" className="mt-4 vx-body-md-medium text-danger-fg">
            {error}
          </p>
        ) : null}
        <div className={cx("bottom-0 mt-auto bg-bg pt-6 pb-[max(12px,env(safe-area-inset-bottom))]", card ? "md:mt-6" : "sticky md:static md:mt-8")}>
          <Button type="submit" block busy={busy} disabled={!name.trim() || !emailOk}>
            {total ? `Pay ${money(total)}` : "Get free tickets"}
          </Button>
        </div>
      </form>
    );

  const onSale = types.some((t) => t.state === "on_sale");
  return (
    <div className={cx("flex flex-1 flex-col", card && "rounded-lg border border-border p-6")}>
      <h1 className={card ? "vx-heading-lg text-fg" : "vx-heading-xl text-fg"}>Get tickets</h1>
      {!card ? <p className="mt-1 vx-body-md text-muted">{subtitle}</p> : null}
      <ul className="mt-4 flex flex-col">
        {types.map((t) => {
          const n = qty[t.id] ?? 0;
          const off = t.state !== "on_sale";
          const note =
            t.state === "sold_out"
              ? "Sold out"
              : t.state === "not_yet"
                ? `On sale ${t.opensLabel ?? "soon"}`
                : t.state === "ended"
                  ? "Sales have closed"
                  : t.showRemaining && t.left <= 20
                    ? `${t.left} left`
                    : null;
          const line = [t.description, t.votesIncluded ? `includes ${new Intl.NumberFormat("en-GH").format(t.votesIncluded)} votes` : null].filter(Boolean).join(" · ");
          return (
            <li key={t.id} className="flex items-center gap-3 border-b border-border py-4 last:border-0">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cx("vx-body-md-strong", off ? "text-muted" : "text-fg")}>
                  {t.name} · {t.priceMinor ? money(t.priceMinor) : "Free"}
                </span>
                {line ? <span className="vx-caption text-muted">{line.charAt(0).toUpperCase() + line.slice(1)}</span> : null}
                {note ? <span className={cx("vx-caption-medium", t.state === "on_sale" ? "text-warning-fg" : "text-danger-fg")}>{note}</span> : null}
              </div>
              <Stepper
                value={n}
                max={off ? 0 : t.maxPerOrder}
                label={t.name}
                onChange={(v) => {
                  setError(null);
                  setQty((s) => ({ ...s, [t.id]: v }));
                }}
              />
            </li>
          );
        })}
      </ul>
      {!onSale ? <p className="mt-2 vx-body-md text-muted">No tickets on sale right now.</p> : null}
      <div className="mt-2 flex items-center justify-between py-3">
        <span className="vx-body-md text-muted">
          {count} {count === 1 ? "ticket" : "tickets"}
        </span>
        <span className="vx-heading-md text-fg tabular">{money(total)}</span>
      </div>
      <div className={cx("bottom-0 mt-auto bg-bg pt-4 pb-[max(12px,env(safe-area-inset-bottom))]", card ? "md:mt-2" : "sticky md:static md:mt-6")}>
        <Button block disabled={count === 0} onClick={() => setStep("details")}>
          {count ? `Continue · ${total ? money(total) : "Free"}` : "Choose tickets"}
        </Button>
      </div>
    </div>
  );
}

function Stepper({ value, max, label, onChange }: { value: number; max: number; label: string; onChange: (v: number) => void }) {
  const btn = "vx-press grid size-10 place-items-center rounded-sm border border-border-strong text-fg disabled:opacity-30";
  return (
    <div className="flex shrink-0 items-center gap-2" role="group" aria-label={`${label} tickets`}>
      <button type="button" className={btn} disabled={value <= 0} onClick={() => onChange(value - 1)} aria-label={`One less ${label}`}>
        <Icon name="minus" size={18} />
      </button>
      <span aria-live="polite" className={cx("w-6 text-center vx-body-lg-strong tabular", max === 0 ? "text-faint" : "text-fg")}>
        {value}
      </span>
      <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`One more ${label}`}>
        <Icon name="plus" size={18} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Your tickets (after payment)

export type IssuedTicket = { code: string; number: number; of: number; type: string; votesLeft: number; checkedInAt: string | null; qr: string };

export function TicketWallet({
  slug,
  eventName,
  when,
  buyer,
  tickets,
  status: initialStatus,
  reference,
  failureReason,
  hasVoting,
}: {
  slug: string;
  eventName: string;
  when: string;
  buyer: string;
  tickets: IssuedTicket[];
  status: "pending" | "paid" | "failed" | "abandoned" | "refunded";
  reference: string;
  failureReason: string | null;
  hasVoting: boolean;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [slow, setSlow] = useState(false);
  const [i, setI] = useState(0);
  const [copied, setCopied] = useState(false);

  // Confirming: poll until the payment lands, then reload to draw the tickets.
  useEffect(() => {
    if (status !== "pending") return;
    const started = Date.now();
    const t = setInterval(async () => {
      if (Date.now() - started > 60_000) setSlow(true);
      try {
        const r = await fetch(`/api/tickets/${reference}`, { cache: "no-store" });
        const b = (await r.json()) as { status?: typeof status };
        if (b.status && b.status !== "pending") {
          setStatus(b.status);
          if (b.status === "paid") window.location.reload();
        }
      } catch {
        // try again on the next tick
      }
    }, 2500);
    return () => clearInterval(t);
  }, [status, reference]);

  if (status === "pending")
    return (
      <div className="vx-anim-rise flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center">
        <span aria-hidden className="mb-3 grid size-16 place-items-center rounded-full bg-subtle text-fg">
          <Icon name="phone" size={28} />
        </span>
        <h1 className="vx-heading-lg text-fg">{slow ? "Still waiting for the payment" : "Confirming your payment"}</h1>
        <p className="max-w-[340px] vx-body-md text-muted">
          {slow ? "If you approved it, your tickets will show here and in your email. You can close this page." : "Approve the prompt on your phone if you paid with mobile money."}
        </p>
      </div>
    );

  if (status !== "paid")
    return (
      <div className="vx-anim-rise flex flex-1 flex-col">
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center">
          <span aria-hidden className="mb-3 grid size-16 place-items-center rounded-full bg-danger-bg text-danger-fg">
            <Icon name="alert" size={28} />
          </span>
          <h1 className="vx-heading-lg text-fg">{status === "refunded" ? "These tickets were refunded" : "Payment not completed"}</h1>
          <p className="max-w-[340px] vx-body-md text-muted">{status === "refunded" ? "They no longer work at the gate." : `${failureReason ? `${failureReason}. ` : ""}No money was taken, and the seats went back on sale.`}</p>
        </div>
        <div className="sticky bottom-0 bg-bg pt-4 pb-[max(12px,env(safe-area-inset-bottom))] md:static">
          <ButtonLink href={`/${slug}/tickets`} block>
            Try again
          </ButtonLink>
        </div>
      </div>
    );

  const t = tickets[Math.min(i, tickets.length - 1)];
  if (!t) return null;
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: `${eventName} tickets`, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      // closed the share sheet
    }
  };

  return (
    <div className="vx-anim-rise flex flex-1 flex-col">
      <h1 className="vx-heading-xl text-fg print:hidden">Your tickets</h1>
      <p className="mt-1 vx-body-md text-muted print:hidden">Show the code at the gate. We also emailed it to you.</p>
      <div className="mt-5 flex flex-col gap-6 print:mt-0">
        {tickets.map((x, n) => (
          <article key={x.code} className={cx("flex flex-col rounded-lg border border-border p-5 print:break-after-page", n !== i && "max-md:hidden print:flex")}>
            <p className="vx-body-md-strong text-fg">{eventName}</p>
            <p className="vx-caption text-muted">{when}</p>
            <div className="mx-auto mt-5 w-full max-w-[220px] rounded-md bg-white p-2 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: x.qr }} />
            <p className="mt-3 text-center text-[17px] font-semibold tracking-[0.1em] text-fg tabular">{x.code}</p>
            {x.checkedInAt ? <p className="mt-1 text-center vx-caption-medium text-success-fg">Checked in</p> : null}
            <dl className={cx("mt-5 grid gap-3 border-t border-border pt-4", tickets.some((y) => y.votesLeft > 0) ? "grid-cols-[1fr_1.2fr_0.8fr]" : "grid-cols-2")}>
              <div className="flex min-w-0 flex-col">
                <dt className="vx-caption text-muted">Name</dt>
                <dd className="truncate vx-body-md-medium text-fg">{buyer}</dd>
              </div>
              <div className="flex min-w-0 flex-col">
                <dt className="vx-caption text-muted">Ticket</dt>
                <dd className="vx-body-md-medium text-fg">
                  {x.type} · {x.number} of {x.of}
                </dd>
              </div>
              {tickets.some((y) => y.votesLeft > 0) ? (
                <div className="flex min-w-0 flex-col">
                  <dt className="vx-caption text-muted">Free votes</dt>
                  <dd className="truncate vx-body-md-medium text-fg tabular">{x.votesLeft || "—"}</dd>
                </div>
              ) : null}
            </dl>
          </article>
        ))}
      </div>
      {tickets.length > 1 ? (
        <div className="mt-4 flex items-center justify-center gap-3 md:hidden print:hidden">
          <button type="button" aria-label="Previous ticket" disabled={i === 0} onClick={() => setI(i - 1)} className="grid size-10 place-items-center rounded-sm text-fg disabled:opacity-30">
            <Icon name="chevron-left" size={20} />
          </button>
          <span className="flex gap-1.5" aria-label={`Ticket ${i + 1} of ${tickets.length}`}>
            {tickets.map((x, n) => (
              <span key={x.code} className={cx("h-1.5 rounded-full transition-all", n === i ? "w-5 bg-fg" : "w-1.5 bg-border-strong")} />
            ))}
          </span>
          <button type="button" aria-label="Next ticket" disabled={i === tickets.length - 1} onClick={() => setI(i + 1)} className="grid size-10 place-items-center rounded-sm text-fg disabled:opacity-30">
            <Icon name="chevron-right" size={20} />
          </button>
        </div>
      ) : null}
      {hasVoting && tickets.some((x) => x.votesLeft > 0) ? (
        <Link href={`/${slug}`} className="mt-5 flex items-center gap-3 rounded-md bg-subtle p-4 print:hidden">
          <Icon name="check" size={20} className="shrink-0 text-fg" />
          <span className="flex-1 vx-body-md text-fg">
            <span className="vx-body-md-strong">Your tickets include free votes.</span> Pick a contestant and choose &quot;Use ticket votes&quot;.
          </span>
          <Icon name="chevron-right" size={18} className="text-muted" />
        </Link>
      ) : null}
      <div className="sticky bottom-0 mt-auto flex flex-col items-center gap-1 bg-bg pt-6 pb-[max(12px,env(safe-area-inset-bottom))] md:static md:mt-8 print:hidden">
        <Button block onClick={() => window.print()}>
          Save tickets
        </Button>
        <button type="button" onClick={share} className="vx-press flex h-11 items-center rounded-sm px-3 vx-body-md-strong text-fg hover:bg-subtle">
          {copied ? "Link copied" : "Share tickets"}
        </button>
      </div>
    </div>
  );
}

/** Spend the free votes of a ticket on the contestant being viewed (A2, beside paying). */
export function TicketVotes({ categoryId, contestant, onDone }: { categoryId: string; contestant: { id: string; name: string }; onDone: (msg: string) => void }) {
  const [code, setCode] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const [n, setN] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const look = async () => {
    setBusy(true);
    setError(null);
    const r = await fetch(`/api/tickets/votes?code=${encodeURIComponent(code)}`, { cache: "no-store" });
    const b = (await r.json().catch(() => ({}))) as { votesLeft?: number; error?: string };
    setBusy(false);
    if (!r.ok || b.votesLeft === undefined) return setError(b.error ?? "Try again");
    if (!b.votesLeft) return setError("This ticket has no free votes left");
    setLeft(b.votesLeft);
    setN(b.votesLeft);
  };
  const spend = async () => {
    setBusy(true);
    setError(null);
    const r = await fetch("/api/tickets/votes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, categoryId, contestantId: contestant.id, votes: n }) });
    const b = (await r.json().catch(() => ({}))) as { votesLeft?: number; error?: string };
    setBusy(false);
    if (!r.ok) return setError(b.error ?? "Try again");
    onDone(`${n} ${n === 1 ? "vote" : "votes"} added for ${contestant.name}. ${b.votesLeft ? `${b.votesLeft} free votes left on your ticket.` : ""}`);
  };

  return (
    <div className="flex flex-col gap-4">
      {left === null ? (
        <>
          <TextField label="Ticket code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="TK-8F3A-91C2" autoCapitalize="characters" autoComplete="off" spellCheck={false} valueSize="md" error={error ?? undefined} autoFocus />
          <Button block busy={busy} disabled={code.replace(/[^0-9A-Z]/gi, "").length < 10} onClick={look}>
            Find my votes
          </Button>
        </>
      ) : (
        <>
          <p className="vx-body-md text-fg">
            This ticket has <span className="vx-body-md-strong">{left}</span> free {left === 1 ? "vote" : "votes"}. How many for {contestant.name}?
          </p>
          <div className="flex items-center justify-center gap-4">
            <Stepper value={n} max={left} label="votes" onChange={(v) => setN(Math.max(1, v))} />
          </div>
          {error ? (
            <p role="alert" className="vx-body-md-medium text-danger-fg">
              {error}
            </p>
          ) : null}
          <Button block busy={busy} onClick={spend}>
            Vote · {n} free {n === 1 ? "vote" : "votes"}
          </Button>
        </>
      )}
    </div>
  );
}

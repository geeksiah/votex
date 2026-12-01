"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CodeTag } from "@/components/ui/badges";
import { Button, buttonClass } from "@/components/ui/button";
import { ChoiceCard, Modal } from "@/components/ui/dialog";
import { Toast } from "@/components/ui/toast";
import { TicketVotes } from "./tickets";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";
import { formatMoney } from "@/lib/money";
import { Photo } from "./event-browser";

// A2 Contestant → A3 Pay. Phones: a full page with the action pinned at the bottom. Desktop: a 420 panel
// that slides in over the category. The price and total come from the database again on Pay, so what the
// voter sees here is never trusted.

type Props = {
  slug: string;
  currency: string;
  quickPicks: number[];
  defaultPick: number;
  category: { id: string; name: string; priceMinor: number };
  contestant: { id: string; name: string; code: string; photoUrl: string | null };
  blocked: { title: string; line: string } | null;
  closeHref: string;
  channel?: "web" | "embed";
  /** Tickets for this event include free votes: offer "Use ticket votes" beside paying. */
  ticketVotes?: boolean;
};

const MAX = 100_000;

export function VoteFlow(p: Props) {
  const router = useRouter();
  const picks = p.quickPicks.slice(0, 4);
  const [votes, setVotes] = useState(picks.includes(p.defaultPick) ? p.defaultPick : picks[Math.min(2, picks.length - 1)] ?? 1);
  const [custom, setCustom] = useState<string | null>(null);
  const [step, setStep] = useState<"pick" | "pay">("pick");
  const [method, setMethod] = useState<"mobile_money" | "card">("mobile_money");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Embed only: the browser blocked opening the payment page from the frame, so the voter taps through.
  const [handoff, setHandoff] = useState<string | null>(null);
  const customRef = useRef<HTMLInputElement>(null);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const customVotes = custom !== null ? Number(custom) : null;
  const n = custom !== null ? (Number.isInteger(customVotes) ? customVotes! : 0) : votes;
  const customProblem = custom !== null ? (!custom ? "Enter how many votes" : !Number.isInteger(customVotes) || customVotes! < 1 ? "Enter a whole number" : customVotes! > MAX ? "100,000 votes at most" : null) : null;
  const total = formatMoney({ minor: p.category.priceMinor * Math.max(n, 0), currency: p.currency });
  const each = formatMoney({ minor: p.category.priceMinor, currency: p.currency });

  useEffect(() => {
    if (custom !== null) customRef.current?.focus();
  }, [custom === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape closes the desktop panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && router.push(p.closeHref, { scroll: false });
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router, p.closeHref]);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/votes/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId: p.category.id, contestantId: p.contestant.id, votes: n, method, channel: p.channel ?? "web" }),
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !body.url) throw new Error(body.error ?? "Try again");
      if (p.channel === "embed")
        leaveFrame(body.url, () => {
          setBusy(false);
          setHandoff(body.url!);
        });
      else window.location.href = body.url;
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "No connection. Check your internet and try again.");
    }
  }

  const head = (
    <div className="flex items-center gap-2 lg:h-14">
      {step === "pay" ? (
        <button
          type="button"
          onClick={() => {
            setStep("pick");
            setHandoff(null);
          }}
          aria-label="Back"
          className="vx-press -ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle"
        >
          <Icon name="chevron-left" size={22} />
        </button>
      ) : null}
      <span className="flex-1 vx-body-md-strong text-fg max-lg:hidden">{step === "pay" ? "Pay" : "Vote"}</span>
      <Link href={p.closeHref} scroll={false} aria-label="Close" className="vx-press -mr-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle max-lg:hidden">
        <Icon name="close" size={22} />
      </Link>
    </div>
  );

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {head}
      {step === "pick" ? (
        <div key="pick" className="vx-anim-rise flex flex-1 flex-col">
          <Photo name={p.contestant.name} src={p.contestant.photoUrl} className="max-h-[52dvh] lg:max-h-[300px] lg:aspect-[3/2]" />
          <div className="mt-5 flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h1 className="vx-heading-lg text-fg">{p.contestant.name}</h1>
              <p className="vx-body-md text-muted">{p.category.name}</p>
            </div>
            <CodeTag code={p.contestant.code} />
          </div>
          {p.blocked ? (
            <div className="mt-6 flex items-start gap-3 rounded-md bg-subtle p-4" role="status">
              <Icon name="alert" size={20} className="mt-px shrink-0 text-muted" />
              <div className="flex flex-col gap-0.5">
                <p className="vx-body-md-strong text-fg">{p.blocked.title}</p>
                <p className="vx-caption text-muted">{p.blocked.line}</p>
              </div>
            </div>
          ) : (
            <div className="mt-6 flex flex-col gap-2.5">
              <p className="vx-caption text-muted">Votes · {each} each</p>
              <div role="radiogroup" aria-label="How many votes" className="grid grid-cols-5 gap-2">
                {picks.map((v) => (
                  <PickButton
                    key={v}
                    on={custom === null && votes === v}
                    onClick={() => {
                      setCustom(null);
                      setVotes(v);
                    }}
                  >
                    {new Intl.NumberFormat("en-GH").format(v)}
                  </PickButton>
                ))}
                <PickButton on={custom !== null} onClick={() => setCustom(custom ?? "")}>
                  Custom
                </PickButton>
              </div>
              {custom !== null ? (
                <label className="vx-anim-rise mt-1 flex flex-col gap-1.5">
                  <span className="sr-only">Number of votes</span>
                  <input
                    ref={customRef}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={custom}
                    onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="How many votes?"
                    aria-invalid={!!customProblem && custom.length > 0}
                    className="h-14 rounded-md border-2 border-focus bg-bg px-4 text-[20px] text-fg tabular outline-none placeholder:text-faint"
                  />
                  {customProblem && custom.length > 0 ? <span className="vx-caption text-danger-fg">{customProblem}</span> : null}
                </label>
              ) : null}
            </div>
          )}
        </div>
      ) : (
        <div key="pay" className="vx-anim-rise flex flex-1 flex-col">
          <h1 className="vx-heading-xl text-fg lg:vx-heading-lg">Pay {total}</h1>
          <div className="mt-5 flex items-center gap-3 rounded-md bg-subtle p-3">
            <Photo name={p.contestant.name} src={p.contestant.photoUrl} size="thumb" />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate vx-body-md-strong text-fg">{p.contestant.name}</span>
              <span className="truncate vx-caption text-muted">{p.category.name}</span>
            </div>
            <div className="flex flex-col items-end">
              <span className="vx-body-md-strong text-fg tabular">{total}</span>
              <span className="vx-caption text-muted tabular">
                {new Intl.NumberFormat("en-GH").format(n)} {n === 1 ? "vote" : "votes"}
              </span>
            </div>
          </div>
          <p className="mt-6 mb-2.5 vx-body-md-medium text-fg">Choose how to pay</p>
          <div role="radiogroup" aria-label="Choose how to pay" className="flex flex-col gap-3">
            <ChoiceCard name="method" value="mobile_money" checked={method === "mobile_money"} onChange={() => setMethod("mobile_money")} label="Mobile money" detail="MTN MoMo, Telecel Cash, AT Money" />
            <ChoiceCard name="method" value="card" checked={method === "card"} onChange={() => setMethod("card")} label="Card" detail="Visa, Mastercard" />
          </div>
          <p className="mt-3 flex items-center gap-1.5 vx-caption text-muted">
            <Icon name="lock" size={14} />
            You will finish paying on Paystack&apos;s secure page.
          </p>
        </div>
      )}

      {done ? <Toast type="success" message={done} className="vx-anim-rise mt-4" /> : null}
      {ticketOpen ? (
        <Modal title="Use ticket votes" description="Free votes come with some tickets. Enter the code printed under the QR." onClose={() => setTicketOpen(false)}>
          <TicketVotes
            categoryId={p.category.id}
            contestant={p.contestant}
            onDone={(msg) => {
              setTicketOpen(false);
              setDone(msg);
              router.refresh();
            }}
          />
        </Modal>
      ) : null}
      {error ? (
        <p role="alert" className="vx-anim-rise mt-4 rounded-md bg-danger-bg px-4 py-3 vx-body-md-medium text-danger-fg">
          {error}
        </p>
      ) : null}

      {!p.blocked ? (
        <div className="sticky bottom-0 -mx-5 mt-6 border-t border-border bg-bg/95 px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] backdrop-blur lg:static lg:mx-0 lg:mt-auto lg:border-0 lg:bg-transparent lg:px-0 lg:pt-6 lg:pb-0">
          {step === "pick" ? (
            <>
              <div className="mb-3 flex items-center justify-between max-lg:hidden">
                <span className="vx-body-md text-muted">Total</span>
                <span className="vx-heading-md text-fg tabular">{total}</span>
              </div>
              <Button block disabled={!!customProblem || n < 1} onClick={() => setStep("pay")}>
                Vote · {total}
              </Button>
              {p.ticketVotes ? (
                <button type="button" onClick={() => setTicketOpen(true)} className="vx-press mt-1 flex h-11 w-full items-center justify-center rounded-sm vx-body-md-strong text-fg hover:bg-subtle">
                  Use ticket votes
                </button>
              ) : null}
            </>
          ) : handoff ? (
            <a href={handoff} target="_top" className={buttonClass({ block: true })}>
              Continue to payment
            </a>
          ) : (
            <Button block busy={busy} onClick={pay}>
              Pay {total}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Embed: the payment page opens in the host page's window, not inside the frame. If the browser blocks
 * that (no recent tap, strict settings), `blocked` runs so the voter can continue with one more tap.
 */
function leaveFrame(url: string, blocked: () => void) {
  if (window.top === window.self) {
    window.location.href = url;
    return;
  }
  try {
    window.top!.location.href = url;
  } catch {
    return blocked();
  }
  // Some browsers refuse without throwing; if this page is still showing after a moment, offer the link.
  setTimeout(() => document.visibilityState === "visible" && blocked(), 2500);
}

function PickButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cx(
        "vx-press h-[52px] min-w-0 rounded-md px-1 vx-body-md-medium tabular",
        on ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-subtle",
      )}
    >
      {children}
    </button>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Photo } from "@/components/public/event-browser";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { formatMoney } from "@/lib/money";
import { dateTime } from "@/lib/when";

export type ReceiptOrder = {
  reference: string;
  status: "pending" | "paid" | "failed" | "abandoned";
  votes: number;
  amountMinor: number;
  currency: string;
  paidWith: string | null;
  paidAt: string | null;
  failureReason: string | null;
  contestant: { name: string; code: string; photoUrl: string | null };
  categoryId: string;
  categoryName: string;
};

// Polls every 2.5 s for up to a minute, then shows "Still confirming" with Check again (late MoMo approvals
// still land: the server re-checks Paystack each time, and the webhook credits whenever it arrives).
export function Receipt({ slug, showResults, order: initial }: { slug: string; showResults: boolean; order: ReceiptOrder }) {
  const [o, setO] = useState(initial);
  const [slow, setSlow] = useState(false);
  const [checking, setChecking] = useState(false);
  const [offline, setOffline] = useState(false);
  const started = useRef(Date.now());

  const poll = useCallback(
    async (check = false) => {
      try {
        const res = await fetch(`/api/votes/${o.reference}${check ? "?check=1" : ""}`, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const b = (await res.json()) as Partial<ReceiptOrder>;
        setOffline(false);
        setO((prev) => ({ ...prev, ...b }));
      } catch {
        setOffline(true);
      }
    },
    [o.reference],
  );

  useEffect(() => {
    if (o.status !== "pending") return;
    const t = setInterval(() => {
      if (Date.now() - started.current > 60_000) setSlow(true);
      void poll();
    }, 2500);
    return () => clearInterval(t);
  }, [o.status, poll]);

  const money = formatMoney({ minor: o.amountMinor, currency: o.currency });
  const again = `/${slug}/v/${o.contestant.code}?c=${o.categoryId}`;
  const first = o.contestant.name.split(" ")[0];

  if (o.status === "paid") {
    return (
      <div className="flex flex-1 flex-col">
        <div className="flex flex-col items-center text-center">
          <div className="relative">
            <Photo name={o.contestant.name} src={o.contestant.photoUrl} size="round" className="vx-anim-rise" />
            <span className="vx-anim-pop absolute -right-1 -bottom-1 grid size-9 place-items-center rounded-full border-[3px] border-bg bg-success-fg text-white" style={{ animationDelay: "180ms" }}>
              <Icon name="check" size={18} />
            </span>
          </div>
          <h1 className="vx-anim-rise mt-6 vx-heading-xl text-fg" style={{ animationDelay: "120ms" }}>
            {new Intl.NumberFormat("en-GH").format(o.votes)} {o.votes === 1 ? "vote" : "votes"} added
          </h1>
          <p className="mt-2 vx-body-lg text-muted">
            for {o.contestant.name} · {o.contestant.code}
          </p>
        </div>
        <dl className="vx-anim-rise mt-8 flex flex-col rounded-md border border-border px-5" style={{ animationDelay: "200ms" }}>
          <Line k="Reference" v={o.reference} />
          <Line k="Amount" v={money} />
          {o.paidWith ? <Line k="Paid with" v={o.paidWith} /> : null}
          {o.paidAt ? <Line k="Date" v={dateTime(o.paidAt)} /> : null}
        </dl>
        <p className="mt-3 text-center vx-caption text-muted">Keep the reference to check your votes later.</p>
        <Actions>
          <ButtonLink href={again} block>
            Vote again for {first}
          </ButtonLink>
          <div className="flex justify-center gap-8">
            <Link href={`/${slug}`} className="py-2 vx-body-md-medium text-fg underline-offset-4 hover:underline">
              All categories
            </Link>
            {showResults ? (
              <Link href={`/${slug}/results`} className="py-2 vx-body-md-medium text-fg underline-offset-4 hover:underline">
                Results
              </Link>
            ) : null}
          </div>
        </Actions>
      </div>
    );
  }

  if (o.status === "failed" || o.status === "abandoned") {
    const cancelled = o.status === "abandoned" || /abandon|cancel/i.test(o.failureReason ?? "");
    return (
      <div className="vx-anim-rise flex flex-1 flex-col items-center pt-6 text-center">
        <span aria-hidden className="grid size-16 place-items-center rounded-full bg-danger-bg text-danger-fg">
          <Icon name={cancelled ? "close" : "alert"} size={28} />
        </span>
        <h1 className="mt-6 vx-heading-xl text-fg">{cancelled ? "Payment cancelled" : "Payment declined"}</h1>
        <p className="mt-2 max-w-[340px] vx-body-lg text-muted">No money was taken. Your votes were not added.</p>
        {!cancelled && o.failureReason ? <p className="mt-2 vx-caption text-muted">{plainReason(o.failureReason)}</p> : null}
        <Actions>
          <ButtonLink href={again} block>
            Try again
          </ButtonLink>
          <Link href={`/${slug}`} className="py-2 text-center vx-body-md-medium text-fg underline-offset-4 hover:underline">
            All categories
          </Link>
        </Actions>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center pt-10 text-center" aria-live="polite">
      {slow ? (
        <span aria-hidden className="vx-anim-pop grid size-16 place-items-center rounded-full bg-warning-bg text-warning-fg">
          <Icon name="phone" size={28} />
        </span>
      ) : (
        <span aria-hidden className="size-16 rounded-full border-4 border-subtle border-t-fg" style={{ animation: "vx-spin 0.9s linear infinite" }} />
      )}
      <h1 className="mt-6 vx-heading-lg text-fg">{slow ? "Still confirming" : "Confirming your payment"}</h1>
      <p className="mt-2 max-w-[340px] vx-body-md text-muted">
        {offline
          ? "No connection. We will keep checking when you are back online."
          : slow
            ? "If you approved on your phone, your votes will show here soon. You can close this page; your votes still count."
            : "This takes a few seconds. Keep this page open."}
      </p>
      <p className="mt-4 vx-caption text-muted tabular">Reference {o.reference}</p>
      <Actions>
        <Button
          variant={slow ? "primary" : "quiet"}
          block
          busy={checking}
          onClick={async () => {
            setChecking(true);
            await poll(true);
            setChecking(false);
          }}
        >
          Check again
        </Button>
      </Actions>
    </div>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-4 last:border-0">
      <dt className="vx-body-md text-muted">{k}</dt>
      <dd className="text-right vx-body-md-strong text-fg tabular">{v}</dd>
    </div>
  );
}

function Actions({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-5 mt-auto flex w-[calc(100%+40px)] flex-col gap-2 border-t border-border bg-bg/95 px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] backdrop-blur md:static md:mx-0 md:mt-10 md:w-full md:border-0 md:px-0">
      {children}
    </div>
  );
}

function plainReason(r: string): string {
  if (/insufficient/i.test(r)) return "There was not enough money in the account.";
  if (/timeout|timed out|expired/i.test(r)) return "The payment request timed out.";
  if (/declin/i.test(r)) return "Your bank or network declined it.";
  return "The payment did not go through.";
}

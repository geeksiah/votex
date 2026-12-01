"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { reviewFlag } from "./flag-actions";

// O19 · "Needs a look": open fraud flags beside the detail of the chosen one. Flags never stop voting;
// the organiser marks them fine, holds the paid votes (off the results until released) or refunds
// single payments from Transactions.

export type Flag = {
  id: string;
  kind: string;
  level: "high" | "medium" | "low";
  status: "open" | "fine" | "held" | "released";
  title: string;
  summary: string;
  time: string;
  facts: [string, string][];
  canHold: boolean;
  heldVotes: number;
  reviewed: string | null;
  transactionsHref: string | null;
};

export function FlagsPanel({ eventId, flags }: { eventId: string; flags: Flag[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState(flags[0]?.id ?? null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const f = flags.find((x) => x.id === picked) ?? flags[0];
  if (!f) return null;
  const open = flags.filter((x) => x.status === "open" || x.status === "held");

  const act = (action: "fine" | "hold" | "release") =>
    start(async () => {
      const r = await reviewFlag(eventId, f.id, action);
      if (r.error) setToast({ type: "error", text: r.error });
      else {
        setToast({ type: "success", text: action === "hold" ? "Votes held. They are off the results until you release them." : action === "release" ? "Votes released back to the results." : "Marked as fine." });
        router.refresh();
      }
    });

  return (
    <section aria-label="Needs a look" className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
      <div className="flex flex-col rounded-lg border border-border bg-bg p-2 lg:w-[380px] lg:shrink-0">
        <p className="px-3 pt-3 pb-2 vx-body-lg-strong text-fg">{open.length ? `Needs a look · ${open.length}` : "Flags"}</p>
        <ul className="flex flex-col">
          {flags.map((x) => (
            <li key={x.id}>
              <button
                type="button"
                onClick={() => setPicked(x.id)}
                aria-current={x.id === f.id ? "true" : undefined}
                className={cx("flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition-colors", x.id === f.id ? "bg-subtle" : "hover:bg-subtle/60")}
              >
                <Icon
                  name="alert"
                  size={20}
                  className={cx("mt-0.5 shrink-0", x.status !== "open" && x.status !== "held" ? "text-faint" : x.level === "high" ? "text-danger-fg" : x.level === "medium" ? "text-warning-fg" : "text-muted")}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="vx-body-md-strong text-fg">{x.title}</span>
                  <span className="vx-caption text-muted">{x.summary}</span>
                  {x.status !== "open" ? <span className="vx-caption-medium text-muted">{x.status === "held" ? "Votes held" : x.status === "released" ? "Released" : "Marked fine"}</span> : null}
                </span>
                <span className="shrink-0 vx-caption text-muted tabular">{x.time}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-4 rounded-lg border border-border bg-bg p-5 md:p-6">
        <div className="flex items-center gap-3">
          <h2 className="flex-1 vx-heading-md text-fg md:vx-heading-lg">{f.title}</h2>
          <Level level={f.level} />
        </div>
        <p className="vx-body-md text-fg">{f.summary}.</p>
        <dl className="flex flex-col">
          {f.facts.map(([k, v]) => (
            <div key={k} className="flex items-start gap-4 border-b border-border py-3 last:border-0">
              <dt className="vx-body-md-strong text-fg">{k}</dt>
              <dd className="min-w-0 flex-1 text-right vx-body-md text-fg">{v}</dd>
            </div>
          ))}
        </dl>
        {f.status === "held" ? (
          <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4">
            <Icon name="pause" size={20} className="mt-px shrink-0 text-warning-fg" />
            <p className="vx-body-md text-fg">
              <span className="vx-body-md-strong">{f.heldVotes.toLocaleString("en-GB")} votes are held</span> and off the results. Refund payments that are not genuine, then release the rest.
            </p>
          </div>
        ) : f.status === "open" ? (
          <div className="flex items-start gap-3 rounded-md bg-info-bg p-4">
            <Icon name="alert" size={20} className="mt-px shrink-0 text-info-fg" />
            <div className="flex flex-col gap-0.5">
              <p className="vx-body-md-strong text-fg">These votes still count while you decide</p>
              <p className="vx-caption text-fg">{f.canHold ? "Hold them to keep them off the live results until you review. Refund if the payments are not genuine." : "Check it, then mark it as fine."}</p>
            </div>
          </div>
        ) : (
          <p className="vx-caption text-muted">{f.reviewed}</p>
        )}
        {toast ? <Toast type={toast.type} message={toast.text} /> : null}
        {f.status === "open" || f.status === "held" ? (
          <div className="flex flex-wrap items-center gap-2">
            {f.status === "open" && f.canHold ? (
              <Button variant="secondary" size="md" busy={pending} onClick={() => act("hold")}>
                Hold these votes
              </Button>
            ) : null}
            {f.status === "held" ? (
              <Button variant="secondary" size="md" busy={pending} onClick={() => act("release")}>
                Release votes
              </Button>
            ) : null}
            {f.transactionsHref ? (
              <Link href={f.transactionsHref} className={buttonClass({ variant: "quiet", size: "md" })}>
                Refund
              </Link>
            ) : null}
            <span className="flex-1" />
            {f.status === "open" ? (
              <Button size="md" busy={pending} onClick={() => act("fine")}>
                Mark as fine
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Level({ level }: { level: Flag["level"] }) {
  const [cls, label] = level === "high" ? ["bg-danger-bg text-danger-fg", "High"] : level === "medium" ? ["bg-warning-bg text-warning-fg", "Medium"] : ["bg-info-bg text-info-fg", "Low"];
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-caption-medium", cls)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

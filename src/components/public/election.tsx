"use client";

import Link from "next/link";
import { useActionState, useMemo, useState, useTransition } from "react";
import { Photo } from "@/components/public/event-browser";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { OtpField } from "@/components/ui/otp-field";
import { TextField } from "@/components/ui/text-field";
import { cx } from "@/lib/cx";
import type { Position } from "@/lib/election";
import type { StepState } from "@/app/[slug]/ballot/actions";

// Figma B7 · Election ballot. Mobile 390 first; desktop keeps the same steps with a ballot side list.

/** Bottom action area: pinned in the thumb zone on phones, inline on larger screens. */
export function ActionArea({ children }: { children: React.ReactNode }) {
  return <div className="sticky bottom-0 z-10 mt-auto flex flex-col items-center gap-1 bg-bg pt-4 pb-[max(12px,env(safe-area-inset-bottom))] md:static md:mt-8 md:items-stretch">{children}</div>;
}

function QuietButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={cx("vx-press flex h-11 items-center justify-center rounded-sm px-3 vx-body-md-strong text-fg hover:bg-subtle disabled:opacity-40", props.className)} />;
}

export function StateScreen({
  tone,
  icon,
  title,
  line,
  children,
}: {
  tone: "success" | "warning" | "danger" | "neutral";
  icon: IconName;
  title: string;
  line: React.ReactNode;
  children?: React.ReactNode;
}) {
  const ring = { success: "bg-success-bg text-success-fg", warning: "bg-warning-bg text-warning-fg", danger: "bg-danger-bg text-danger-fg", neutral: "bg-subtle text-fg" }[tone];
  return (
    <div className="flex flex-1 flex-col">
      <div className="vx-anim-rise flex flex-1 flex-col items-center justify-center gap-2 px-3 py-12 text-center">
        <span aria-hidden className={cx("mb-3 grid size-16 place-items-center rounded-full", ring)}>
          <Icon name={icon} size={28} />
        </span>
        <h1 className="vx-heading-lg text-fg">{title}</h1>
        <p className="max-w-[340px] vx-body-md text-muted">{line}</p>
      </div>
      {children}
    </div>
  );
}

export function AlreadyVoted({ slug }: { slug: string }) {
  return (
    <StateScreen tone="warning" icon="alert" title="You have already voted" line="Each person can vote once. Your first ballot is the one that counts.">
      <ActionArea>
        <ButtonLink href={`/${slug}/ballot/check`} block>
          Check my receipt
        </ButtonLink>
      </ActionArea>
    </StateScreen>
  );
}

export function NotOnList({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <StateScreen tone="danger" icon="alert" title="We cannot find you" line={`Check your ${label.toLowerCase()}. If it is right, contact the electoral committee.`}>
      <ActionArea>
        <Button block onClick={onRetry}>
          Try again
        </Button>
      </ActionArea>
    </StateScreen>
  );
}

export function Blocked() {
  return <StateScreen tone="danger" icon="lock" title="You cannot vote here" line="The electoral committee has stopped this ID from voting. Contact them if you think this is wrong." />;
}

// ---------------------------------------------------------------------------------------------------
// 1 · Verify

export function VerifyForm({ slug, label, action }: { slug: string; label: string; action: (prev: StepState, form: FormData) => Promise<StepState> }) {
  const [state, submit, pending] = useActionState(action, null);
  const [retry, setRetry] = useState(0);
  const shown = state && state.kind && retry === 0 ? state : null;

  if (shown?.kind === "voted") return <AlreadyVoted slug={slug} />;
  if (shown?.kind === "not_found") return <NotOnList label={label} onRetry={() => setRetry((n) => n + 1)} />;
  if (shown?.kind === "blocked") return <Blocked />;

  return (
    <form action={(f) => { setRetry(0); return submit(f); }} className="vx-anim-rise flex flex-1 flex-col">
      <h1 className="vx-heading-xl text-fg">Verify to vote</h1>
      <p className="mt-2 vx-body-lg text-muted">Only people on the voter list can vote. One vote per position.</p>
      <div className="mt-8">
        <TextField
          name="identifier"
          label={label}
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
          maxLength={254}
          helper="We will send a code to the email on the voter list. You can also enter that email."
          error={state?.error && retry === 0 ? state.error : undefined}
        />
      </div>
      <ActionArea>
        <Button type="submit" block busy={pending}>
          Send code
        </Button>
      </ActionArea>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------
// 2 · Enter the code

export function ConfirmCodeForm({
  slug,
  label,
  sentTo,
  confirm,
  resend,
}: {
  slug: string;
  label: string;
  sentTo: string;
  confirm: (code: string) => Promise<StepState>;
  resend: () => Promise<StepState>;
}) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<StepState>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [resending, startResend] = useTransition();

  const go = (value: string) =>
    start(async () => {
      setNote(null);
      setState(await confirm(value));
    });

  if (state?.kind === "voted") return <AlreadyVoted slug={slug} />;
  if (state?.kind === "blocked") return <Blocked />;

  return (
    <form
      className="vx-anim-rise flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        go(code);
      }}
    >
      <h1 className="vx-heading-xl text-fg">Enter the code</h1>
      <p className="mt-2 vx-body-lg text-muted">We sent a 6-digit code to {sentTo}.</p>
      <div className="mt-8">
        <OtpField
          label="6-digit code"
          value={code}
          autoFocus
          error={state?.error}
          onChange={(v) => {
            setCode(v);
            setState(null);
            if (v.length === 6 && !pending) go(v);
          }}
        />
        {note ? (
          <p role="status" className="mt-3 vx-caption-medium text-success-fg">
            {note}
          </p>
        ) : null}
      </div>
      <ActionArea>
        <Button type="submit" block busy={pending} disabled={code.length !== 6}>
          Confirm
        </Button>
        <QuietButton
          disabled={resending}
          onClick={() =>
            startResend(async () => {
              const r = await resend();
              setCode("");
              if (r?.error) setState(r);
              else {
                setState(null);
                setNote("New code sent.");
              }
            })
          }
        >
          {resending ? "Sending…" : "Send a new code"}
        </QuietButton>
        <Link href={`/${slug}`} className="sr-only">
          Use a different {label.toLowerCase()}
        </Link>
      </ActionArea>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------
// 3 · Ballot (one position per screen) · 4 · Review

type Choices = Record<string, string | null | undefined>;

export function BallotFlow({
  slug,
  positions,
  allowSkip,
  greeting,
  cast,
}: {
  slug: string;
  positions: Position[];
  allowSkip: boolean;
  greeting: string;
  cast: (choices: Record<string, string | null>) => Promise<StepState>;
}) {
  const [step, setStep] = useState(0); // positions.length = review
  const [choices, setChoices] = useState<Choices>({});
  const [returnToReview, setReturnToReview] = useState(false);
  const [state, setState] = useState<StepState>(null);
  const [pending, start] = useTransition();
  const reviewing = step >= positions.length;
  const p = positions[Math.min(step, positions.length - 1)]!;
  const picked = choices[p.id];

  const next = () => {
    setStep(returnToReview ? positions.length : step + 1);
    if (returnToReview) setReturnToReview(false);
    window.scrollTo({ top: 0 });
  };
  const nameOf = (posId: string) => {
    const id = choices[posId];
    if (!id) return null;
    return positions.find((x) => x.id === posId)?.candidates.find((c) => c.id === id)?.name ?? null;
  };

  if (state?.kind === "voted") return <AlreadyVoted slug={slug} />;
  if (state?.kind === "not_found")
    return (
      <StateScreen tone="warning" icon="alert" title="Your session ended" line="For your safety, ballots stay open for 30 minutes. Verify again to vote.">
        <ActionArea>
          <ButtonLink href={`/${slug}`} block>
            Verify again
          </ButtonLink>
        </ActionArea>
      </StateScreen>
    );

  const side = (
    <nav aria-label="Your ballot" className="hidden w-[248px] shrink-0 flex-col gap-1 border-r border-border pt-8 pr-4 lg:flex">
      <p className="mb-3 px-3 vx-body-md-strong text-fg">Your ballot</p>
      {positions.map((x, i) => {
        const on = !reviewing && i === step;
        const done = choices[x.id] !== undefined;
        return (
          <button
            key={x.id}
            type="button"
            onClick={() => (done || i <= step ? setStep(i) : null)}
            aria-current={on ? "step" : undefined}
            className={cx("vx-press flex h-10 items-center gap-3 rounded-sm px-3 text-left vx-body-md-medium", on ? "bg-subtle text-fg" : "text-muted hover:bg-subtle")}
          >
            <span aria-hidden className={cx("grid size-5 shrink-0 place-items-center rounded-full vx-caption-strong", on ? "bg-primary text-on-primary" : done ? "bg-success-bg text-success-fg" : "bg-subtle text-muted")}>
              {done && !on ? <Icon name="check" size={12} /> : i + 1}
            </span>
            <span className="truncate">{x.name}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => positions.every((x) => choices[x.id] !== undefined) && setStep(positions.length)}
        aria-current={reviewing ? "step" : undefined}
        className={cx("vx-press mt-2 flex h-10 items-center gap-3 rounded-sm px-3 text-left vx-body-md-medium", reviewing ? "bg-subtle text-fg" : "text-muted hover:bg-subtle")}
      >
        <Icon name="list" size={20} />
        Check your choices
      </button>
    </nav>
  );

  if (reviewing)
    return (
      <div className="flex flex-1 lg:gap-10">
        {side}
        <div className="vx-anim-rise mx-auto flex w-full max-w-[480px] flex-1 flex-col pt-6 lg:pt-10">
          <div className="flex flex-1 flex-col md:flex-none md:rounded-lg md:border md:border-border md:p-6">
            <h1 className="vx-heading-xl text-fg">Check your choices</h1>
            <p className="mt-1 vx-body-md text-muted">Hi {greeting}. This is your ballot.</p>
            <ul className="mt-6 flex flex-col">
              {positions.map((x, i) => {
                const name = nameOf(x.id);
                return (
                  <li key={x.id} className="flex items-center gap-3 border-b border-border py-3.5">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="vx-caption text-muted">{x.name}</span>
                      <span className={cx("truncate vx-body-md-medium", name ? "text-fg" : "text-muted")}>{name ?? "Skipped"}</span>
                    </div>
                    <QuietButton
                      onClick={() => {
                        setReturnToReview(true);
                        setStep(i);
                      }}
                      aria-label={`Change ${x.name}`}
                    >
                      Change
                    </QuietButton>
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 flex items-start gap-2.5 rounded-md bg-warning-bg p-3.5">
              <Icon name="alert" size={18} className="mt-px shrink-0 text-warning-fg" />
              <p className="vx-body-md-medium text-warning-fg">You cannot change your vote after you cast it.</p>
            </div>
            {state?.error ? (
              <p role="alert" className="mt-4 vx-body-md-medium text-danger-fg">
                {state.error}
              </p>
            ) : null}
            <ActionArea>
              <Button
                block
                busy={pending}
                onClick={() =>
                  start(async () => {
                    const out: Record<string, string | null> = {};
                    for (const x of positions) out[x.id] = choices[x.id] ?? null;
                    setState(await cast(out));
                  })
                }
              >
                Cast my vote
              </Button>
            </ActionArea>
          </div>
        </div>
      </div>
    );

  return (
    <div className="flex flex-1 lg:gap-10">
      {side}
      <div className="vx-anim-rise flex min-w-0 flex-1 flex-col pt-4 lg:pt-8" key={p.id}>
        <div className="lg:hidden">
          <p className="vx-caption text-muted">
            Position {step + 1} of {positions.length}
          </p>
          <div aria-hidden className="mt-2 flex gap-1.5">
            {positions.map((x, i) => (
              <span key={x.id} className={cx("h-1 flex-1 rounded-full", i <= step ? "bg-fg" : "bg-border")} />
            ))}
          </div>
        </div>
        <h1 className="mt-6 vx-heading-xl text-fg lg:mt-0">{p.name}</h1>
        <p className="mt-1 vx-body-md text-muted">Choose one.</p>
        <fieldset className="mt-5">
          <legend className="sr-only">{p.name}: choose one</legend>
          <div className="flex flex-col gap-3 md:grid md:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]">
            {p.candidates.map((c) => {
              const on = picked === c.id;
              return (
                <label
                  key={c.id}
                  className={cx(
                    "vx-press flex cursor-pointer items-center gap-3 rounded-md bg-bg p-3 md:flex-col md:items-stretch md:gap-3",
                    on ? "border-2 border-fg p-[11px]" : "border border-border hover:border-border-strong",
                  )}
                >
                  <input type="radio" name={p.id} value={c.id} checked={on} onChange={() => setChoices((s) => ({ ...s, [p.id]: c.id }))} className="peer sr-only" />
                  <Radio on={on} className="md:hidden" />
                  <Photo name={c.name} src={c.photoUrl} size="round" className="!size-10 shrink-0 md:hidden" />
                  <Photo name={c.name} src={c.photoUrl} className="max-md:hidden md:!aspect-[4/3.4]" />
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate vx-body-md-strong text-fg">{c.name}</span>
                      {c.subtitle ? <span className="truncate vx-caption text-muted">{c.subtitle}</span> : null}
                    </span>
                    <Radio on={on} className="max-md:hidden" />
                  </span>
                </label>
              );
            })}
          </div>
          {p.candidates.length === 0 ? <p className="vx-body-md text-muted">No candidates for this position.</p> : null}
        </fieldset>
        <div className="sticky bottom-0 z-10 mt-auto flex flex-col items-center gap-1 bg-bg pt-4 pb-[max(12px,env(safe-area-inset-bottom))] md:mt-10 md:flex-row-reverse md:justify-between md:border-t md:border-border md:pt-4 md:pb-6 lg:sticky lg:mt-auto">
          <Button block className="md:w-auto" disabled={picked === undefined || picked === null} onClick={next}>
            {returnToReview || step === positions.length - 1 ? "Check your choices" : "Next"}
          </Button>
          {allowSkip ? (
            <QuietButton
              onClick={() => {
                setChoices((s) => ({ ...s, [p.id]: null }));
                next();
              }}
            >
              Skip this position
            </QuietButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Radio({ on, className }: { on: boolean; className?: string }) {
  return (
    <span aria-hidden className={cx("grid size-5 shrink-0 place-items-center rounded-full", on ? "bg-fg" : "border-[1.5px] border-border-strong", className)}>
      {on ? <span className="size-2 rounded-full bg-bg" /> : null}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------
// 5 · Done · receipt check

export function ReceiptCard({ receipt }: { receipt: string }) {
  return (
    <div className="mt-6 flex w-full max-w-[342px] flex-col items-center gap-1.5 rounded-md border border-border px-5 py-4 text-center">
      <span className="vx-caption text-muted">Ballot receipt</span>
      <span className="text-[24px] leading-[1.2] font-semibold tracking-[0.12em] text-fg tabular">{receipt}</span>
      <span className="vx-caption text-muted">Use it to check that your ballot was counted. It does not show who you chose.</span>
    </div>
  );
}

export function ReceiptCheckForm({ action, initial }: { action: (prev: { ok?: boolean; error?: string } | null, form: FormData) => Promise<{ ok?: boolean; error?: string }>; initial?: string }) {
  const [state, submit, pending] = useActionState(action, null);
  const value = useMemo(() => initial ?? "", [initial]);
  return (
    <form action={submit} className="vx-anim-rise flex flex-1 flex-col">
      <h1 className="vx-heading-xl text-fg">Check my receipt</h1>
      <p className="mt-2 vx-body-lg text-muted">Enter the receipt from the end of voting. We only say if the ballot was counted.</p>
      <div className="mt-8">
        <TextField name="receipt" label="Ballot receipt" defaultValue={value} placeholder="B7K2-9QX4" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={12} error={state?.error} />
      </div>
      {state?.ok ? (
        <div role="status" className="vx-anim-rise mt-5 flex items-start gap-3 rounded-md bg-success-bg p-4">
          <Icon name="check" size={20} className="mt-px shrink-0 text-success-fg" />
          <div className="flex flex-col gap-0.5">
            <p className="vx-body-md-strong text-fg">Your ballot was counted</p>
            <p className="vx-caption text-muted">It is part of the result. Nobody can see who you chose.</p>
          </div>
        </div>
      ) : null}
      <ActionArea>
        <Button type="submit" block busy={pending}>
          Check
        </Button>
      </ActionArea>
    </form>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { castFreeVote, sendPollCode, verifyPollCode, type PollState } from "@/app/[slug]/poll/actions";
import { CodeTag } from "@/components/ui/badges";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { OtpField } from "@/components/ui/otp-field";
import { TextField } from "@/components/ui/text-field";
import { cx } from "@/lib/cx";
import { Photo } from "./event-browser";

// Free poll voting (A2 layout without money). First vote: email → 6-digit code, once per 12 hours on this
// device. Then each tap is one free vote, up to the poll's limit per category. The database checks the
// session, the window and the limit; nothing here is trusted.

type Props = {
  slug: string;
  category: { id: string; name: string };
  contestant: { id: string; name: string; code: string; photoUrl: string | null };
  blocked: { title: string; line: string } | null;
  closeHref: string;
  channel?: "web" | "embed";
  initial: PollState;
};

type Step = "vote" | "email" | "code" | "done";

export function FreeVote(p: Props) {
  const router = useRouter();
  const [state, setState] = useState(p.initial);
  const [step, setStep] = useState<Step>("vote");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const per = state.perDay ? " today" : "";
  const limitLine = `${state.limit === 1 ? "One free vote" : `${state.limit} free votes`} per person in each category${state.perDay ? ", every day" : ""}.`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && router.push(p.closeHref, { scroll: false });
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router, p.closeHref]);

  const vote = () =>
    start(async () => {
      setError(null);
      const r = await castFreeVote(p.slug, p.category.id, p.contestant.id, p.channel ?? "web");
      if (r.signIn) {
        setState((s) => ({ ...s, signedIn: false }));
        setStep("email");
        return;
      }
      if (r.error) {
        setError(r.error);
        if (r.left !== undefined) setState((s) => ({ ...s, left: r.left! }));
        return;
      }
      setState((s) => ({ ...s, left: r.left ?? 0 }));
      setStep("done");
      router.refresh();
    });

  const send = (again = false) =>
    start(async () => {
      setError(null);
      setNotice(null);
      const r = await sendPollCode(p.slug, email);
      if (r.error) return setError(r.error);
      setSentTo(r.sentTo ?? email);
      setCode("");
      setStep("code");
      if (again) setNotice("New code sent. Check your email.");
    });

  const check = (c = code) =>
    start(async () => {
      setError(null);
      const r = await verifyPollCode(p.slug, email, c);
      if (r.error) return setError(r.error);
      setState((s) => ({ ...s, signedIn: true }));
      // Straight on to the vote they came to cast.
      const v = await castFreeVote(p.slug, p.category.id, p.contestant.id, p.channel ?? "web");
      if (v.error) {
        setStep("vote");
        setError(v.error);
        if (v.left !== undefined) setState((s) => ({ ...s, left: v.left! }));
        return;
      }
      setState((s) => ({ ...s, left: v.left ?? 0 }));
      setStep("done");
      router.refresh();
    });

  const out = state.signedIn && state.left === 0;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <div className="flex items-center gap-2 lg:h-14">
        {step === "email" || step === "code" ? (
          <button type="button" onClick={() => setStep(step === "code" ? "email" : "vote")} aria-label="Back" className="vx-press -ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle">
            <Icon name="chevron-left" size={22} />
          </button>
        ) : null}
        <span className="flex-1 vx-body-md-strong text-fg max-lg:hidden">{step === "email" || step === "code" ? "Check your email" : "Free vote"}</span>
        <Link href={p.closeHref} scroll={false} aria-label="Close" className="vx-press -mr-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle max-lg:hidden">
          <Icon name="close" size={22} />
        </Link>
      </div>

      {step === "vote" ? (
        <div key="vote" className="vx-anim-rise flex flex-1 flex-col">
          <Photo name={p.contestant.name} src={p.contestant.photoUrl} className="max-h-[52dvh] lg:max-h-[300px] lg:aspect-[3/2]" />
          <div className="mt-5 flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h1 className="vx-heading-lg text-fg">{p.contestant.name}</h1>
              <p className="vx-body-md text-muted">{p.category.name}</p>
            </div>
            <CodeTag code={p.contestant.code} />
          </div>
          {p.blocked ? (
            <Note icon="alert" title={p.blocked.title} line={p.blocked.line} />
          ) : (
            <div className="mt-6 flex items-start gap-3 rounded-md bg-subtle p-4">
              <Icon name="check" size={20} className="mt-px shrink-0 text-success-fg" />
              <div className="flex flex-col gap-0.5">
                <p className="vx-body-md-strong text-fg">
                  {state.signedIn && state.left !== null ? (out ? `No free votes left${per}` : `${state.left} free ${state.left === 1 ? "vote" : "votes"} left${per}`) : "Voting is free"}
                </p>
                <p className="vx-caption text-muted">
                  {state.signedIn && state.mask ? `Voting as ${state.mask}. ` : "We send a code to your email once, so each person votes fairly. "}
                  {limitLine}
                </p>
              </div>
            </div>
          )}
        </div>
      ) : step === "email" ? (
        <form
          key="email"
          className="vx-anim-rise flex flex-1 flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) send();
          }}
        >
          <div className="flex flex-col gap-2">
            <h1 className="vx-heading-xl text-fg lg:vx-heading-lg">Your email</h1>
            <p className="vx-body-lg text-muted">We will send a 6-digit code. You only do this once on this phone or computer.</p>
          </div>
          <TextField label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} autoFocus placeholder="ama@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="submit" hidden />
        </form>
      ) : step === "code" ? (
        <div key="code" className="vx-anim-rise flex flex-1 flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="vx-heading-xl text-fg lg:vx-heading-lg">Enter the code</h1>
            <p className="vx-body-lg text-muted">
              We sent a 6-digit code to <span className="text-fg">{sentTo}</span>.
            </p>
          </div>
          <OtpField
            label="6-digit code"
            value={code}
            autoFocus
            onChange={(v) => {
              setCode(v);
              if (v.length === 6 && v !== code && !pending) check(v);
            }}
          />
          {notice ? <p role="status" className="vx-body-md text-muted">{notice}</p> : null}
        </div>
      ) : (
        <div key="done" className="vx-anim-rise flex flex-1 flex-col items-center gap-3 pt-10 text-center">
          <span aria-hidden className="vx-anim-pop grid size-20 place-items-center rounded-full bg-success-bg text-success-fg">
            <Icon name="check" size={40} />
          </span>
          <h1 className="mt-2 vx-heading-xl text-fg lg:vx-heading-lg">Vote counted</h1>
          <p className="max-w-[340px] vx-body-lg text-muted">
            Your free vote for <span className="text-fg">{p.contestant.name}</span> in {p.category.name} is in.
          </p>
          <p className="vx-body-md-medium text-fg">{state.left ? `${state.left} free ${state.left === 1 ? "vote" : "votes"} left in this category${per}` : `No free votes left in this category${per}`}</p>
        </div>
      )}

      {error ? (
        <p role="alert" className="vx-anim-rise mt-4 rounded-md bg-danger-bg px-4 py-3 vx-body-md-medium text-danger-fg">
          {error}
        </p>
      ) : null}

      {!p.blocked ? (
        <div className="sticky bottom-0 -mx-5 mt-6 border-t border-border bg-bg/95 px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] backdrop-blur lg:static lg:mx-0 lg:mt-auto lg:border-0 lg:bg-transparent lg:px-0 lg:pt-6 lg:pb-0">
          {step === "vote" ? (
            <Button block busy={pending} disabled={out} onClick={vote}>
              {out ? `No free votes left${per}` : `Vote for ${p.contestant.name.split(" ")[0]} · free`}
            </Button>
          ) : step === "email" ? (
            <Button block busy={pending} onClick={() => send()}>
              Send code
            </Button>
          ) : step === "code" ? (
            <>
              <Button block busy={pending} onClick={() => check()}>
                Vote
              </Button>
              <button type="button" disabled={pending} onClick={() => send(true)} className="vx-press mt-1 flex h-11 w-full items-center justify-center rounded-sm vx-body-md-strong text-fg hover:bg-subtle">
                Send a new code
              </button>
            </>
          ) : (
            <div className="flex flex-col gap-1">
              {state.left ? (
                <Button block onClick={() => setStep("vote")}>
                  Vote again
                </Button>
              ) : null}
              <Link href={p.closeHref} scroll={false} className={cx("vx-press flex h-12 w-full items-center justify-center rounded-md vx-body-md-strong text-fg hover:bg-subtle", !state.left && "border border-border-strong")}>
                See other contestants
              </Link>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Note({ icon, title, line }: { icon: "alert"; title: string; line: string }) {
  return (
    <div className="mt-6 flex items-start gap-3 rounded-md bg-subtle p-4" role="status">
      <Icon name={icon} size={20} className="mt-px shrink-0 text-muted" />
      <div className="flex flex-col gap-0.5">
        <p className="vx-body-md-strong text-fg">{title}</p>
        <p className="vx-caption text-muted">{line}</p>
      </div>
    </div>
  );
}

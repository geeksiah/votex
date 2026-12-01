"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Wordmark } from "@/components/ui/badges";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { OtpField } from "@/components/ui/otp-field";
import { TextField } from "@/components/ui/text-field";
import { createClient } from "@/lib/supabase/client";
import { authErrorMessage, isValidEmail, normaliseEmail, safeNext } from "./auth-helpers";

// O1 · Sign in and O1 · Email code (Figma "Screens / Admin Dashboard", approved 22 Nov 2026).
// Mobile: content top, action area pinned to the bottom. Desktop ≥1024: form side + image side.
type Step = "email" | "code";

// variant "judge": O9b · Judge sign in — same email code, judge wording, no sign-up link or image side.
export function SignInFlow({ next, linkFailed, variant, signUp: startSignUp }: { next?: string; linkFailed?: boolean; variant?: "judge" | "contestant"; signUp?: boolean }) {
  // judge and contestant: their own wording, no sign-up link and no image side.
  const judge = variant === "judge" || variant === "contestant";
  const contestant = variant === "contestant";
  // No passwords: signing up and signing in are the same email code. A new email gets an account when the
  // code is entered and goes on to organisation set-up. "Create an account" only changes the wording.
  const [signUp, setSignUp] = useState(Boolean(startSignUp) && !judge);
  const mark = variant === "judge" ? <JudgeMark /> : <Wordmark />;
  const router = useRouter();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | undefined>(
    linkFailed ? "This sign-in link has expired or was opened in another browser. Send a new code." : undefined,
  );
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function sendCode(): Promise<boolean> {
    const address = normaliseEmail(email);
    if (!isValidEmail(address)) {
      setError("Enter your email, like kofi@akomaevents.com");
      return false;
    }
    const supabase = createClient();
    if (!supabase) {
      setError("Sign-in is not set up yet. Try again later.");
      return false;
    }
    setBusy(true);
    setError(undefined);
    const callback = new URL("/auth/callback", window.location.origin);
    if (next) callback.searchParams.set("next", safeNext(next));
    const { error: e } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: true, emailRedirectTo: callback.toString() },
    });
    setBusy(false);
    if (e) {
      setError(authErrorMessage(e));
      return false;
    }
    setEmail(address);
    setCode("");
    setStep("code");
    return true;
  }

  async function verify(token = code) {
    if (token.length !== 6) {
      setError("Enter the 6-digit code");
      return;
    }
    const supabase = createClient();
    if (!supabase) return;
    setBusy(true);
    setError(undefined);
    const { error: e } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });
    if (e) {
      setBusy(false);
      setError(authErrorMessage(e));
      return;
    }
    router.replace(safeNext(next));
    router.refresh();
  }

  async function resend() {
    setNotice(undefined);
    if (await sendCode()) setNotice("New code sent. Check your email.");
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    void (step === "email" ? sendCode() : verify());
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex min-h-dvh flex-col lg:flex-row">
      <div className="flex flex-1 flex-col lg:px-[120px] lg:pt-12">
        {/* Mobile header: wordmark on the email step, back button on the code step. Desktop: wordmark. */}
        {step === "email" ? (
          <header className="flex h-16 items-center px-6 lg:h-auto lg:px-0">{mark}</header>
        ) : (
          <header className="flex h-14 items-center px-5 lg:h-auto lg:px-0">
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setError(undefined);
                setNotice(undefined);
              }}
              aria-label="Back to email"
              className="-ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle lg:hidden"
            >
              <Icon name="chevron-left" />
            </button>
            <span className="max-lg:hidden">{mark}</span>
          </header>
        )}

        <div className="flex flex-1 flex-col lg:justify-center">
          <div className="flex w-full flex-col gap-5 px-6 pt-2 pb-[180px] lg:w-[400px] lg:gap-6 lg:px-0 lg:pt-0 lg:pb-12">
            <div className="flex flex-col gap-2">
              <h1 className="vx-heading-xl text-fg">{step === "email" ? (contestant ? "Your contestant page" : judge ? "Judge sign in" : signUp ? "Create your account" : "Sign in") : "Check your email"}</h1>
              <p className="vx-body-lg text-muted">
                {step === "email" ? (
                  contestant ? (
                    "Sign in with the email the organiser added for you. We will send you a code."
                  ) : judge ? (
                    "Use the email your invite came to. We will send you a code."
                  ) : signUp ? (
                    "Enter your work email. We will send a code to set up your account, no password needed."
                  ) : (
                    "Use your work email. We will send you a code, no password needed."
                  )
                ) : (
                  <>
                    We sent a 6-digit code to <span className="text-fg">{email}</span>.
                  </>
                )}
              </p>
            </div>

            {step === "email" ? (
              <TextField
                label="Email"
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
                placeholder={judge ? "you@gmail.com" : "kofi@akomaevents.com"}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={error}
              />
            ) : (
              <OtpField
                label="6-digit code"
                value={code}
                onChange={(next) => {
                  setCode(next);
                  // Check the code as soon as the sixth digit is typed or pasted; the button stays as a fallback.
                  if (next.length === 6 && next !== code && !busy) void verify(next);
                }}
                error={error}
                autoFocus
              />
            )}

            {contestant && step === "email" ? <p className="-mt-2 vx-caption text-muted">Not working? Ask the organiser to check your email.</p> : null}
            {notice ? (
              <p role="status" className="vx-body-md text-muted">
                {notice}
              </p>
            ) : null}

            {/* Action area: pinned bottom on phones and tablets, inline under the form on desktop. */}
            <div className="fixed inset-x-0 bottom-0 flex flex-col gap-1 border-t border-border bg-bg px-6 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] lg:static lg:border-0 lg:p-0">
              <Button type="submit" block busy={busy}>
                {step === "email" ? (signUp ? "Create account" : "Send code") : "Continue"}
              </Button>
              <div className="flex h-11 items-center justify-center lg:mt-5 lg:h-auto lg:justify-start">
                {step === "email" ? (
                  judge ? null : (
                    <button
                      type="button"
                      onClick={() => {
                        setSignUp((v) => !v);
                        setError(undefined);
                      }}
                      className="vx-body-md-medium text-fg underline-offset-4 hover:underline"
                      disabled={busy}
                    >
                      {signUp ? (
                        <>
                          <span className="lg:hidden">Sign in instead</span>
                          <span className="hidden lg:inline">Already have an account? Sign in</span>
                        </>
                      ) : (
                        <>
                          <span className="lg:hidden">Create an account</span>
                          <span className="hidden lg:inline">New here? Create an account</span>
                        </>
                      )}
                    </button>
                  )
                ) : (
                  <button type="button" onClick={() => void resend()} disabled={busy} className="vx-body-md-medium text-fg underline-offset-4 hover:underline">
                    Send a new code
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {judge ? null : <PlatformImage />}
    </form>
  );
}

// Desktop image side: the product itself, from the approved screens: the organiser overview (O4) behind a
// phone showing the voter's vote panel (B2). Phones and tablets go straight to the form.
function PlatformImage() {
  return (
    <aside aria-hidden className="relative hidden w-[560px] shrink-0 overflow-hidden bg-subtle lg:block xl:w-[640px]">
      <div className="absolute top-12 left-10 flex flex-col gap-1 xl:left-12">
        <p className="vx-heading-md text-fg">Run voting, tickets and elections</p>
        <p className="vx-body-md text-muted">Mobile money, live results and payouts in one place.</p>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- static product screens */}
      <img
        src="/images/sign-in/overview.webp"
        alt=""
        width={1280}
        height={960}
        className="vx-anim-rise absolute top-[148px] left-[88px] w-[760px] max-w-none rounded-xl border border-border shadow-[0_24px_64px_rgb(0_0_0/0.14)] [animation-delay:80ms]"
      />
      <div className="vx-anim-rise absolute bottom-10 left-10 w-[232px] rounded-[40px] bg-fg p-2 shadow-[0_32px_80px_rgb(0_0_0/0.28)] [animation-delay:220ms] xl:left-12">
        {/* eslint-disable-next-line @next/next/no-img-element -- static product screens */}
        <img src="/images/sign-in/vote.webp" alt="" width={390} height={844} className="block w-full rounded-[32px]" />
      </div>
    </aside>
  );
}

/** "V Votex [Judge]": the judge portal mark (O9b). */
export function JudgeMark() {
  return (
    <span className="inline-flex items-center gap-2">
      <Wordmark />
      <span className="inline-flex h-6 items-center rounded-sm bg-subtle px-2 vx-caption-medium text-fg">Judge</span>
    </span>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cx";

export function CodeForm({ slug, codes, example }: { slug: string; codes: string[]; example: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const known = new Set(codes);

  // Codes are matched without caring about spaces, case or the dash: "ama 001", "AMA001" → AMA-001.
  const find = (raw: string) => {
    const tight = raw.toUpperCase().replace(/[\s-]/g, "");
    return codes.find((c) => c.replace(/-/g, "") === tight) ?? (known.has(raw.toUpperCase()) ? raw.toUpperCase() : null);
  };

  return (
    <form
      className="vx-anim-rise flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        const hit = find(code.trim());
        if (!hit) return setWrong(true);
        setBusy(true);
        router.push(`/${slug}/v/${hit}`);
      }}
    >
      <h1 className="vx-heading-xl text-fg">Enter the code</h1>
      <p className="mt-2 vx-body-lg text-muted">Every contestant has a code, like {example}.</p>
      <label className="mt-8 flex flex-col gap-2">
        <span className="sr-only">Contestant code</span>
        <input
          autoFocus
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.slice(0, 20));
            setWrong(false);
          }}
          placeholder={example}
          aria-invalid={wrong}
          aria-describedby={wrong ? "code-error" : undefined}
          className={cx(
            "h-16 rounded-md border-2 bg-bg px-5 text-center text-[28px] font-semibold tracking-[0.08em] text-fg uppercase outline-none placeholder:font-normal placeholder:tracking-normal placeholder:text-faint",
            wrong ? "border-danger-fg" : "border-border-strong focus:border-focus",
          )}
        />
        {wrong ? (
          <span id="code-error" role="alert" className="vx-anim-rise vx-body-md-medium text-danger-fg">
            No contestant has this code. Check it and try again.
          </span>
        ) : null}
      </label>
      <div className="sticky bottom-0 mt-auto bg-bg pt-6 pb-[max(8px,env(safe-area-inset-bottom))] md:static md:mt-6">
        <Button type="submit" block busy={busy} disabled={!code.trim()}>
          Find
        </Button>
      </div>
    </form>
  );
}

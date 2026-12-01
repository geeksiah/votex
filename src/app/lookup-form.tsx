"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cx";

// Public receipt lookup (master plan §6): the reference finds the receipt; nothing else is shown.
export function LookupForm() {
  const router = useRouter();
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = ref.toUpperCase().replace(/\s/g, "");
        const full = /^VX-/.test(r) ? r : `VX-${r}`;
        if (!/^VX-[0-9A-Z]{8}$/.test(full)) return setError("A reference looks like VX- and 8 letters or numbers.");
        setBusy(true);
        setError(null);
        const res = await fetch(`/api/lookup/${full}`, { cache: "no-store" }).catch(() => null);
        const body = res && res.ok ? ((await res.json()) as { slug?: string }) : null;
        if (!body?.slug) {
          setBusy(false);
          return setError(res ? "No vote has this reference. Check it and try again." : "No connection. Try again.");
        }
        router.push(`/${body.slug}/r/${full}`);
      }}
    >
      <label className="sr-only" htmlFor="lookup-ref">
        Reference
      </label>
      <input
        id="lookup-ref"
        value={ref}
        onChange={(e) => {
          setRef(e.target.value.slice(0, 14));
          setError(null);
        }}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        placeholder="VX-3QF9D7K2"
        aria-invalid={!!error}
        className={cx(
          "h-14 rounded-md border bg-bg px-4 text-[20px] tracking-[0.04em] text-fg uppercase outline-none placeholder:tracking-normal placeholder:text-faint",
          error ? "border-2 border-danger-fg" : "border-border-strong focus:border-2 focus:border-focus",
        )}
      />
      {error ? (
        <p role="alert" className="vx-body-md-medium text-danger-fg">
          {error}
        </p>
      ) : null}
      <Button type="submit" busy={busy} disabled={!ref.trim()} className="md:self-start">
        Find my votes
      </Button>
    </form>
  );
}

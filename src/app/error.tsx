"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

// Something broke on our side. No blame, one action.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="vx-anim-rise flex min-h-dvh flex-col items-center justify-center gap-2 px-8 text-center">
      <span aria-hidden className="mb-3 grid size-16 place-items-center rounded-full bg-subtle text-fg">
        <Icon name="refresh" size={28} />
      </span>
      <h1 className="vx-heading-lg text-fg">This page did not load</h1>
      <p className="max-w-[360px] vx-body-lg text-muted">Check your connection and try again. Votes and payments are safe.</p>
      <Button className="mt-5" onClick={reset}>
        Try again
      </Button>
      {error.digest ? <p className="mt-3 vx-caption text-faint">Ref {error.digest}</p> : null}
    </main>
  );
}

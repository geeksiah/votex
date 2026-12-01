"use client";

import { useLinkStatus } from "next/link";
import { cx } from "@/lib/cx";

// Put inside a <Link>: a small spinner that shows while that link's page is on its way.
export function LinkPending({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cx(
        "inline-block size-3.5 shrink-0 rounded-full border-2 border-current border-r-transparent transition-opacity duration-150",
        pending ? "animate-[vx-spin_0.7s_linear_infinite] opacity-60" : "opacity-0",
        className,
      )}
    />
  );
}

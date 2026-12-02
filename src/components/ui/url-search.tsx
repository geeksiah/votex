"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cx } from "@/lib/cx";
import { SearchField } from "./search-field";

/**
 * Search for lists the server renders: typing updates ?q= in the address (after a short pause), so the
 * page filters on the server, other filters in the address are kept, and the search survives a reload.
 */
export function UrlSearch({ label, param = "q", className }: { label: string; param?: string; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(params.get(param) ?? "");
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const push = (v: string) => {
    const next = new URLSearchParams(params.toString());
    if (v.trim()) next.set(param, v.trim());
    else next.delete(param);
    next.delete("page");
    const qs = next.toString();
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  return (
    <SearchField
      value={value}
      onValueChange={(v) => {
        setValue(v);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => push(v), 250);
      }}
      label={label}
      className={cx("transition-opacity", pending && "opacity-80", className)}
    />
  );
}

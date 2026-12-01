"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

// A thin bar across the top from the moment a link inside the app is tapped (or a form is sent) until
// the next page is on screen, so every tap shows that something is happening. It creeps towards 90%,
// then fills and fades when the address changes. Reduced motion: a still bar, no creeping.
function Bar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState<"idle" | "busy" | "done" | "fading">("idle");
  const [width, setWidth] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const first = useRef(true);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  useEffect(() => {
    const start = () => {
      stop();
      setState("busy");
      setWidth(12);
      timer.current = setInterval(() => setWidth((w) => (w < 90 ? w + (90 - w) * 0.08 : w)), 180);
      // Never hang: a navigation that goes nowhere (same page, blocked) ends on its own.
      setTimeout(() => setState((s) => (s === "busy" ? "done" : s)), 12_000);
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      const url = new URL(href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      start();
    };
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement;
      if (f.method?.toLowerCase() === "post" && f.getAttribute("action")?.startsWith("/")) start();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    stop();
    setState((s) => (s === "busy" ? "done" : s));
  }, [pathname, search]);

  useEffect(() => {
    if (state !== "done") return;
    setWidth(100);
    const a = setTimeout(() => setState("fading"), 220);
    const b = setTimeout(() => {
      setState("idle");
      setWidth(0);
    }, 520);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [state]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
      <div
        className="h-full bg-accent shadow-[0_0_8px_var(--vx-color-accent)] ease-out motion-reduce:transition-none"
        style={{
          width: `${width}%`,
          opacity: state === "busy" || state === "done" ? 1 : 0,
          transition: state === "idle" ? "none" : state === "fading" ? "opacity 280ms ease-out" : "width 200ms ease-out",
        }}
      />
    </div>
  );
}

export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  );
}

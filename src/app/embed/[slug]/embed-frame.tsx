"use client";

import { useEffect, useRef, type ReactNode } from "react";

// Wraps every embed page. Applies the theme the host chose, and tells the host page (votex.js) how tall
// the widget is so the frame never scrolls on its own. Also says when a new page opened, so the host
// can bring the top of the widget into view.
export function EmbedFrame({ theme, transparent, children }: { theme: "light" | "dark" | null; transparent: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme) root.dataset.theme = theme;
    else delete root.dataset.theme;
    const bg = transparent ? "transparent" : "";
    root.style.background = bg;
    document.body.style.background = bg;
  }, [theme, transparent]);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.parent === window) return;
    const post = (data: { votex: string; value?: number }) => window.parent.postMessage(data, "*");
    post({ votex: "nav" });
    let last = 0;
    const send = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h !== last) {
        last = h;
        post({ votex: "height", value: h });
      }
    };
    const ro = new ResizeObserver(send);
    ro.observe(el);
    send();
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} className="flex flex-col">
      {children}
    </div>
  );
}

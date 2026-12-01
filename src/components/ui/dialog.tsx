"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "@/lib/cx";

// One modal for the whole product. Phones and tablets: a sheet that slides up from the bottom (swipe down
// or tap outside to close). Desktop: a centred 480 dialog that settles in. Escape closes; focus moves in
// on open and returns to where it was on close; the page behind does not scroll.
export function Modal({
  title,
  description,
  children,
  actions,
  onClose,
  role = "dialog",
  wide = false,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  role?: "dialog" | "alertdialog";
  wide?: boolean;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; dy: number } | null>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLElement>("[autofocus], input, textarea, select, button[data-primary]");
    (first ?? panel.current)?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && panel.current) {
        const items = panel.current.querySelectorAll<HTMLElement>("button:not(:disabled), [href], input, textarea, select, [tabindex]:not([tabindex='-1'])");
        if (!items.length) return;
        const a = items[0]!;
        const z = items[items.length - 1]!;
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          z.focus();
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [onClose]);

  // Swipe down on the sheet handle to close (phones). The Cancel button does the same.
  const onPointerDown = (e: React.PointerEvent) => {
    if (window.matchMedia("(min-width: 1024px)").matches) return;
    drag.current = { y: e.clientY, dy: 0 };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || !panel.current) return;
    drag.current.dy = Math.max(0, e.clientY - drag.current.y);
    panel.current.style.transform = `translateY(${drag.current.dy}px)`;
  };
  const onPointerUp = () => {
    if (!drag.current || !panel.current) return;
    const { dy } = drag.current;
    drag.current = null;
    if (dy > 90) onClose();
    else {
      panel.current.style.transition = "transform 200ms var(--vx-ease-out)";
      panel.current.style.transform = "";
      setTimeout(() => panel.current && (panel.current.style.transition = ""), 220);
    }
  };

  return (
    <div className="fixed inset-0 z-50">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="vx-anim-overlay absolute inset-0 bg-fg/40" />
      <div
        ref={panel}
        role={role}
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        aria-describedby={description ? `${id}-d` : undefined}
        tabIndex={-1}
        className={cx(
          "absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col overflow-y-auto rounded-t-[20px] bg-bg px-6 pb-[max(28px,env(safe-area-inset-bottom))] shadow-sheet outline-none",
          "vx-anim-sheet md:inset-x-auto md:left-1/2 md:w-[560px] md:-translate-x-1/2",
          "lg:top-1/2 lg:bottom-auto lg:rounded-md lg:border lg:border-border lg:p-7 lg:shadow-[0_8px_24px_rgb(0_0_0/0.1)] lg:vx-anim-dialog",
          wide ? "lg:w-[560px]" : "lg:w-[480px]",
          "lg:-translate-y-1/2",
        )}
      >
        <div
          className="-mx-6 flex touch-none justify-center pt-2 pb-5 lg:hidden"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span aria-hidden className="h-1 w-9 rounded-[2px] bg-border-strong" />
        </div>
        <h2 id={`${id}-t`} className="vx-heading-lg text-fg">
          {title}
        </h2>
        {description ? (
          <p id={`${id}-d`} className="mt-3 vx-body-md text-muted">
            {description}
          </p>
        ) : null}
        {children ? <div className="mt-4 flex flex-col gap-3">{children}</div> : null}
        {actions ? <div className="mt-6 flex flex-col gap-2 lg:mt-5 lg:flex-row-reverse lg:items-center lg:justify-start lg:gap-3">{actions}</div> : null}
      </div>
    </div>
  );
}

/** A radio card (Figma "Payment option"): label, one line of detail, a round marker. */
export function ChoiceCard({
  name,
  value,
  checked,
  onChange,
  label,
  detail,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: (v: string) => void;
  label: string;
  detail?: string;
}) {
  return (
    <label
      className={cx(
        "vx-press flex min-h-[76px] cursor-pointer items-center gap-3.5 rounded-md bg-surface px-4",
        checked ? "border-2 border-focus" : "border border-border-strong hover:border-fg/40",
      )}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={() => onChange(value)} className="peer sr-only" />
      <span
        aria-hidden
        className={cx(
          "grid size-[22px] shrink-0 place-items-center rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus",
          checked ? "bg-fg" : "border-[1.5px] border-border-strong",
        )}
      >
        {checked ? <span className="size-2 rounded-full bg-bg" /> : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="vx-body-lg-medium text-fg">{label}</span>
        {detail ? <span className="vx-caption text-muted">{detail}</span> : null}
      </span>
    </label>
  );
}

"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "@/lib/cx";

// The one dropdown for the app (no native <select> menus). Figma "Picker": 56 high, small label above the
// chosen value, chevron on the right. Opens a styled list under the field on tablet and desktop, and a
// bottom sheet on phones. Long lists get a search box. Keyboard: arrows, Home/End, Enter, Escape, and
// typing a letter jumps to the next option starting with it. A hidden input carries the value in forms.

export type DropdownOption = { value: string; label: string; detail?: string; disabled?: boolean };

type Props = {
  label: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  /**
   * "field": 56 high with the label inside (default). "compact": 44 high, label only for screen readers.
   * "chip": a small rounded button showing `placeholder` (e.g. "+ Add"); choosing does not show a value.
   */
  variant?: "field" | "compact" | "chip";
  className?: string;
  /** Shown before the chosen label, e.g. a flag or icon. */
  leading?: ReactNode;
};

const SEARCH_FROM = 9;

function useIsPhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 767px)");
    const set = () => setPhone(m.matches);
    set();
    m.addEventListener("change", set);
    return () => m.removeEventListener("change", set);
  }, []);
  return phone;
}

export function Dropdown({ label, value, options, onChange, name, required, disabled, placeholder = "Choose", variant = "field", className, leading }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean; max: number } | null>(null);
  const phone = useIsPhone();
  const chosen = options.find((o) => o.value === value);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => o.label.toLowerCase().includes(s) || (o.detail ?? "").toLowerCase().includes(s)) : options;
  }, [q, options]);

  const place = useCallback(() => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 240 && above > below;
    setPos({ left: r.left, top: up ? r.top - 6 : r.bottom + 6, width: Math.max(r.width, 220), up, max: Math.min(360, Math.max(160, up ? above : below)) });
  }, []);

  const openList = () => {
    if (disabled) return;
    setQ("");
    const i = Math.max(0, options.findIndex((o) => o.value === value));
    setActive(i);
    place();
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    if (focus) trigger.current?.focus();
  };
  const choose = (o: DropdownOption | undefined) => {
    if (!o || o.disabled) return;
    if (o.value !== value) onChange(o.value);
    close();
  };

  useLayoutEffect(() => {
    if (!open || phone) return;
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, phone, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (trigger.current?.contains(t) || list.current?.parentElement?.contains(t)) return;
      close(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const move = (step: number) => {
    if (!shown.length) return;
    let i = active;
    for (let n = 0; n < shown.length; n++) {
      i = (i + step + shown.length) % shown.length;
      if (!shown[i]!.disabled) break;
    }
    setActive(i);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Home: () => setActive(0),
      End: () => setActive(shown.length - 1),
      Enter: () => choose(shown[active]),
      Escape: () => close(),
    };
    if (keys[e.key]) {
      e.preventDefault();
      keys[e.key]!();
    } else if (e.key === "Tab") close(false);
    else if (e.key.length === 1 && options.length < SEARCH_FROM) {
      const k = e.key.toLowerCase();
      const start = active + 1;
      for (let n = 0; n < shown.length; n++) {
        const i = (start + n) % shown.length;
        if (shown[i]!.label.toLowerCase().startsWith(k)) {
          setActive(i);
          break;
        }
      }
    }
  };

  const items = (
    <ul ref={list} id={listId} role="listbox" aria-label={label} className={cx("flex flex-col overflow-y-auto overscroll-contain p-1.5", phone ? "max-h-[60dvh]" : "")} style={!phone && pos ? { maxHeight: pos.max - (options.length >= SEARCH_FROM ? 56 : 0) } : undefined}>
      {shown.length === 0 ? <li className="px-3 py-3 vx-body-md text-muted">Nothing matches &ldquo;{q}&rdquo;</li> : null}
      {shown.map((o, i) => {
        const on = o.value === value;
        return (
          <li
            key={o.value}
            id={`${id}-o${i}`}
            data-i={i}
            role="option"
            aria-selected={on}
            aria-disabled={o.disabled || undefined}
            onPointerMove={() => !o.disabled && setActive(i)}
            onClick={() => choose(o)}
            className={cx(
              "flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-3 py-2 transition-colors",
              i === active && !o.disabled && "bg-subtle",
              o.disabled && "cursor-not-allowed opacity-50",
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cx("truncate text-fg", on ? "vx-body-md-strong" : "vx-body-md")}>{o.label}</span>
              {o.detail ? <span className="truncate vx-caption text-muted">{o.detail}</span> : null}
            </span>
            {on ? (
              <svg aria-hidden width="18" height="18" viewBox="0 0 20 20" fill="none" className="shrink-0 text-fg">
                <path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : null}
          </li>
        );
      })}
    </ul>
  );

  const search =
    options.length >= SEARCH_FROM ? (
      <div className="border-b border-border p-2">
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
          placeholder="Search"
          aria-label={`Search ${label.toLowerCase()}`}
          aria-controls={listId}
          aria-activedescendant={shown[active] ? `${id}-o${active}` : undefined}
          className="h-10 w-full rounded-sm bg-subtle px-3 vx-body-md text-fg outline-none placeholder:text-faint focus:shadow-[inset_0_0_0_1px_var(--vx-color-focus)]"
        />
      </div>
    ) : null;

  const popup = open
    ? phone
      ? createPortal(
          <div className="fixed inset-0 z-[80] flex flex-col justify-end">
            <button type="button" aria-label="Close" tabIndex={-1} onClick={() => close()} className="vx-anim-overlay absolute inset-0 bg-fg/40" />
            <div role="dialog" aria-label={label} className="vx-anim-sheet relative flex flex-col rounded-t-lg bg-bg pb-[max(16px,env(safe-area-inset-bottom))] shadow-sheet">
              <div className="flex items-center justify-between px-5 pt-4 pb-2">
                <span className="vx-body-lg-strong text-fg">{label}</span>
                <button type="button" onClick={() => close()} className="vx-press -mr-2 rounded-sm px-2 py-1.5 vx-body-md-strong text-fg">
                  Done
                </button>
              </div>
              {search}
              {items}
            </div>
          </div>,
          document.body,
        )
      : pos
        ? createPortal(
            <div
              className="vx-anim-pop fixed z-[80] flex flex-col overflow-hidden rounded-md border border-border bg-bg shadow-[0_8px_28px_rgb(0_0_0/0.14)]"
              style={{ left: Math.min(pos.left, window.innerWidth - pos.width - 8), width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), maxHeight: pos.max }}
            >
              {search}
              {items}
            </div>,
            document.body,
          )
        : null
    : null;

  return (
    <div className={cx("relative", variant === "chip" && "inline-flex", className)}>
      <button
        ref={trigger}
        type="button"
        id={id}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options.length < SEARCH_FROM && shown[active] ? `${id}-o${active}` : undefined}
        aria-label={variant === "compact" ? `${label}: ${chosen?.label ?? placeholder}` : variant === "chip" ? label : undefined}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKey}
        className={cx(
          "vx-press flex w-full items-center gap-2 rounded-md border bg-bg text-left transition-colors outline-none",
          open ? "border-focus shadow-[inset_0_0_0_1px_var(--vx-color-focus)]" : "border-border-strong hover:border-fg/40",
          "focus-visible:border-focus focus-visible:shadow-[inset_0_0_0_1px_var(--vx-color-focus)]",
          variant === "field" ? "h-14 px-4" : variant === "chip" ? "!w-auto h-9 !rounded-[16px] pr-3 pl-2.5 hover:bg-subtle" : "h-11 px-3.5",
          disabled && "cursor-not-allowed opacity-60",
        )}
      >
        {leading}
        {variant === "chip" ? (
          <span className="vx-body-md-medium text-fg">{placeholder}</span>
        ) : variant === "field" ? (
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="vx-caption text-muted">{label}</span>
            <span className={cx("truncate", chosen ? "vx-body-md-strong text-fg" : "vx-body-md text-faint")}>{chosen?.label ?? placeholder}</span>
          </span>
        ) : (
          <span className={cx("min-w-0 flex-1 truncate", chosen ? "vx-body-md-medium text-fg" : "vx-body-md text-faint")}>{chosen?.label ?? placeholder}</span>
        )}
        {variant === "chip" ? null : (
          <svg aria-hidden width="20" height="20" viewBox="0 0 20 20" fill="none" className={cx("shrink-0 text-muted transition-transform duration-150", open && "rotate-180")}>
            <path d="M5 7.5l5 5 5-5" stroke="currentColor" strokeWidth="1.67" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      {required ? (
        // Lets the browser's form check stop an empty choice, without a second visible control.
        <input tabIndex={-1} aria-hidden required value={value} onChange={() => {}} className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0" />
      ) : null}
      {popup}
    </div>
  );
}

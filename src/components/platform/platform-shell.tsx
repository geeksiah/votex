import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/icon";
import { LinkPending } from "@/components/motion/link-pending";
import { cx } from "@/lib/cx";
import { CAN, roleName, type Staff } from "@/lib/platform";

// Votex Platform frame (P1–P8): "V Votex Platform", the staff sections this role may open, the person.
export type PlatformSection = "overview" | "clients" | "verification" | "fraud" | "payments" | "settings" | "staff";

const NAV: { key: PlatformSection; label: string; icon: IconName; href: string; area: keyof typeof CAN }[] = [
  { key: "overview", label: "Overview", icon: "home", href: "/platform", area: "clients" },
  { key: "clients", label: "Clients", icon: "users", href: "/platform/clients", area: "clients" },
  { key: "verification", label: "Verification", icon: "check", href: "/platform/verification", area: "verify" },
  { key: "payments", label: "Payments", icon: "card", href: "/platform/payments", area: "payments" },
  { key: "fraud", label: "Fraud review", icon: "alert", href: "/platform/fraud", area: "fraud" },
  { key: "settings", label: "Settings", icon: "settings", href: "/platform/settings", area: "settings" },
  { key: "staff", label: "Staff", icon: "users", href: "/platform/staff", area: "staff" },
];

export function PlatformShell({ staff, active, children }: { staff: Staff; active: PlatformSection; children: ReactNode }) {
  const items = NAV.filter((n) => CAN[n.area]!.includes(staff.role));
  return (
    <div className="flex min-h-dvh flex-col bg-bg lg:flex-row">
      <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col gap-0.5 bg-subtle px-4 py-5 lg:flex">
        <div className="flex items-center gap-2 pb-6 pl-2">
          <span aria-hidden className="grid size-7 place-items-center rounded-sm bg-primary vx-body-md-strong text-on-primary">V</span>
          <span className="vx-body-lg-strong text-fg">Votex</span>
          <span className="ml-2 vx-caption-medium text-fg">Platform</span>
        </div>
        <nav aria-label="Platform" className="flex flex-col gap-0.5">
          {items.map((n) => (
            <Link
              key={n.key}
              href={n.href}
              aria-current={n.key === active ? "page" : undefined}
              className={cx("vx-press flex h-10 items-center gap-3 rounded-sm px-3 transition-colors", n.key === active ? "vx-body-md-strong text-fg" : "vx-body-md-medium text-muted hover:bg-bg hover:text-fg")}
            >
              <Icon name={n.icon} size={20} />
              <span className="flex-1">{n.label}</span>
              <LinkPending />
            </Link>
          ))}
        </nav>
        <span className="flex-1" />
        <div className="flex flex-col gap-0.5 border-t border-border px-2 pt-4">
          <span className="truncate vx-body-md-strong text-fg">{staff.email}</span>
          <span className="vx-caption text-muted">{roleName[staff.role]} · {staff.scope}</span>
          <form action="/sign-out" method="post" className="pt-2">
            <button type="submit" className="vx-caption-medium text-muted hover:text-fg">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-bg px-4 lg:hidden">
        <span aria-hidden className="grid size-7 place-items-center rounded-sm bg-primary vx-body-md-strong text-on-primary">V</span>
        <span className="vx-body-md-strong text-fg">Platform</span>
        <nav aria-label="Platform" className="ml-2 flex flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
          {items.map((n) => (
            <Link key={n.key} href={n.href} className={cx("shrink-0 rounded-full px-3 py-1.5 vx-caption-medium", n.key === active ? "bg-primary text-on-primary" : "text-muted")}>
              {n.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="vx-anim-rise flex min-w-0 flex-1 flex-col">{children}</main>
    </div>
  );
}

export function PageHead({ title, line, action }: { title: string; line?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h1 className="vx-heading-xl text-fg">{title}</h1>
        {line ? <p className="vx-body-md text-muted">{line}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Pill({ tone, children }: { tone: "success" | "warning" | "danger" | "info" | "muted"; children: ReactNode }) {
  const cls = { success: "bg-success-bg text-success-fg", warning: "bg-warning-bg text-warning-fg", danger: "bg-danger-bg text-danger-fg", info: "bg-info-bg text-info-fg", muted: "bg-subtle text-muted" }[tone];
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-caption-medium whitespace-nowrap", cls)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export const page = "mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-16 md:gap-6 md:px-10 md:pt-10";

import type { ReactNode } from "react";
import { JudgeMark } from "@/app/sign-in/sign-in-flow";
import { initials } from "@/lib/event-display";

// O9b header: "V Votex [Judge]", the event and round, then actions and the judge's name (initials on phones).
export function JudgeHeader({ context, name, children }: { context?: string; name: string; children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-4 border-b border-border bg-bg px-6">
      <JudgeMark />
      {context ? <span className="hidden truncate vx-body-md text-muted md:inline">{context}</span> : null}
      <span className="flex-1" />
      {children}
      <span className="hidden vx-body-md-strong whitespace-nowrap text-fg lg:inline">{name}</span>
      <span className="vx-body-md-strong text-fg lg:hidden" title={name}>
        {initials(name)}
      </span>
    </header>
  );
}

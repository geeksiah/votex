import type { ReactNode } from "react";

// Page heading for client components inside the platform (same look as PageHead).
export function PageHeadClient({ title, line, action }: { title: string; line?: string; action?: ReactNode }) {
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

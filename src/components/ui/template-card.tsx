import { Icon } from "./icon";
import { cx } from "@/lib/cx";

/** "Start from our template": every bulk import offers a ready file with the right columns and example rows. */
export function TemplateCard({ href, file, columns, className }: { href: string; file: string; columns: string; className?: string }) {
  return (
    <div className={cx("flex items-center gap-4 rounded-md border border-border bg-bg p-4", className)}>
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-md bg-subtle text-fg">
        <Icon name="list" size={22} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="vx-body-md-strong text-fg">Start from our template</span>
        <span className="vx-caption text-muted">{columns}. Open it in Excel or Google Sheets, fill it in, then save as CSV.</span>
      </span>
      <a href={href} download={file} className="vx-press flex h-10 shrink-0 items-center gap-1.5 rounded-sm border border-border-strong px-3 vx-body-md-strong text-fg hover:bg-subtle">
        <Icon name="download" size={18} />
        <span className="max-sm:hidden">Download</span>
      </a>
    </div>
  );
}

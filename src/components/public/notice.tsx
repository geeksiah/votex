import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";

// Voting paused, closed or not started: one calm line above the content, never a blocking wall.
export function Notice({ title, line, className, tone = "neutral" }: { title: string; line: string; className?: string; tone?: "neutral" | "warning" }) {
  return (
    <div role="status" className={cx("flex items-start gap-3 rounded-md p-4", tone === "warning" ? "bg-warning-bg" : "bg-subtle", className)}>
      <Icon name="alert" size={20} className={cx("mt-px shrink-0", tone === "warning" ? "text-warning-fg" : "text-muted")} />
      <div className="flex flex-col gap-0.5">
        <p className="vx-body-md-strong text-fg">{title}</p>
        <p className="vx-caption text-muted">{line}</p>
      </div>
    </div>
  );
}

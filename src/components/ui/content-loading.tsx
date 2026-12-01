// The page area while a section loads inside the event frame: a heading and cards that shimmer, so the
// screen never goes blank. Shows after 0.15 s so quick pages do not flash. Screen readers hear "Loading".
export function ContentLoading({ rows = 3 }: { rows?: number }) {
  const bone = "rounded-md bg-[linear-gradient(90deg,var(--vx-color-subtle)_0%,var(--vx-color-border)_50%,var(--vx-color-subtle)_100%)] bg-[length:200%_100%] animate-[vx-shimmer_1.4s_linear_infinite] motion-reduce:animate-none";
  return (
    <div role="status" aria-live="polite" className="flex flex-1 flex-col gap-5 px-5 pt-6 pb-10 opacity-0 animate-[vx-appear_200ms_ease-out_150ms_forwards] md:px-8 md:pt-8">
      <span className="sr-only">Loading</span>
      <div className="flex items-start gap-4">
        <div className="flex flex-1 flex-col gap-2.5">
          <span className={`h-8 w-48 ${bone}`} />
          <span className={`h-4 w-72 max-w-full ${bone}`} />
        </div>
        <span className={`hidden h-11 w-40 md:block ${bone}`} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`h-24 ${bone}`} />
        ))}
      </div>
      <div className="flex flex-col gap-0 rounded-md border border-border bg-bg p-4 md:p-5">
        {Array.from({ length: rows * 2 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 border-b border-border py-3.5 last:border-0">
            <span className={`size-10 shrink-0 rounded-full ${bone}`} />
            <span className="flex flex-1 flex-col gap-2">
              <span className={`h-4 w-1/3 ${bone}`} />
              <span className={`h-3 w-1/4 ${bone}`} />
            </span>
            <span className={`h-5 w-16 ${bone}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

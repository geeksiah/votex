import { PageLoading } from "@/components/ui/page-loading";

// Public pages: the loading bar plus a quiet skeleton of the header and photo grid.
export default function Loading() {
  return (
    <div className="flex min-h-dvh flex-col bg-bg" aria-busy="true">
      <PageLoading />
      <div className="mx-auto flex h-[72px] w-full max-w-[1280px] items-center gap-3 border-b border-border px-5 md:px-8">
        <span className="vx-skeleton size-10 !rounded-[10px]" />
        <span className="flex flex-col gap-1.5">
          <span className="vx-skeleton h-4 w-44" />
          <span className="vx-skeleton h-3 w-28" />
        </span>
      </div>
      <div className="mx-auto w-full max-w-[1280px] px-5 pt-8 md:px-8">
        <span className="vx-skeleton block h-8 w-56" />
        <span className="vx-skeleton mt-3 block h-4 w-40" />
        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="vx-skeleton aspect-[4/5] !rounded-md" style={{ animationDelay: `${i * 60}ms` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

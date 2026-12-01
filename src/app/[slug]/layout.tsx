import type { ReactNode } from "react";
import { getPublicEvent } from "@/lib/public-event";

// Every event page: a draft opened by its own team shows a "Preview" bar, so it is never mistaken for
// the live page. Everyone else gets "not found" for drafts (database rules).
export default async function EventLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return (
    <>
      {event.preview ? (
        <div role="status" className="sticky top-0 z-50 flex h-10 items-center justify-center gap-2 bg-fg px-4 text-center vx-caption-medium text-bg">
          <span aria-hidden className="size-1.5 rounded-full bg-warning-fg" />
          Preview · only your team can see this page until you publish
        </div>
      ) : null}
      {children}
    </>
  );
}

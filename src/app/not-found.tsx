import Link from "next/link";
import { Icon } from "@/components/ui/icon";

// One calm page for wrong links: old posters, typos, deleted events.
export default function NotFound() {
  return (
    <main className="vx-anim-rise flex min-h-dvh flex-col items-center justify-center gap-2 px-8 text-center">
      <span aria-hidden className="mb-3 grid size-16 place-items-center rounded-full bg-subtle text-fg">
        <Icon name="search" size={28} />
      </span>
      <h1 className="vx-heading-lg text-fg">Page not found</h1>
      <p className="max-w-[360px] vx-body-lg text-muted">Check the link, or ask the organiser for the right one.</p>
      <Link href="/" className="vx-press mt-5 rounded-sm px-3 py-2 vx-body-md-strong text-fg underline-offset-4 hover:underline">
        Go to Votex
      </Link>
    </main>
  );
}

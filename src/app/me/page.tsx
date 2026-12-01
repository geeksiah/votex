import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/ui/badges";
import { Icon } from "@/components/ui/icon";
import { requireContestant } from "@/lib/contestant-portal";
import { storageUrl } from "@/lib/event-metadata";
import { supabaseEnv } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Your contestant pages" };
export const dynamic = "force-dynamic";

// The contestant's pages across events. One page: straight to it.
export default async function MyPages() {
  const { supabase, email } = await requireContestant("/me");
  const { data } = await supabase.rpc("my_contestant_pages");
  const pages = (data as { contestant_id: string; name: string; code: string; photo_path: string | null; event_name: string; event_status: string }[] | null) ?? [];
  if (pages.length === 1) redirect(`/me/${pages[0]!.contestant_id}`);
  const env = supabaseEnv();
  return (
    <div className="flex min-h-dvh flex-col bg-bg md:bg-subtle">
      <header className="flex h-16 items-center gap-3 border-b border-border bg-bg px-6">
        <Wordmark />
        <span className="flex-1" />
        <form action="/sign-out" method="post">
          <button type="submit" className="vx-press rounded-sm px-2 py-2 vx-body-md-medium text-muted hover:text-fg">
            Sign out
          </button>
        </form>
      </header>
      <main className="mx-auto flex w-full max-w-[560px] flex-col gap-5 px-6 pt-8 pb-16">
        {pages.length ? (
          <>
            <h1 className="vx-heading-xl text-fg">Your pages</h1>
            <ul className="flex flex-col gap-3">
              {pages.map((p) => (
                <li key={p.contestant_id}>
                  <Link href={`/me/${p.contestant_id}`} className="vx-press flex items-center gap-4 rounded-lg border border-border bg-bg p-4 hover:border-border-strong">
                    {p.photo_path && env ? (
                      // eslint-disable-next-line @next/next/no-img-element -- contestant photos from Storage
                      <img src={storageUrl("contestant-photos", p.photo_path, env.url)} alt="" className="size-14 rounded-full object-cover" />
                    ) : (
                      <span aria-hidden className="size-14 rounded-full bg-subtle" />
                    )}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate vx-body-lg-strong text-fg">{p.name}</span>
                      <span className="truncate vx-caption text-muted">
                        {p.event_name} · {p.code}
                      </span>
                    </span>
                    <Icon name="chevron-right" size={20} className="text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="flex flex-col gap-3 md:rounded-lg md:border md:border-border md:bg-bg md:p-8">
            <h1 className="vx-heading-xl text-fg">No contestant page yet</h1>
            <p className="vx-body-lg text-muted">
              No published event has <span className="text-fg">{email}</span> as a contestant&apos;s email. Ask the organiser to add this email to your entry.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

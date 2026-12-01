import type { Metadata } from "next";
import Link from "next/link";
import { BrowserLayout } from "@/components/public/event-browser";
import { PublicHeader } from "@/components/public/public-header";
import { StatusBadge } from "@/components/ui/badges";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { getContestants, getPublicEvent, getResults, publicMetadata } from "@/lib/public-event";
import { dayTime, daysLeft, timeOnly } from "@/lib/when";
import { AutoRefresh, CategoryPicker, RankList, ResultsSidebar, TopThree } from "./results-parts";

// B5 · Results. Ranked bars in one colour, each with its share; exact votes on hover and in the table for
// screen readers. Phones: top three, then everyone. Desktop: categories on the left. Refreshes every 10 s.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return publicMetadata(event, { title: "Results", path: "/results" });
}

export default async function ResultsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ c?: string }> }) {
  const { slug } = await params;
  const { c } = await searchParams;
  const { event, categories } = await getPublicEvent(slug);
  const contestants = await getContestants(event.id);

  if (!event.showResults) {
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        <PublicHeader event={event} back={`/${event.slug}`} />
        <main className="vx-anim-rise mx-auto flex max-w-[420px] flex-1 flex-col items-center px-8 pt-20 text-center">
          <span aria-hidden className="grid size-16 place-items-center rounded-full bg-subtle text-fg">
            <Icon name="lock" size={28} />
          </span>
          <h1 className="mt-5 vx-heading-lg text-fg">Results show after voting closes</h1>
          <p className="mt-2 vx-body-lg text-muted">The organiser keeps the count private until the end.</p>
          {event.status === "live" ? (
            <ButtonLink href={`/${event.slug}`} className="mt-8">
              Vote now
            </ButtonLink>
          ) : null}
        </main>
      </div>
    );
  }

  const results = await getResults(event.id, contestants, event.type);
  const withVotes = (id: string) => (results.get(id) ?? []).reduce((a, r) => a + r.votes, 0);
  const category = categories.find((x) => x.id === c) ?? [...categories].sort((a, b) => withVotes(b.id) - withVotes(a.id))[0];
  const rows = category ? results.get(category.id) ?? [] : [];
  const total = rows.reduce((a, r) => a + r.votes, 0);
  const now = new Date();
  const closed = event.status === "closed";
  const badge = closed ? "closed" : event.status === "paused" ? "paused" : "live";

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <AutoRefresh seconds={closed ? 0 : 10} />
      <PublicHeader event={event} back={`/${event.slug}`} backMobileOnly />
      <BrowserLayout sidebar={<ResultsSidebar slug={event.slug} categories={categories} selectedId={category?.id} />}>
        {!category ? (
          <p className="py-20 text-center vx-body-lg text-muted">No results yet.</p>
        ) : (
          <div className="vx-anim-rise flex flex-col gap-5 md:gap-7">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <h1 className="vx-heading-xl text-fg lg:hidden">Results</h1>
                <h1 className="vx-heading-xl text-fg max-lg:hidden">{category.name}</h1>
                <StatusBadge status={badge} className="max-lg:ml-auto" />
              </div>
              <p className="vx-body-md text-muted lg:hidden">
                {closed ? "Final" : `Updated ${timeOnly(now)}`} · {new Intl.NumberFormat("en-GH").format(total)} votes
              </p>
            </div>
            <CategoryPicker slug={event.slug} categories={categories} selectedId={category.id} className="lg:hidden" />

            {/* Desktop key numbers */}
            <div className="grid grid-cols-3 gap-4 max-lg:hidden">
              <Stat label="Total votes" value={new Intl.NumberFormat("en-GH").format(total)} note={closed ? "Final" : `Updated ${timeOnly(now)}`} />
              <Stat label={closed ? "Winner" : "Leading"} value={rows[0] && rows[0].votes > 0 ? rows[0].name : "No votes yet"} note={rows[0] && total ? `${Math.round((rows[0].votes / total) * 100)}% · ${new Intl.NumberFormat("en-GH").format(rows[0].votes)} votes` : "—"} />
              <Stat
                label={closed ? "Voting closed" : "Voting closes"}
                value={event.closesAt ? dayTime(event.closesAt).replace(/^\w+ /, "") : "—"}
                note={closed ? "Results are final" : event.closesAt ? `${daysLeft(event.closesAt, now)} days left` : ""}
              />
            </div>

            <TopThree rows={rows} total={total} className="lg:hidden" />
            <div>
              <p className="mb-1 vx-caption-medium text-muted lg:hidden">All nominees</p>
              <RankList rows={rows} total={total} />
            </div>
            <p className="vx-caption text-muted max-lg:hidden">Hover a bar to see exact votes.</p>
          </div>
        )}
      </BrowserLayout>
      {event.status === "live" && category ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-bg/95 px-5 pt-4 pb-[max(24px,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
          <ButtonLink href={`/${event.slug}/c/${category.id}`} block>
            Vote now
          </ButtonLink>
        </div>
      ) : null}
      <Link href={`/${event.slug}/live${category ? `?c=${category.id}` : ""}`} className="sr-only focus:not-sr-only">
        Open the live screen
      </Link>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border p-5">
      <p className="vx-caption-medium text-muted">{label}</p>
      <p className="truncate vx-heading-md text-fg tabular">{value}</p>
      <p className="truncate vx-caption text-muted">{note}</p>
    </div>
  );
}

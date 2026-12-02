import type { Metadata } from "next";
import { BrowserLayout, CategoryList, CodeBar, ContestantGrid, EventHero } from "@/components/public/event-browser";
import { Notice } from "@/components/public/notice";
import { ElectionStart } from "@/components/public/election-start";
import { NominatePage, NominationsTeaser } from "@/components/public/nominate-page";
import { TicketEventPage, TicketsTeaser } from "@/components/public/ticket-event";
import { getTicketTypes } from "@/lib/tickets";
import { PublicHeader } from "@/components/public/public-header";
import { getContestants, getPublicEvent, publicMetadata, votingBlock } from "@/lib/public-event";

// B1 · Event page. Phones: the list of categories, Vote by code pinned at the bottom. With one category
// the voter goes straight to its contestants. Tablet landscape and desktop: categories beside the first one.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return publicMetadata(event);
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event, categories } = await getPublicEvent(slug);
  if (event.type === "election") return <ElectionStart event={event} />;
  const types = await getTicketTypes(event.id);
  if (event.type === "tickets") return <TicketEventPage event={event} types={types} hasVoting={false} />;
  if (event.type === "nominations") return <NominatePage event={event} categories={categories} />;
  const contestants = await getContestants(event.id);
  const first = categories[0];
  const single = categories.length === 1;
  const block = votingBlock(event);
  const inFirst = first ? contestants.filter((k) => k.categoryIds.includes(first.id)) : [];

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader event={event} />
      <EventHero event={event} />
      <BrowserLayout sidebar={<CategoryList event={event} categories={categories} selectedId={first?.id} compact />}>
        {block ? <Notice title={block.title} line={block.line} className="mb-6" /> : null}
        <NominationsTeaser event={event} />
        <TicketsTeaser event={event} types={types} />
        {categories.length === 0 ? (
          <div className="flex flex-col items-center gap-1 py-20 text-center">
            <p className="vx-heading-md text-fg">Nothing to vote on yet</p>
            <p className="vx-body-md text-muted">Categories show here once the organiser adds them.</p>
          </div>
        ) : (
          <>
            <div className={single ? "" : "lg:hidden"}>{single ? <ContestantGrid event={event} category={first!} contestants={inFirst} /> : <CategoryList event={event} categories={categories} />}</div>
            {!single && first ? (
              <div className="max-lg:hidden">
                <ContestantGrid event={event} category={first} contestants={inFirst} />
              </div>
            ) : null}
          </>
        )}
      </BrowserLayout>
      {event.status === "live" ? <CodeBar slug={event.slug} /> : null}
    </div>
  );
}

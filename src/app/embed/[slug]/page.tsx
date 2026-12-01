import type { Metadata } from "next";
import { CategoryList } from "@/components/public/event-browser";
import { Notice } from "@/components/public/notice";
import { getContestants, getPublicEvent, votingBlock } from "@/lib/public-event";
import { EmbedCategory, EmbedPage, embedOptions, type EmbedSearch } from "./embed-parts";

// Embed · whole event (categories) or, with ?c=, one category. Options: ?theme=light|dark, ?bg=transparent.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return { title: { absolute: `Vote · ${event.name}` } };
}

export default async function EmbedEventPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<EmbedSearch> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event, categories } = await getPublicEvent(slug);
  const opts = embedOptions(sp);
  const picked = categories.find((c) => c.id === sp.c) ?? (categories.length === 1 ? categories[0] : undefined);
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");

  // Ballots open in their own tab: the voter's code and session must not live inside another site.
  // Ballots, nominations and tickets open in their own tab: codes, uploads and payments stay on Votex.
  const handoff =
    event.type === "election"
      ? event.status === "closed"
        ? { title: "Voting has closed", line: "See the results on the election page.", label: "See the results", path: "/results" }
        : { title: "Vote in this election", line: "Verify with the code we send you, then cast your ballot. It opens in a new tab.", label: "Open the ballot", path: "" }
      : event.type === "nominations"
        ? { title: "Nominate someone", line: "Tell the organiser who deserves an award. It opens in a new tab.", label: "Nominate", path: "/nominate" }
        : event.type === "tickets"
          ? { title: "Get tickets", line: "Choose your tickets and pay on Votex. It opens in a new tab.", label: "Get tickets", path: "/tickets" }
          : null;
  if (handoff)
    return (
      <EmbedPage event={event} opts={opts}>
        <div className="flex flex-col items-center gap-2 py-12 text-center">
          <p className="vx-heading-md text-fg">{handoff.title}</p>
          <p className="max-w-[340px] vx-body-md text-muted">{handoff.line}</p>
          <a href={`${site}/${event.slug}${handoff.path}`} target="_blank" rel="noopener" className="vx-press mt-4 inline-flex h-14 items-center justify-center rounded-md bg-primary px-6 vx-body-lg-strong text-on-primary">
            {handoff.label}
          </a>
        </div>
      </EmbedPage>
    );

  if (picked) {
    const contestants = (await getContestants(event.id)).filter((k) => k.categoryIds.includes(picked.id));
    return (
      <EmbedPage event={event} opts={opts}>
        <EmbedCategory event={event} category={picked} contestants={contestants} opts={opts} />
      </EmbedPage>
    );
  }

  const block = votingBlock(event);
  return (
    <EmbedPage event={event} opts={opts}>
      {block ? <Notice title={block.title} line={block.line} className="mb-5" /> : null}
      {categories.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-16 text-center">
          <p className="vx-heading-md text-fg">Nothing to vote on yet</p>
          <p className="vx-body-md text-muted">Check back soon.</p>
        </div>
      ) : (
        <CategoryList event={event} categories={categories} hrefBase={`/embed/${event.slug}`} hrefQuery={opts.qAll} />
      )}
    </EmbedPage>
  );
}

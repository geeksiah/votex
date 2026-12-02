import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BrowserLayout, CategoryList, ContestantGrid, Photo } from "@/components/public/event-browser";
import { PublicHeader } from "@/components/public/public-header";
import { getTicketTypes } from "@/lib/tickets";
import { FreeVote } from "@/components/public/free-vote";
import { VoteFlow } from "@/components/public/vote-flow";
import { pollState } from "@/app/[slug]/poll/actions";
import { Icon } from "@/components/ui/icon";
import { getContestants, getPublicEvent, publicMetadata, votingBlock, onlyForVoting } from "@/lib/public-event";

// A2 · Contestant (also Flow C: direct link or QR). Phones: a full page. Tablet landscape and desktop:
// the category stays behind and the vote panel slides in from the right.
export const dynamic = "force-dynamic";

type P = { params: Promise<{ slug: string; code: string }>; searchParams: Promise<{ c?: string }> };

async function load({ params, searchParams }: P) {
  const { slug, code } = await params;
  const { c } = await searchParams;
  const { event, categories } = await getPublicEvent(slug);
  onlyForVoting(event);
  const all = await getContestants(event.id);
  const contestant = all.find((k) => k.code === decodeURIComponent(code).toUpperCase());
  if (!contestant) notFound();
  const theirs = categories.filter((x) => contestant.categoryIds.includes(x.id));
  const category = theirs.find((x) => x.id === c) ?? (theirs.length === 1 ? theirs[0] : undefined);
  return { event, categories, all, contestant, theirs, category };
}

export async function generateMetadata(p: P): Promise<Metadata> {
  const { event, contestant } = await load(p);
  return publicMetadata(event, {
    title: `${contestant.name} (${contestant.code})`,
    description: `Vote for ${contestant.name} in ${event.name}. Code ${contestant.code}.`,
    // The wide share card: photo, name, code and link in one picture for WhatsApp and X previews.
    image: `${(process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "")}/${event.slug}/card/${encodeURIComponent(contestant.code)}?f=wide`,
    path: `/v/${contestant.code}`,
  });
}

export default async function VotePage(p: P) {
  const { event, categories, all, contestant, theirs, category } = await load(p);
  const block = votingBlock(event);

  // In several categories and none chosen yet: ask which one (one tap each).
  if (!category) {
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        <PublicHeader event={event} back={`/${event.slug}`} codeButton={false} />
        <main className="vx-anim-rise mx-auto flex w-full max-w-[560px] flex-col px-5 pt-8 pb-16">
          <div className="flex items-center gap-4">
            <Photo name={contestant.name} src={contestant.photoUrl} size="thumb" className="size-16" />
            <div className="flex flex-col gap-0.5">
              <h1 className="vx-heading-lg text-fg">{contestant.name}</h1>
              <p className="vx-body-md text-muted">Choose a category</p>
            </div>
          </div>
          <ul className="mt-6 flex flex-col">
            {theirs.map((x) => (
              <li key={x.id} className="border-b border-border">
                <Link
                  href={`/${event.slug}/v/${contestant.code}?c=${x.id}`}
                  className="vx-press -mx-2 flex items-center gap-3 rounded-sm px-2 py-4 hover:bg-subtle"
                >
                  <span className="flex-1 vx-body-lg-medium text-fg">{x.name}</span>
                  <Icon name="chevron-right" size={20} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </main>
      </div>
    );
  }

  const closeHref = `/${event.slug}/c/${category.id}`;
  const flow = (
    <>
      {event.type === "free_poll" ? (
        <FreeVote
          slug={event.slug}
          category={{ id: category.id, name: category.name }}
          contestant={{ id: contestant.id, name: contestant.name, code: contestant.code, photoUrl: contestant.photoUrl }}
          blocked={votingBlock(event)}
          closeHref={`/${event.slug}/c/${category.id}`}
          channel="web"
          initial={await pollState(event.slug, category.id)}
        />
      ) : (
        <VoteFlow
          slug={event.slug}
          currency={event.currency}
          quickPicks={event.quickPicks}
          defaultPick={event.defaultPick}
          category={{ id: category.id, name: category.name, priceMinor: category.priceMinor ?? 0 }}
          contestant={{ id: contestant.id, name: contestant.name, code: contestant.code, photoUrl: contestant.photoUrl }}
          blocked={block ?? (!category.priceMinor ? { title: "Voting is not set up", line: "This category has no price yet." } : null)}
          closeHref={`/${event.slug}/c/${category.id}`}
          ticketVotes={(await getTicketTypes(event.id)).some((t) => t.votesIncluded > 0)}
        />
      )}
    </>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader event={event} back={closeHref} backMobileOnly codeButton={false} />
      {/* Desktop: the category stays behind the panel */}
      <div className="hidden lg:flex lg:flex-1" aria-hidden>
        <BrowserLayout sidebar={<CategoryList event={event} categories={categories} selectedId={category.id} compact />}>
          <ContestantGrid event={event} category={category} contestants={all.filter((k) => k.categoryIds.includes(category.id))} activeCode={contestant.code} />
        </BrowserLayout>
      </div>
      <div className="flex flex-1 flex-col lg:fixed lg:inset-0 lg:z-40">
        <Link href={closeHref} scroll={false} aria-label="Close" tabIndex={-1} className="vx-anim-overlay absolute inset-0 hidden bg-fg/40 lg:block" />
        <section
          aria-label={`Vote for ${contestant.name}`}
          className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-4 lg:absolute lg:inset-y-0 lg:right-0 lg:w-[min(600px,46vw)] lg:max-w-none xl:w-[600px] 2xl:w-[680px] lg:overflow-y-auto lg:bg-bg lg:px-8 lg:pt-3 lg:pb-8 lg:shadow-[-8px_0_32px_rgb(0_0_0/0.12)] lg:vx-anim-panel"
        >
          {flow}
        </section>
      </div>
    </div>
  );
}

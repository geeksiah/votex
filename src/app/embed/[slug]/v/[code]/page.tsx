import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Photo } from "@/components/public/event-browser";
import { getTicketTypes } from "@/lib/tickets";
import { FreeVote } from "@/components/public/free-vote";
import { VoteFlow } from "@/components/public/vote-flow";
import { pollState } from "@/app/[slug]/poll/actions";
import { Icon } from "@/components/ui/icon";
import { getContestants, getPublicEvent, votingBlock } from "@/lib/public-event";
import { EmbedPage, embedOptions, href, type EmbedSearch } from "../../embed-parts";

// Embed · vote for one contestant. Same flow as the public site; payment opens in the host page's window.
export const dynamic = "force-dynamic";

type P = { params: Promise<{ slug: string; code: string }>; searchParams: Promise<EmbedSearch> };

async function load({ params, searchParams }: P) {
  const { slug, code } = await params;
  const sp = await searchParams;
  const { event, categories } = await getPublicEvent(slug);
  const contestant = (await getContestants(event.id)).find((k) => k.code === decodeURIComponent(code).toUpperCase());
  if (!contestant) notFound();
  const theirs = categories.filter((x) => contestant.categoryIds.includes(x.id));
  const category = theirs.find((x) => x.id === sp.c) ?? (theirs.length === 1 ? theirs[0] : undefined);
  return { event, contestant, theirs, category, opts: embedOptions(sp) };
}

export async function generateMetadata(p: P): Promise<Metadata> {
  const { event, contestant } = await load(p);
  return { title: { absolute: `${contestant.name} · ${event.name}` } };
}

export default async function EmbedVotePage(p: P) {
  const { event, contestant, theirs, category, opts } = await load(p);
  const home = href(`/embed/${event.slug}`, opts.qBase);

  // In several categories and none chosen yet: ask which one.
  if (!category) {
    return (
      <EmbedPage event={event} opts={opts} back={opts.all ? home : undefined}>
        <div className="vx-anim-rise mx-auto flex w-full max-w-[560px] flex-col">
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
                  href={href(`/embed/${event.slug}/v/${contestant.code}?c=${x.id}`, opts.q)}
                  className="vx-press -mx-2 flex items-center gap-3 rounded-sm px-2 py-4 hover:bg-subtle"
                >
                  <span className="flex-1 vx-body-lg-medium text-fg">{x.name}</span>
                  <Icon name="chevron-right" size={20} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </EmbedPage>
    );
  }

  const closeHref = href(`/embed/${event.slug}/c/${category.id}`, opts.q);
  const block = votingBlock(event);
  return (
    <EmbedPage event={event} opts={opts} back={closeHref} backClassName="lg:hidden">
      <section aria-label={`Vote for ${contestant.name}`} className="mx-auto flex w-full max-w-[560px] flex-col">
        {event.type === "free_poll" ? (
          <FreeVote
            slug={event.slug}
            category={{ id: category.id, name: category.name }}
            contestant={{ id: contestant.id, name: contestant.name, code: contestant.code, photoUrl: contestant.photoUrl }}
            blocked={votingBlock(event)}
            closeHref={closeHref}
            channel="embed"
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
            closeHref={closeHref}
            ticketVotes={(await getTicketTypes(event.id)).some((t) => t.votesIncluded > 0)}
            channel="embed"
          />
        )}
      </section>
    </EmbedPage>
  );
}

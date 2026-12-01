import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BallotFlow } from "@/components/public/election";
import { ElectionPage } from "@/components/public/election-page";
import { ballotGreeting, getBallot, getElectionSettings } from "@/lib/election";
import { getPublicEvent, publicMetadata } from "@/lib/public-event";
import { castBallot } from "./actions";

// B7 · Ballot (one position per screen) and Review. Needs a valid ballot session.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return { ...publicMetadata(event, { title: "Ballot" }), robots: { index: false } };
}

export default async function BallotPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  if (event.type !== "election") redirect(`/${slug}`);
  const greeting = await ballotGreeting(event.id);
  if (!greeting) redirect(`/${slug}`);
  const [positions, { allowSkip }] = await Promise.all([getBallot(event.id), getElectionSettings(event.id)]);
  return (
    <ElectionPage event={event} wide>
      <BallotFlow slug={slug} positions={positions} allowSkip={allowSkip} greeting={greeting} cast={castBallot.bind(null, slug)} />
    </ElectionPage>
  );
}

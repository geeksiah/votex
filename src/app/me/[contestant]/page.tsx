import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPortal, siteUrl } from "@/lib/contestant-portal";
import { dayTime } from "@/lib/when";
import { ContestantPage } from "./contestant-page";

export const metadata: Metadata = { title: "Your contestant page" };
export const dynamic = "force-dynamic";

// O17b · Contestant page: photo, votes and place (if allowed), share buttons and every way fans can vote.
export default async function MyContestantPage({ params }: { params: Promise<{ contestant: string }> }) {
  const { contestant } = await params;
  const p = await getPortal(contestant);
  if (!p) notFound();
  const e = p.event;
  const now = Date.now();
  const line =
    e.status === "closed" || (e.closesAt && new Date(e.closesAt).getTime() <= now)
      ? "Voting has closed"
      : e.status === "paused"
        ? "Voting is paused"
        : e.opensAt && new Date(e.opensAt).getTime() > now
          ? `Voting opens ${dayTime(e.opensAt)}`
          : e.closesAt
            ? `Voting closes ${dayTime(e.closesAt)}`
            : "Voting is open";
  return <ContestantPage p={p} statusLine={line} voteUrl={`${siteUrl()}/${e.slug}/v/${encodeURIComponent(p.code)}`} />;
}

import type { Metadata } from "next";
import { getContestants, getPublicEvent, getResults } from "@/lib/public-event";
import { qrSvg } from "@/lib/qr";
import { LiveScreen } from "./live-screen";

// B5 · Live results screen for TV and LED walls: 16:9, large type, high contrast, light or dark (?theme=).
// Four places per page; with more, pages turn every 10 s and the leader stays on the left. Refreshes itself.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Live results", robots: { index: false } };

export default async function LivePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ c?: string; theme?: string }> }) {
  const { slug } = await params;
  const { c, theme } = await searchParams;
  const { event, categories } = await getPublicEvent(slug);
  const contestants = await getContestants(event.id);
  const results = event.showResults ? await getResults(event.id, contestants, event.type) : new Map();
  const total = (id: string) => (results.get(id) ?? []).reduce((a: number, r: { votes: number }) => a + r.votes, 0);
  const category = categories.find((x) => x.id === c) ?? [...categories].sort((a, b) => total(b.id) - total(a.id))[0];
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
  const target = category ? `${site}/${event.slug}/c/${category.id}` : `${site}/${event.slug}`;
  const qr = await qrSvg(target);

  return (
    <LiveScreen
      dark={theme !== "light"}
      event={{ name: event.name, accent: event.accent, logoUrl: event.logoUrl, status: event.status, showResults: event.showResults }}
      category={category ? { name: category.name } : null}
      rows={category ? results.get(category.id) ?? [] : []}
      qr={qr}
      link={target.replace(/^https?:\/\//, "")}
    />
  );
}

import { CARD_SIZES, shareCard, type CardFormat } from "@/lib/share-card";
import { getContestants, getPublicEvent } from "@/lib/public-event";

// Public share card image for one contestant: /{event}/card/{code}?f=story|square|wide
export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string; code: string }> }) {
  const { slug, code } = await params;
  const raw = new URL(req.url).searchParams.get("f") ?? "story";
  const f: CardFormat = raw in CARD_SIZES ? (raw as CardFormat) : "story";
  const { event, categories } = await getPublicEvent(slug);
  const k = (await getContestants(event.id)).find((x) => x.code === decodeURIComponent(code).toUpperCase());
  if (!k) return new Response("Not found", { status: 404 });
  return shareCard(
    { name: k.name, code: k.code, photoUrl: k.photoUrl, categories: categories.filter((c) => k.categoryIds.includes(c.id)).map((c) => c.name), eventName: event.name, slug: event.slug, accent: event.accent },
    f,
  );
}

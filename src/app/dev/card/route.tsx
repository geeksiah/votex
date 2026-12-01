import { notFound } from "next/navigation";
import { CARD_SIZES, shareCard, type CardFormat } from "@/lib/share-card";

// Development only: a sample share card.
export async function GET(req: Request) {
  if (process.env.NODE_ENV !== "development") notFound();
  const u = new URL(req.url);
  const raw = u.searchParams.get("f") ?? "story";
  return shareCard(
    { name: "Kobby Asiedu", code: "AMA-001", photoUrl: `${u.origin}/dev-samples/cover-1.png`, categories: ["Best Afrobeats Song"], eventName: "Akoma Music Awards 2026", slug: "ama-2026", accent: "#c2410c" },
    raw in CARD_SIZES ? (raw as CardFormat) : "story",
  );
}

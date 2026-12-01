import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPortal, siteUrl } from "@/lib/contestant-portal";
import { ShareCards } from "./share-cards";

export const metadata: Metadata = { title: "Share cards" };
export const dynamic = "force-dynamic";

// O17b · Share cards: status (9:16), square and wide images with Share and Save.
export default async function CardsPage({ params }: { params: Promise<{ contestant: string }> }) {
  const { contestant } = await params;
  const p = await getPortal(contestant);
  if (!p || !p.shareCards) notFound();
  const base = `/${p.event.slug}/card/${encodeURIComponent(p.code)}`;
  return (
    <ShareCards
      back={`/me/${p.id}`}
      name={p.name}
      text={`Vote for ${p.name} at ${p.event.name}. Code ${p.code}. ${siteUrl()}/${p.event.slug}/v/${encodeURIComponent(p.code)}`}
      cards={[
        { key: "story", label: "Status", note: "WhatsApp status and Instagram stories", src: `${base}?f=story`, w: 1080, h: 1920 },
        { key: "square", label: "Square", note: "Instagram and Facebook posts", src: `${base}?f=square`, w: 1080, h: 1080 },
        { key: "wide", label: "Wide", note: "X, Facebook and link previews", src: `${base}?f=wide`, w: 1200, h: 630 },
      ]}
    />
  );
}

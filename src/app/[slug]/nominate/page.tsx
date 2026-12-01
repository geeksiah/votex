import type { Metadata } from "next";
import { NominatePage } from "@/components/public/nominate-page";
import { getPublicEvent, publicMetadata } from "@/lib/public-event";

// B6 · Nominate (any event with a nomination round).
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return publicMetadata(event, { title: "Nominate", description: `Nominate someone for ${event.name}.`, path: "/nominate" });
}

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ c?: string }> }) {
  const { slug } = await params;
  const { c } = await searchParams;
  const { event, categories } = await getPublicEvent(slug);
  return <NominatePage event={event} categories={categories} category={c} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getContestants, getPublicEvent } from "@/lib/public-event";
import { EmbedCategory, EmbedPage, embedOptions, href, type EmbedSearch } from "../../embed-parts";

// Embed · one category. Back to all categories only when the host embedded the whole event.
export const dynamic = "force-dynamic";

type P = { params: Promise<{ slug: string; categoryId: string }>; searchParams: Promise<EmbedSearch> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, categoryId } = await params;
  const { event, categories } = await getPublicEvent(slug);
  const c = categories.find((x) => x.id === categoryId);
  return { title: { absolute: c ? `${c.name} · ${event.name}` : event.name } };
}

export default async function EmbedCategoryPage({ params, searchParams }: P) {
  const { slug, categoryId } = await params;
  const opts = embedOptions(await searchParams);
  const { event, categories } = await getPublicEvent(slug);
  const category = categories.find((c) => c.id === categoryId);
  if (!category) notFound();
  const contestants = (await getContestants(event.id)).filter((k) => k.categoryIds.includes(category.id));

  return (
    <EmbedPage event={event} opts={opts} back={opts.all && categories.length > 1 ? href(`/embed/${event.slug}`, opts.qBase) : undefined}>
      <EmbedCategory event={event} category={category} contestants={contestants} opts={opts} />
    </EmbedPage>
  );
}

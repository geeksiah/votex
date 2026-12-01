import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BrowserLayout, CategoryList, CodeBar, ContestantGrid } from "@/components/public/event-browser";
import { Notice } from "@/components/public/notice";
import { PublicHeader } from "@/components/public/public-header";
import { getContestants, getPublicEvent, publicMetadata, votingBlock, onlyForVoting } from "@/lib/public-event";

// B2 · Category: contestants as photo cards (4:5), search by name or code.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string; categoryId: string }> }): Promise<Metadata> {
  const { slug, categoryId } = await params;
  const { event, categories } = await getPublicEvent(slug);
  const c = categories.find((x) => x.id === categoryId);
  return publicMetadata(event, { title: c?.name, path: `/c/${categoryId}` });
}

export default async function CategoryPage({ params }: { params: Promise<{ slug: string; categoryId: string }> }) {
  const { slug, categoryId } = await params;
  const { event, categories } = await getPublicEvent(slug);
  onlyForVoting(event);
  const category = categories.find((c) => c.id === categoryId);
  if (!category) notFound();
  const contestants = (await getContestants(event.id)).filter((k) => k.categoryIds.includes(category.id));
  const block = votingBlock(event);

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader event={event} back={categories.length > 1 ? `/${event.slug}` : undefined} />
      <BrowserLayout sidebar={<CategoryList event={event} categories={categories} selectedId={category.id} compact />}>
        {block ? <Notice title={block.title} line={block.line} className="mb-6" /> : null}
        <ContestantGrid event={event} category={category} contestants={contestants} />
      </BrowserLayout>
      {event.status === "live" ? <CodeBar slug={event.slug} /> : null}
    </div>
  );
}

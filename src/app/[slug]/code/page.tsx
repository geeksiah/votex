import type { Metadata } from "next";
import { PublicHeader } from "@/components/public/public-header";
import { getContestants, getPublicEvent, publicMetadata, onlyForVoting } from "@/lib/public-event";
import { CodeForm } from "./code-form";

// B4 · Vote by code: one field, any length. A wrong code says so right there.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return publicMetadata(event, { title: "Vote by code", path: "/code" });
}

export default async function CodePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  onlyForVoting(event);
  const codes = (await getContestants(event.id)).map((k) => k.code);
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader event={event} back={`/${event.slug}`} codeButton={false} />
      <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-5 pt-10 pb-8 md:pt-20">
        <CodeForm slug={event.slug} codes={codes} example={codes[0] ?? "AMA-001"} />
      </main>
    </div>
  );
}

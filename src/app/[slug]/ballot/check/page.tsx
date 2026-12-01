import type { Metadata } from "next";
import { ReceiptCheckForm } from "@/components/public/election";
import { ElectionPage } from "@/components/public/election-page";
import { getPublicEvent, publicMetadata } from "@/lib/public-event";
import { checkReceipt } from "../actions";

// Check that a ballot was counted, by its receipt. Never shows choices.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return publicMetadata(event, { title: "Check my receipt", path: "/ballot/check" });
}

export default async function CheckPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ r?: string }> }) {
  const { slug } = await params;
  const { r } = await searchParams;
  const { event } = await getPublicEvent(slug);
  return (
    <ElectionPage event={event} back={`/${slug}`}>
      <ReceiptCheckForm action={checkReceipt.bind(null, slug)} initial={r && /^[0-9A-Z-]{9}$/.test(r) ? r : undefined} />
    </ElectionPage>
  );
}

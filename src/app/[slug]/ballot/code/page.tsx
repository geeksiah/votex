import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ConfirmCodeForm } from "@/components/public/election";
import { ElectionPage } from "@/components/public/election-page";
import { getElectionSettings, pendingVoter } from "@/lib/election";
import { getPublicEvent, publicMetadata } from "@/lib/public-event";
import { confirmCode, resendCode } from "../actions";

// B7 · Enter the code.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return { ...publicMetadata(event, { title: "Enter the code" }), robots: { index: false } };
}

export default async function CodePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  if (event.type !== "election") redirect(`/${slug}`);
  const p = await pendingVoter(event.id);
  if (!p) redirect(`/${slug}`);
  const { registerLabel } = await getElectionSettings(event.id);
  return (
    <ElectionPage event={event} back={`/${slug}`}>
      <ConfirmCodeForm slug={slug} label={registerLabel} sentTo={p.sentTo} confirm={confirmCode.bind(null, slug)} resend={resendCode.bind(null, slug)} />
    </ElectionPage>
  );
}

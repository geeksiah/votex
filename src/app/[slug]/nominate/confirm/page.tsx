import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ElectionPage } from "@/components/public/election-page";
import { ConfirmNomination } from "@/components/public/nominate";
import { NOMINATION_REFERENCE } from "@/lib/nominations";
import { getPublicEvent } from "@/lib/public-event";
import { confirmNomination, resendNominationCode } from "../actions";

// B6 · Confirm the nominator's email.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Enter the code", robots: { index: false } };

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ r?: string; to?: string }> }) {
  const { slug } = await params;
  const { r, to } = await searchParams;
  const { event } = await getPublicEvent(slug);
  const ref = String(r ?? "").toUpperCase();
  if (!NOMINATION_REFERENCE.test(ref)) redirect(`/${slug}/nominate`);
  return (
    <ElectionPage event={{ ...event, type: "nominations" }} back={`/${slug}/nominate`}>
      <ConfirmNomination sentTo={to && to.length < 120 ? to : "your email"} confirm={confirmNomination.bind(null, slug, ref)} resend={resendNominationCode.bind(null, slug, ref)} />
    </ElectionPage>
  );
}

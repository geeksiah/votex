import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionArea, StateScreen } from "@/components/public/election";
import { ElectionPage } from "@/components/public/election-page";
import { AutoRefresh } from "@/app/[slug]/results/results-parts";
import { ButtonLink } from "@/components/ui/button";
import { NOMINATION_REFERENCE, getNominationSetup } from "@/lib/nominations";
import { getPublicEvent } from "@/lib/public-event";
import { settleReference } from "@/lib/settle";
import { dateOnly } from "@/lib/when";

// B6 · Nomination sent (and, with a fee, waiting for the payment to land).
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nomination sent", robots: { index: false } };

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ r?: string }> }) {
  const { slug } = await params;
  const ref = String((await searchParams).r ?? "").toUpperCase();
  if (!NOMINATION_REFERENCE.test(ref)) notFound();
  const { event, supabase } = await getPublicEvent(slug);
  const read = async () => ((await supabase.rpc("nomination_receipt", { p_reference: ref })).data as { status: string; nominee_name: string; category_name: string; event_slug: string }[] | null)?.[0];
  let n = await read();
  if (!n || n.event_slug !== event.slug) notFound();
  if (n.status === "pending_payment") {
    try {
      await settleReference(ref);
      n = (await read()) ?? n;
    } catch {
      // the webhook or the next refresh will settle it
    }
  }
  const setup = await getNominationSetup(event.id);
  const page = { ...event, type: "nominations" };
  if (n.status === "pending_payment")
    return (
      <ElectionPage event={page}>
        <AutoRefresh seconds={4} />
        <StateScreen tone="neutral" icon="phone" title="Confirming your payment" line="Approve the prompt on your phone if you paid with mobile money. This page updates by itself." />
      </ElectionPage>
    );
  if (n.status === "unverified") return null;
  return (
    <ElectionPage event={page}>
      <StateScreen
        tone="success"
        icon="check"
        title="Nomination sent"
        line={`${n.nominee_name} for ${n.category_name}. The organiser reviews every nomination.${setup.closesAt ? ` The shortlist comes out after ${dateOnly(setup.closesAt)}.` : ""}`}
      >
        <ActionArea>
          <ButtonLink href={`/${slug}/nominate`} block>
            Nominate someone else
          </ButtonLink>
          <Link href={`/${slug}`} className="vx-press flex h-11 items-center rounded-sm px-3 vx-body-md-strong text-fg hover:bg-subtle">
            Back to event
          </Link>
        </ActionArea>
      </StateScreen>
    </ElectionPage>
  );
}

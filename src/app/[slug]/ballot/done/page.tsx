import type { Metadata } from "next";
import Link from "next/link";
import { ActionArea, ReceiptCard, StateScreen } from "@/components/public/election";
import { ElectionPage } from "@/components/public/election-page";
import { ButtonLink } from "@/components/ui/button";
import { getPublicEvent, publicMetadata } from "@/lib/public-event";

// B7 · Vote cast: the secret receipt.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return { ...publicMetadata(event, { title: "Your vote is in" }), robots: { index: false } };
}

export default async function DonePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ r?: string }> }) {
  const { slug } = await params;
  const { r } = await searchParams;
  const { event } = await getPublicEvent(slug);
  const receipt = r && /^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(r) ? r : null;
  return (
    <ElectionPage event={event}>
      <StateScreen tone="success" icon="check" title="Your vote is in" line="Thank you for voting. Your choices are secret.">
        <div className="-mt-6 flex justify-center">{receipt ? <ReceiptCard receipt={receipt} /> : null}</div>
        <ActionArea>
          <ButtonLink href={`/${slug}`} block>
            Done
          </ButtonLink>
          <Link href={`/${slug}/ballot/check${receipt ? `?r=${receipt}` : ""}`} className="vx-press flex h-11 items-center rounded-sm px-3 vx-body-md-strong text-fg hover:bg-subtle">
            Check my receipt
          </Link>
        </ActionArea>
      </StateScreen>
    </ElectionPage>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicHeader } from "@/components/public/public-header";
import { showWhen } from "@/components/public/ticket-event";
import { TicketWallet } from "@/components/public/tickets";
import { getPublicEvent } from "@/lib/public-event";
import { qrSvg } from "@/lib/qr";
import { TICKET_REFERENCE, getTicketOrder } from "@/lib/tickets";

// B8 · Your tickets: confirming → one QR per ticket (swipe on phones), save and share. The reference is
// random and is the key to this page, like a vote receipt.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your tickets", robots: { index: false } };

export default async function TicketOrderPage({ params }: { params: Promise<{ slug: string; reference: string }> }) {
  const { slug, reference } = await params;
  const ref = reference.toUpperCase();
  if (!TICKET_REFERENCE.test(ref)) notFound();
  const { event } = await getPublicEvent(slug);
  const o = await getTicketOrder(ref);
  if (!o || o.slug !== event.slug) notFound();
  const tickets = await Promise.all(o.tickets.map(async (t) => ({ ...t, qr: await qrSvg(t.code) })));
  const when = [showWhen(event) || null, event.show.venue].filter(Boolean).join(" · ");
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader event={event} codeButton={false} className="print:hidden" />
      <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-5 pt-6 md:max-w-[880px] md:pt-10 [&_article]:md:inline-flex">
        <TicketWallet slug={event.slug} eventName={event.name} when={when} buyer={o.buyerName} tickets={tickets} status={o.status} reference={ref} failureReason={o.failureReason} hasVoting={event.type === "paid_voting"} />
      </main>
    </div>
  );
}

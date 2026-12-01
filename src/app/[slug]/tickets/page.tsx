import type { Metadata } from "next";
import { PublicHeader } from "@/components/public/public-header";
import { TicketEventPage, shopTypes } from "@/components/public/ticket-event";
import { TicketShop } from "@/components/public/tickets";
import { getPublicEvent, publicMetadata } from "@/lib/public-event";
import { getTicketTypes } from "@/lib/tickets";
import { dayTime } from "@/lib/when";

// B8 · Get tickets. Phones: the shop as a page. Desktop: the event with the shop card beside it.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  return publicMetadata(event, { title: "Tickets", path: "/tickets" });
}

export default async function TicketsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  const types = await getTicketTypes(event.id);
  const subtitle = [event.show.name ?? "Tickets", event.show.startsAt ? dayTime(event.show.startsAt) : null].filter(Boolean).join(" · ");
  return (
    <>
      <div className="max-md:hidden">
        <TicketEventPage event={event} types={types} hasVoting={event.type === "paid_voting"} />
      </div>
      <div className="flex min-h-dvh flex-col bg-bg md:hidden">
        <PublicHeader event={event} back={`/${event.slug}`} codeButton={false} />
        <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-5 pt-6">
          <TicketShop eventId={event.id} slug={event.slug} currency={event.currency} subtitle={subtitle} types={shopTypes(types)} />
        </main>
      </div>
    </>
  );
}

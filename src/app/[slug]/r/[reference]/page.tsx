import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicHeader } from "@/components/public/public-header";
import { storageUrl } from "@/lib/event-metadata";
import { getPublicEvent } from "@/lib/public-event";
import { supabaseEnv } from "@/lib/supabase/env";
import { Receipt, type ReceiptOrder } from "./receipt";

// A4 Confirming → A5 Done (or Declined / Cancelled / Still confirming). Also the receipt lookup page:
// the reference is random, so anyone holding it can see their own votes, nothing more.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your votes", robots: { index: false } };

export default async function ReceiptPage({ params }: { params: Promise<{ slug: string; reference: string }> }) {
  const { slug, reference } = await params;
  const ref = reference.toUpperCase();
  if (!/^VX-[0-9A-Z]{8}$/.test(ref)) notFound();
  const { supabase, event } = await getPublicEvent(slug);
  const { data } = await supabase.rpc("vote_order_status", { p_reference: ref });
  const o = (data as Record<string, unknown>[] | null)?.[0];
  if (!o || o.event_slug !== event.slug) notFound();
  const env = supabaseEnv();
  const order: ReceiptOrder = {
    reference: ref,
    status: o.status as ReceiptOrder["status"],
    votes: Number(o.votes),
    amountMinor: Number(o.amount_minor),
    currency: String(o.currency),
    paidWith: (o.paid_with as string | null) ?? null,
    paidAt: (o.paid_at as string | null) ?? null,
    failureReason: (o.failure_reason as string | null) ?? null,
    contestant: {
      name: String(o.contestant_name),
      code: String(o.contestant_code),
      photoUrl: o.photo_path && env ? storageUrl("contestant-photos", String(o.photo_path), env.url) : null,
    },
    categoryId: String(o.category_id),
    categoryName: String(o.category_name),
  };
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader event={event} codeButton={false} />
      <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-5 pt-8 md:pt-14">
        <Receipt slug={event.slug} showResults={event.showResults} order={order} />
      </main>
    </div>
  );
}

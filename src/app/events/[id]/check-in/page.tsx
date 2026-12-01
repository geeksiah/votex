import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireEvent } from "@/lib/organiser";
import { Scanner } from "./scanner";

export const metadata: Metadata = { title: "Check-in" };
export const dynamic = "force-dynamic";

// O11 / B8 · Scanner: any team member, any phone, no app. Full screen; the camera reads the ticket QR
// or the code is typed. Each scan says valid, already used, or not valid.
export default async function CheckInPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, event } = await requireEvent(id, `/events/${id}/check-in`);
  if (event.type === "election") notFound();
  const { data: stats } = await supabase.rpc("ticket_stats", { p_event: id });
  const totals = ((stats as { paid: number; checked_in: number }[] | null) ?? []).reduce((a, s) => ({ paid: a.paid + Number(s.paid), checkedIn: a.checkedIn + Number(s.checked_in) }), { paid: 0, checkedIn: 0 });
  return <Scanner eventId={id} eventName={event.name} live={event.status === "live" || event.status === "scheduled"} initial={totals} />;
}

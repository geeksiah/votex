import type { ReactNode } from "react";
import { EventFrame } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";

// One frame for every page of an event: the menu stays put while sections load.
export default async function EventLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, role, organiser, event } = await requireEvent(id, `/events/${id}/overview`);
  return (
    <EventFrame organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event}>
      {children}
    </EventFrame>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { PortalView } from "./portal-view";

export const metadata: Metadata = { title: "Contestant portal" };
export const dynamic = "force-dynamic";

// O17 · Contestant portal: what contestants can see, a share card preview, and invites by email.
export default async function PortalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/contestants/portal`);
  if (!["paid_voting", "free_poll"].includes(event.type)) notFound();
  const canEdit = role === "owner" || role === "admin";
  const [{ data: e }, { data: contacts }, { data: first }] = await Promise.all([
    supabase.from("events").select("slug, portal_show_votes, portal_show_rank, portal_share_cards, portal_show_ussd").eq("id", id).single(),
    canEdit
      ? supabase.from("contestant_contacts").select("email, invited_at, contestants!inner(event_id, deleted_at)").eq("contestants.event_id", id).is("contestants.deleted_at", null)
      : Promise.resolve({ data: [] as { email: string | null; invited_at: string | null }[] }),
    supabase.from("contestants").select("code").eq("event_id", id).is("deleted_at", null).order("created_at").limit(1),
  ]);
  const { count: total } = await supabase.from("contestants").select("id", { count: "exact", head: true }).eq("event_id", id).is("deleted_at", null);
  const withEmail = (contacts ?? []).filter((c) => c.email).length;
  const invited = (contacts ?? []).filter((c) => c.email && c.invited_at).length;
  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="contestants">
      <PortalView
        eventId={id}
        status={event.status}
        settings={{
          portal_show_votes: e?.portal_show_votes ?? true,
          portal_show_rank: e?.portal_show_rank ?? false,
          portal_share_cards: e?.portal_share_cards ?? true,
          portal_show_ussd: e?.portal_show_ussd ?? true,
        }}
        counts={{ total: total ?? 0, withEmail, invited }}
        previewSrc={first?.[0] && e ? `/${e.slug}/card/${encodeURIComponent(first[0].code)}?f=story` : null}
        canEdit={canEdit}
      />
    </EventShell>
  );
}

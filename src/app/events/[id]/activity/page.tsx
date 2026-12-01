import type { Metadata } from "next";
import { EventShell } from "@/components/dashboard/event-shell";
import { Icon } from "@/components/ui/icon";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { ActivityView } from "./activity-view";
import { FlagsPanel } from "./flags";
import { loadFlags } from "./flags-load";
import { readActivityFilter } from "./entries";
import { loadActivity } from "./load";

export const metadata: Metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

const PAGE = 50;
const MAX_SHOWN = 1000;

export default async function ActivityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ kind?: string; n?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/activity`);
  const shell = { organisation: organiser.name, person: { email: user.email, role: roleLabel[role] }, event, active: "activity" as const };

  if (role !== "owner" && role !== "admin") {
    return (
      <EventShell {...shell}>
        <div className="flex flex-1 flex-col px-5 pt-5 pb-8 md:px-6 md:pt-7 lg:px-7 lg:pt-8 xl:px-10">
          <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.015em] text-fg md:vx-heading-xl">Activity</h1>
          <div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
            <span aria-hidden className="grid size-16 place-items-center rounded-full bg-subtle text-fg md:bg-bg">
              <Icon name="lock" size={28} />
            </span>
            <h2 className="mt-3 vx-heading-lg text-fg">Owners and admins only</h2>
            <p className="max-w-[420px] vx-body-lg text-muted">Only owners and admins can see Activity.</p>
          </div>
        </div>
      </EventShell>
    );
  }

  const filter = readActivityFilter(sp.kind);
  const shown = Math.min(MAX_SHOWN, Math.max(PAGE, Math.ceil((Number(sp.n) || PAGE) / PAGE) * PAGE));
  const { entries, total, counts } = await loadActivity(supabase, {
    eventId: id,
    tenantId: organiser.id,
    userId: user.id,
    currency: event.currency,
    tz: countryZone(organiser.country).tz,
    filter,
    limit: shown,
  });

  const { data: team } = await supabase.rpc("team_members", { p_tenant: organiser.id });
  const names = new Map(((team as { user_id: string; email: string }[] | null) ?? []).map((m) => [m.user_id, m.email]));
  const flags = await loadFlags(supabase, id, countryZone(organiser.country).tz, names, user.id);

  return (
    <EventShell {...shell}>
      <ActivityView
        flags={flags.length ? <FlagsPanel eventId={id} flags={flags} /> : null}
        data={{ entries, total, counts, filter, shown, maxShown: MAX_SHOWN, exportUrl: `/events/${id}/activity/export` }}
      />
    </EventShell>
  );
}

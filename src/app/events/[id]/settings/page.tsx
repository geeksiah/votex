import type { Metadata } from "next";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { storageUrl } from "@/lib/event-metadata";
import { supabaseEnv } from "@/lib/supabase/env";
import { countryZone } from "@/lib/zoned-time";
import { siteHost } from "../../wizard/site-host";
import { ussdBaseCode } from "@/lib/ussd-server";
import { SettingsView, type SettingsData } from "./settings-view";

export const metadata: Metadata = { title: "Event settings" };
export const dynamic = "force-dynamic";

type Row = {
  slug: string;
  description: string | null;
  opens_at: string | null;
  closes_at: string | null;
  price_minor: number | null;
  quick_picks: number[] | null;
  default_pick: number;
  show_live_results: boolean;
  hide_results_last_hours: number | null;
  max_votes_per_phone: number | null;
  poll_limit: number;
  flag_unusual: boolean;
  poll_period: string;
  published_at: string | null;
  setup_step: number | null;
  ussd_enabled: boolean;
  ussd_code: string | null;
  cover_path: string | null;
  logo_path: string | null;
};

export default async function EventSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/settings`);
  const { data: e } = await supabase
    .from("events")
    .select("slug, description, opens_at, closes_at, price_minor, quick_picks, default_pick, show_live_results, hide_results_last_hours, max_votes_per_phone, poll_limit, poll_period, flag_unusual, published_at, setup_step, ussd_enabled, ussd_code, cover_path, logo_path")
    .eq("id", id)
    .single<Row>();
  if (!e) throw new Error("Event not found");

  const zone = countryZone(organiser.country);
  const env = supabaseEnv();
  const data: SettingsData = {
    id,
    type: event.type,
    status: event.status,
    name: event.name,
    description: e.description ?? "",
    slug: e.slug,
    host: siteHost(),
    currency: event.currency,
    published: e.published_at !== null,
    unfinishedSetup: event.status === "draft" && e.setup_step !== null,
    opensAt: e.opens_at,
    closesAt: e.closes_at,
    tz: zone.tz,
    tzLabel: zone.label,
    priceMinor: e.price_minor,
    quickPicks: e.quick_picks?.length ? e.quick_picks : [1, 10, 50, 100],
    defaultPick: e.default_pick,
    showLiveResults: e.show_live_results,
    hideLastHours: e.hide_results_last_hours,
    maxVotesPerPhone: e.max_votes_per_phone,
    pollLimit: e.poll_limit,
    flagUnusual: e.flag_unusual,
    pollPeriod: e.poll_period === "day" ? "day" : "event",
    ussdEnabled: e.ussd_enabled,
    tenantId: organiser.id,
    coverUrl: e.cover_path && env ? storageUrl("event-covers", e.cover_path, env.url) : null,
    logoUrl: e.logo_path && env ? storageUrl("event-logos", e.logo_path, env.url) : null,
    ussdCode: e.ussd_code,
    ussdBase: await ussdBaseCode(),
    ussdReady: (process.env.USSD_CALLBACK_SECRET ?? "").length >= 16,
    ussdAllowed: Boolean((await supabase.from("tenants").select("ussd_allowed").eq("id", organiser.id).maybeSingle<{ ussd_allowed: boolean }>()).data?.ussd_allowed),
    canEdit: role === "owner" || role === "admin",
    canDelete: role === "owner" && event.status === "draft",
  };

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="settings">
      {/* A status change (e.g. "Close voting now") starts the form again from the saved values. */}
      <SettingsView key={event.status} data={data} />
    </EventShell>
  );
}

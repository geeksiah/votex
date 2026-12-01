import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { dateTime } from "@/lib/when";
import { CompareView } from "./compare-view";

export const metadata: Metadata = { title: "Compare nominations" };
export const dynamic = "force-dynamic";

// O8 · "These may be the same person": the same name in the same category, side by side. Keep one; the
// others count as one with it.
export default async function ComparePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ n?: string }> }) {
  const { id } = await params;
  const { n } = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/nominations`);
  if (!n || !/^[0-9a-f-]{36}$/i.test(n)) notFound();
  const { tz } = countryZone(organiser.country);
  const { data: first } = await supabase.from("nominations").select("category_id, name_key").eq("id", n).eq("event_id", id).maybeSingle();
  if (!first) notFound();
  const [{ data: rows }, { data: fields }] = await Promise.all([
    supabase.from("nominations").select("id, nominee_name, answers, submitted_at, status").eq("event_id", id).eq("category_id", first.category_id).eq("name_key", first.name_key).in("status", ["to_review"]).order("submitted_at"),
    supabase.from("nomination_fields").select("id, label, kind").eq("event_id", id).order("position"),
  ]);
  const shown = (fields ?? []).filter((f) => f.kind !== "photo" && f.kind !== "file");
  const items = (rows ?? []).map((r) => ({
    id: r.id,
    name: r.nominee_name,
    received: r.submitted_at ? dateTime(r.submitted_at, tz) : "",
    rows: shown.map((f) => ({ label: f.label, value: (r.answers as Record<string, string>)[f.id] ?? "—" })),
  }));
  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="nominations">
      <CompareView eventId={id} items={items} initial={n} canEdit={role === "owner" || role === "admin"} />
    </EventShell>
  );
}

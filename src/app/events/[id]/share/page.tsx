import type { Metadata } from "next";
import { EventShell } from "@/components/dashboard/event-shell";
import { storageUrl } from "@/lib/event-metadata";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { supabaseEnv } from "@/lib/supabase/env";
import { dialString } from "@/lib/ussd";
import { ussdBaseCode } from "@/lib/ussd-server";
import { ShareView, type ShareData } from "./share-view";

export const metadata: Metadata = { title: "Share & embed" };
export const dynamic = "force-dynamic";

export default async function SharePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/share`);

  const [{ data: e }, { data: cats }, { data: people }] = await Promise.all([
    supabase.from("events").select("slug, ussd_enabled, ussd_code").eq("id", id).single<{ slug: string; ussd_enabled: boolean; ussd_code: string | null }>(),
    supabase.from("categories").select("id, name, group_name, visible").eq("event_id", id).is("deleted_at", null).order("position").order("created_at"),
    supabase
      .from("contestants")
      .select("id, name, code, photo_path, visible, category_entries(category_id)")
      .eq("event_id", id)
      .is("deleted_at", null)
      .order("name"),
  ]);
  if (!e) throw new Error("Event not found");

  // Only what voters can see gets a link: hidden categories and contestants are left out.
  const env = supabaseEnv();
  const categories = (cats ?? []).filter((c) => c.visible !== false).map((c) => ({ id: c.id as string, name: c.name as string, group: (c.group_name as string | null) ?? null }));
  const shownCats = new Set(categories.map((c) => c.id));
  const contestants = (people ?? [])
    .filter((p) => p.visible !== false)
    .map((p) => ({
      id: p.id as string,
      name: p.name as string,
      code: p.code as string,
      photoUrl: p.photo_path && env ? storageUrl("contestant-photos", p.photo_path, env.url) : null,
      categoryIds: ((p.category_entries as unknown as { category_id: string }[]) ?? []).map((x) => x.category_id).filter((c) => shownCats.has(c)),
    }));

  const data: ShareData = {
    eventId: id,
    slug: e.slug,
    site: (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, ""),
    published: event.status !== "draft",
    type: event.type,
    categories,
    contestants,
    hidden: (cats ?? []).length - categories.length + (people ?? []).length - contestants.length,
    ussdDial: e.ussd_enabled && e.ussd_code ? dialString(await ussdBaseCode(), e.ussd_code) : null,
  };

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="share">
      <ShareView data={data} />
    </EventShell>
  );
}

"use server";

import { revalidatePath } from "next/cache";
import { linkEmail, sendEmail } from "@/lib/email";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// O17 · Contestant portal settings and invites. Settings save with the organiser's session (owners and
// admins). Invites use a one-time sign-in link made with the service role, sent to contestants whose email
// the organiser added; the link opens their own page.

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const KEYS = ["portal_show_votes", "portal_show_rank", "portal_share_cards", "portal_show_ussd"] as const;
export type PortalKey = (typeof KEYS)[number];

export async function savePortalSetting(eventId: string, key: PortalKey, on: boolean): Promise<{ error?: string }> {
  if (!isId(eventId) || !KEYS.includes(key)) return { error: "Not saved" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { data, error } = await supabase.from("events").update({ [key]: on }).eq("id", eventId).select("id");
  if (error || !data?.length) return { error: "Only owners and admins can change this" };
  revalidatePath(`/events/${eventId}/contestants/portal`);
  return {};
}

export async function inviteContestants(eventId: string, onlyNew: boolean): Promise<{ error?: string; sent?: number; failed?: number }> {
  if (!isId(eventId)) return { error: "Event not found" };
  const supabase = await createClient();
  const admin = adminClient();
  if (!supabase || !admin) return { error: "Not set up yet" };
  const { data: e } = await supabase.from("events").select("id, name, status, tenant_id").eq("id", eventId).maybeSingle();
  if (!e) return { error: "Event not found" };
  if (e.status === "draft") return { error: "Publish the event first. Contestant pages open once it is published." };
  const { data: rows, error } = await supabase
    .from("contestant_contacts")
    .select("contestant_id, email, invited_at, contestants!inner(name, event_id, deleted_at, category_entries(categories(name)))")
    .eq("contestants.event_id", eventId)
    .is("contestants.deleted_at", null)
    .not("email", "is", null);
  if (error) return { error: "Only owners and admins can send invites" };
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
  let sent = 0;
  let failed = 0;
  for (const r of rows ?? []) {
    if (onlyNew && r.invited_at) continue;
    const k = r.contestants as unknown as { name: string; category_entries: { categories: { name: string } | null }[] };
    const cats = k.category_entries.map((x) => x.categories?.name).filter(Boolean).join(", ");
    const next = `/me/${r.contestant_id}`;
    const { data: link } = await admin.auth.admin.generateLink({ type: "magiclink", email: r.email!, options: { redirectTo: `${site}/auth/callback?next=${encodeURIComponent(next)}` } });
    const url = link?.properties?.action_link ?? `${site}/me/sign-in?next=${encodeURIComponent(next)}`;
    const ok = await sendEmail({
      to: r.email!,
      ...linkEmail({
        event: `From ${e.name} via Votex`,
        heading: `You are a nominee, ${k.name.split(/\s+/)[0]}`,
        line: `You are in ${cats || e.name}. Open your contestant page to get your vote link, code and share cards.`,
        button: "Open my page",
        url,
        footer: `The button signs you in. If it has expired, go to ${site}/me and sign in with this email.`,
      }),
    });
    if (ok) {
      sent++;
      await supabase.from("contestant_contacts").update({ invited_at: new Date().toISOString() }).eq("contestant_id", r.contestant_id);
    } else failed++;
  }
  revalidatePath(`/events/${eventId}/contestants/portal`);
  return { sent, failed };
}

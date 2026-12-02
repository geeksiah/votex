"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Event settings are saved through update_event_settings(), which applies the Lock rule (master plan §3):
// after voting opens, price, quick picks, dates, results and limits need a reason and are logged.

export type SettingsChanges = Partial<{
  name: string;
  description: string | null;
  slug: string;
  price_minor: number;
  quick_picks: number[];
  default_pick: number;
  opens_at: string | null;
  closes_at: string | null;
  show_live_results: boolean;
  hide_results_last_hours: number | null;
  max_votes_per_phone: number | null;
}>;

export type ActionResult = { error?: string; field?: string };

const KEYS = new Set([
  "name",
  "description",
  "slug",
  "price_minor",
  "quick_picks",
  "default_pick",
  "opens_at",
  "closes_at",
  "show_live_results",
  "hide_results_last_hours",
  "max_votes_per_phone",
]);

const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const friendly = (message: string) => (message.length < 90 && !/violates|syntax|column|relation|function/i.test(message) ? message : "Not saved. Try again.");

export async function saveSettings(eventId: string, changes: SettingsChanges, reason?: string): Promise<ActionResult> {
  if (!isId(eventId)) return { error: "Event not found" };
  const clean = Object.fromEntries(Object.entries(changes).filter(([k]) => KEYS.has(k)));
  if (!Object.keys(clean).length) return {};
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };

  if (typeof clean.slug === "string") {
    const { data: free } = await supabase.rpc("event_slug_available", { p_slug: clean.slug, p_event: eventId });
    if (!free) return { error: "This link is taken. Try another.", field: "slug" };
  }

  const { error } = await supabase.rpc("update_event_settings", {
    p_event: eventId,
    p_changes: clean,
    p_reason: reason?.trim().slice(0, 300) || null,
  });
  if (error) {
    if (error.code === "23505") return { error: "This link is taken. Try another.", field: "slug" };
    return { error: friendly(error.message) };
  }
  revalidatePath(`/events/${eventId}`, "layout");
  revalidatePath("/events");
  return {};
}

export async function closeVoting(eventId: string, reason: string): Promise<ActionResult> {
  if (!isId(eventId)) return { error: "Event not found" };
  if (reason.trim().length < 3) return { error: "Enter a reason" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { error } = await supabase.rpc("change_event_status", { p_event: eventId, p_to: "closed", p_reason: reason.trim().slice(0, 300) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}`, "layout");
  revalidatePath("/events");
  return {};
}

/** Drafts only, owners only (row-level security). The typed name must match. */
export async function deleteEvent(eventId: string, typedName: string): Promise<ActionResult> {
  if (!isId(eventId)) return { error: "Event not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { data: e } = await supabase.from("events").select("tenant_id, name, slug, status").eq("id", eventId).maybeSingle();
  if (!e) return { error: "Event not found" };
  if (typedName.trim() !== e.name) return { error: "Type the event name exactly", field: "confirm" };
  if (e.status !== "draft") return { error: "Only drafts can be deleted" };

  const { data: gone, error } = await supabase.from("events").delete().eq("id", eventId).select("id");
  if (error || !gone?.length) return { error: "Only owners can delete events" };
  await supabase.rpc("log_activity", {
    p_tenant: e.tenant_id,
    p_action: "event.deleted",
    p_target_type: "event",
    p_target_id: eventId,
    p_data: { name: e.name, slug: e.slug },
  });
  revalidatePath("/events");
  return {};
}

/** Free polls: votes per person per category and how often they come back. Logged once voting has opened. */
export async function saveFreeVotes(eventId: string, limit: number, period: "event" | "day", reason?: string): Promise<ActionResult> {
  if (!isId(eventId)) return { error: "Event not found" };
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return { error: "Choose 1 to 1,000 votes" };
  if (period !== "event" && period !== "day") return { error: "Choose how often" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { data: e } = await supabase.from("events").select("tenant_id, type, status, poll_limit, poll_period").eq("id", eventId).maybeSingle();
  if (!e || e.type !== "free_poll") return { error: "Event not found" };
  if (e.status === "closed") return { error: "Voting has closed" };
  const opened = e.status === "live" || e.status === "paused";
  if (opened && (!reason || reason.trim().length < 3)) return { error: "Enter a reason" };
  const { error } = await supabase.from("events").update({ poll_limit: limit, poll_period: period }).eq("id", eventId);
  if (error) return { error: /permission|row-level/i.test(error.message) ? "Only owners and admins can change settings" : friendly(error.message) };
  await supabase.rpc("log_activity", {
    p_tenant: e.tenant_id,
    p_action: "event.settings_changed",
    p_target_type: "event",
    p_target_id: eventId,
    p_reason: reason?.trim() || null,
    p_data: { event_id: eventId, field: "poll_limit", from: e.poll_limit, to: limit, period },
  });
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

export async function setFlagUnusual(eventId: string, on: boolean): Promise<ActionResult> {
  if (!isId(eventId)) return { error: "Event not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { data: e } = await supabase.from("events").select("tenant_id").eq("id", eventId).maybeSingle();
  if (!e) return { error: "Event not found" };
  const { data, error } = await supabase.from("events").update({ flag_unusual: on }).eq("id", eventId).select("id");
  if (error || !data?.length) return { error: "Only owners and admins can change settings" };
  await supabase.rpc("log_activity", { p_tenant: e.tenant_id, p_action: "event.settings_changed", p_target_type: "event", p_target_id: eventId, p_data: { event_id: eventId, field: "flag_unusual", to: on } });
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

/** USSD voting on or off. Saved straight away; the event gets its USSD code once it is published. */
export async function setUssd(eventId: string, on: boolean): Promise<ActionResult & { code?: string | null }> {
  if (!isId(eventId)) return { error: "Event not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { data: e } = await supabase.from("events").select("tenant_id, type").eq("id", eventId).maybeSingle();
  if (!e) return { error: "Event not found" };
  if (e.type !== "paid_voting") return { error: "USSD is for paid voting" };
  const { data, error } = await supabase.from("events").update({ ussd_enabled: on }).eq("id", eventId).select("ussd_code");
  if (error?.message.includes("Ask Votex")) return { error: error.message };
  if (error || !data?.length) return { error: "Only owners and admins can change settings" };
  await supabase.rpc("log_activity", { p_tenant: e.tenant_id, p_action: "event.settings_changed", p_target_type: "event", p_target_id: eventId, p_data: { event_id: eventId, field: "ussd_enabled", to: on } });
  revalidatePath(`/events/${eventId}`, "layout");
  return { code: (data[0] as { ussd_code: string | null }).ussd_code };
}

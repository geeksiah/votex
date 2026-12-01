"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Status changes go through the database function, which checks the change and writes Activity.
async function change(eventId: string, to: "scheduled" | "live" | "paused" | "closed", reason?: string): Promise<{ error?: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return { error: "Event not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { error } = await supabase.rpc("change_event_status", { p_event: eventId, p_to: to, p_reason: reason ?? null });
  if (error) return { error: error.message.length < 80 ? error.message : "Not saved. Try again." };
  revalidatePath(`/events/${eventId}`, "layout");
  revalidatePath("/events");
  return {};
}

export async function publishEvent(eventId: string, when: "set_time" | "now") {
  return change(eventId, when === "now" ? "live" : "scheduled");
}

export async function pauseVoting(eventId: string, reason: string) {
  return change(eventId, "paused", reason.slice(0, 300));
}

export async function openVoting(eventId: string) {
  return change(eventId, "live");
}

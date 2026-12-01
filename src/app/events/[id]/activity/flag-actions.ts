"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

/** Mark a fraud flag fine, hold its paid votes, or release held votes. The database checks the role. */
export async function reviewFlag(eventId: string, flagId: string, action: "fine" | "hold" | "release", note = ""): Promise<{ error?: string }> {
  if (!isId(eventId) || !isId(flagId) || !["fine", "hold", "release"].includes(action)) return { error: "Flag not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { error } = await supabase.rpc("review_fraud_flag", { p_flag: flagId, p_action: action, p_note: note.trim().slice(0, 300) || null });
  if (error) return { error: error.message.length < 100 && !/violates|syntax|function/i.test(error.message) ? error.message : "Not saved. Try again." };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

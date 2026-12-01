import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Joins every organiser that invited the signed-in person's email (O18). Returns how many were joined.
 * The database matches the email of the signed-in account only, so this is safe to call on any sign-in.
 */
export async function acceptMyInvites(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase.rpc("accept_my_invites");
  if (error) return 0;
  return typeof data === "number" ? data : 0;
}

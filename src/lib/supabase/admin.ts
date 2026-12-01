import "server-only";
import { createClient } from "@supabase/supabase-js";

// Server-only client with the service role. Used for exactly two jobs: crediting verified payments
// and saving the Paystack payout subaccount. Never import this into a page that renders user input
// into a query, and never send the key to the browser.
export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

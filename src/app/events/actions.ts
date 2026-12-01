"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Events list actions. Saved with the signed-in person's session: the database rules decide (owners and
// admins create events; only drafts can be deleted, by owners).

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

const COPY = [
  "type", "description", "cover_path", "logo_path", "accent", "currency", "price_minor", "quick_picks", "default_pick", "show_live_results",
  "hide_results_last_hours", "max_votes_per_phone", "venue", "voter_sign_in", "allow_blank_choice", "nominators", "nomination_fee_minor",
  "allow_self_nomination", "register_label", "register_group_label", "venue_address", "show_name",
] as const;

/** A new draft with the same look, settings, categories and rounds; no dates, contestants, votes or money. */
export async function duplicateEvent(eventId: string): Promise<{ error?: string; id?: string }> {
  if (!isId(eventId)) return { error: "Event not found" };
  const supabase = await createClient();
  if (!supabase) return { error: "Sign in again" };
  const { data: e } = await supabase.from("events").select("*").eq("id", eventId).maybeSingle();
  if (!e) return { error: "Event not found" };
  const row: Record<string, unknown> = { tenant_id: e.tenant_id, name: `${String(e.name).slice(0, 72)} (copy)` };
  for (const k of COPY) row[k] = e[k];

  let created: { id: string } | null = null;
  for (let n = 2; n < 40 && !created; n++) {
    const base = String(e.slug).replace(/-copy(-\d+)?$/, "").slice(0, 48);
    const slug = n === 2 ? `${base}-copy` : `${base}-copy-${n - 1}`;
    const { data, error } = await supabase.from("events").insert({ ...row, slug }).select("id").single();
    if (data) created = data;
    else if (error && !/duplicate|unique/i.test(error.message)) return { error: /row-level|permission/i.test(error.message) ? "Only owners and admins can create events" : "Not copied. Try again." };
  }
  if (!created) return { error: "Not copied. Try again." };

  const [{ data: cats }, { data: rounds }] = await Promise.all([
    supabase.from("categories").select("name, group_name, position, price_minor, visible").eq("event_id", eventId).is("deleted_at", null),
    supabase.from("rounds").select("id, position, name, mode, weight_pct, price_minor, advance_mode, advance_count").eq("event_id", eventId),
  ]);
  if (cats?.length) await supabase.from("categories").insert(cats.map((c) => ({ ...c, event_id: created!.id, tenant_id: e.tenant_id })));
  for (const r of rounds ?? []) {
    const { id: oldId, ...rest } = r;
    const { data: nr } = await supabase.from("rounds").insert({ ...rest, event_id: created.id, tenant_id: e.tenant_id }).select("id").single();
    if (nr && r.mode === "judges") {
      const { data: crit } = await supabase.from("judging_criteria").select("position, name, weight_pct").eq("round_id", oldId);
      if (crit?.length) await supabase.from("judging_criteria").insert(crit.map((c) => ({ ...c, round_id: nr.id, event_id: created!.id, tenant_id: e.tenant_id })));
    }
  }
  await supabase.rpc("log_activity", { p_tenant: e.tenant_id, p_action: "event.duplicated", p_target_type: "event", p_target_id: created.id, p_data: { from: eventId, name: row.name } });
  revalidatePath("/events");
  return { id: created.id };
}

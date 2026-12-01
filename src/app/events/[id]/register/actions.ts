"use server";

import { revalidatePath } from "next/cache";
import type { RegisterRow } from "@/lib/register";
import { createClient } from "@/lib/supabase/server";

// O10 · Voter register. Writes go through the signed-in person's session, so database rules decide:
// owners and admins only, free changes until voting opens, then only blocking with a reason.

export type RegisterResult = { error?: string; added?: number; skipped?: number };

const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const friendly = (m: string) =>
  /locked/i.test(m) ? "The register is locked while voting is open. Block a voter with a reason instead." : /duplicate/i.test(m) ? "Someone with this ID is already on the register." : m.length < 90 && !/violates|syntax|column|relation|function|policy/i.test(m) ? m : "Not saved. Try again.";

async function ctx(eventId: string) {
  if (!isId(eventId)) return null;
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: e } = await supabase.from("events").select("id, tenant_id, type").eq("id", eventId).maybeSingle();
  if (!e || e.type !== "election") return null;
  return { supabase, tenantId: e.tenant_id as string };
}

function clean(r: RegisterRow): RegisterRow | null {
  const member_id = String(r.member_id ?? "").trim().slice(0, 40);
  const name = String(r.name ?? "").trim().slice(0, 80) || member_id;
  if (!member_id) return null;
  const email = r.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email) ? r.email.trim().toLowerCase().slice(0, 254) : null;
  const phone = r.phone && /^\+?[0-9]{7,15}$/.test(r.phone) ? r.phone : null;
  return { member_id, name, group_name: r.group_name?.trim().slice(0, 60) || null, email, phone };
}

/** Adds a batch (the import sends 1,000 at a time). Rows whose ID is already on the register are skipped. */
export async function addVoters(eventId: string, rows: RegisterRow[]): Promise<RegisterResult> {
  const c = await ctx(eventId);
  if (!c) return { error: "Event not found" };
  if (!Array.isArray(rows) || rows.length > 1000) return { error: "Send at most 1,000 rows at a time" };
  const list = rows.map(clean).filter((r): r is RegisterRow => r !== null);
  if (!list.length) return { added: 0, skipped: rows.length };
  const { data: existing } = await c.supabase.from("register_voters").select("member_id").eq("event_id", eventId).in("member_id", list.map((r) => r.member_id));
  const have = new Set((existing ?? []).map((r) => r.member_id.toLowerCase()));
  const fresh = list.filter((r) => !have.has(r.member_id.toLowerCase()));
  if (fresh.length) {
    const { error } = await c.supabase.from("register_voters").insert(fresh.map((r) => ({ ...r, event_id: eventId, tenant_id: c.tenantId })));
    if (error) return { error: friendly(error.message) };
  }
  revalidatePath(`/events/${eventId}/register`);
  return { added: fresh.length, skipped: rows.length - fresh.length };
}

export async function addVoter(eventId: string, row: RegisterRow): Promise<RegisterResult> {
  const r = clean(row);
  if (!r) return { error: "Enter an ID" };
  const c = await ctx(eventId);
  if (!c) return { error: "Event not found" };
  const { error } = await c.supabase.from("register_voters").insert({ ...r, event_id: eventId, tenant_id: c.tenantId });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}/register`);
  return { added: 1 };
}

export async function updateVoter(eventId: string, voterId: string, row: RegisterRow): Promise<RegisterResult> {
  const r = clean(row);
  if (!r || !isId(voterId)) return { error: "Enter an ID" };
  const c = await ctx(eventId);
  if (!c) return { error: "Event not found" };
  const { error } = await c.supabase.from("register_voters").update(r).eq("id", voterId).eq("event_id", eventId);
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}/register`);
  return {};
}

export async function removeVoters(eventId: string, ids: string[]): Promise<RegisterResult> {
  const c = await ctx(eventId);
  if (!c) return { error: "Event not found" };
  const list = ids.filter(isId).slice(0, 5000);
  const { error } = await c.supabase.from("register_voters").delete().eq("event_id", eventId).in("id", list);
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}/register`);
  return {};
}

export async function setBlocked(eventId: string, voterId: string, blocked: boolean, reason: string): Promise<RegisterResult> {
  const c = await ctx(eventId);
  if (!c || !isId(voterId)) return { error: "Voter not found" };
  const { error } = await c.supabase.rpc("register_set_blocked", { p_voter: voterId, p_blocked: blocked, p_reason: reason });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}/register`);
  return {};
}

export async function saveRegisterSettings(eventId: string, s: { label?: string; groupLabel?: string | null; allowSkip?: boolean }): Promise<RegisterResult> {
  const c = await ctx(eventId);
  if (!c) return { error: "Event not found" };
  const patch: Record<string, unknown> = {};
  if (s.label !== undefined) patch.register_label = s.label.trim().slice(0, 30) || "Member ID";
  if (s.groupLabel !== undefined) patch.register_group_label = s.groupLabel?.trim().slice(0, 30) || null;
  if (s.allowSkip !== undefined) patch.allow_blank_choice = Boolean(s.allowSkip);
  const { error } = await c.supabase.from("events").update(patch).eq("id", eventId);
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}/register`);
  return {};
}

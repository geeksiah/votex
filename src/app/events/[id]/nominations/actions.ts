"use server";

import { revalidatePath } from "next/cache";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { FieldKind } from "@/lib/nominations";

// O8 · Review and form builder. Review goes through database functions that check the role
// (owners and admins) and log every decision. Form fields are saved under the same database rules.

const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const friendly = (m: string) => (m.length < 90 && !/violates|syntax|column|relation|function|policy/i.test(m) ? m : "Not saved. Try again.");
type R = { error?: string };

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Try again");
  return supabase;
}

/** Shortlist: the nominee becomes a contestant; their photo (if the form has one) becomes theirs. */
export async function shortlist(eventId: string, ids: string[]): Promise<R & { done?: number }> {
  const supabase = await db();
  let done = 0;
  for (const id of ids.filter(isId).slice(0, 200)) {
    const { data: contestant, error } = await supabase.rpc("shortlist_nomination", { p_nomination: id });
    if (error) return { error: friendly(error.message), done };
    done++;
    await copyPhoto(id, contestant as string);
  }
  revalidatePath(`/events/${eventId}`, "layout");
  return { done };
}

async function copyPhoto(nominationId: string, contestantId: string) {
  const admin = adminClient();
  if (!admin) return;
  const { data: n } = await admin.from("nominations").select("answers, event_id, tenant_id").eq("id", nominationId).single();
  const { data: k } = await admin.from("contestants").select("photo_path").eq("id", contestantId).single();
  if (!n || !k || k.photo_path) return;
  const { data: fields } = await admin.from("nomination_fields").select("id").eq("event_id", n.event_id).eq("kind", "photo");
  const answers = n.answers as Record<string, string>;
  const path = (fields ?? []).map((f) => answers[f.id]).find((p) => typeof p === "string" && /\.(jpg|png|webp)$/.test(p));
  if (!path) return;
  const { data: file } = await admin.storage.from("nomination-files").download(path);
  if (!file) return;
  const ext = path.split(".").pop()!;
  const to = `${n.tenant_id}/${n.event_id}/${contestantId}-${Date.now()}.${ext}`;
  const { error } = await admin.storage.from("contestant-photos").upload(to, file, { contentType: ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg" });
  if (!error) await admin.from("contestants").update({ photo_path: to }).eq("id", contestantId);
}

export async function reject(eventId: string, ids: string[], note: string): Promise<R & { done?: number }> {
  const supabase = await db();
  let done = 0;
  for (const id of ids.filter(isId).slice(0, 200)) {
    const { error } = await supabase.rpc("reject_nomination", { p_nomination: id, p_note: note || null });
    if (error) return { error: friendly(error.message), done };
    done++;
  }
  revalidatePath(`/events/${eventId}`, "layout");
  return { done };
}

export async function reopen(eventId: string, id: string): Promise<R> {
  if (!isId(id)) return { error: "Not found" };
  const { error } = await (await db()).rpc("reopen_nomination", { p_nomination: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

export async function merge(eventId: string, keep: string, others: string[]): Promise<R> {
  if (!isId(keep)) return { error: "Not found" };
  const { error } = await (await db()).rpc("merge_nominations", { p_keep: keep, p_others: others.filter(isId) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

// ---- Form builder ----

export type FieldInput = { id: string | null; kind: FieldKind; label: string; help: string | null; required: boolean; options: string[] };
const KINDS: FieldKind[] = ["short_text", "long_text", "number", "date", "choice", "photo", "file", "phone", "email", "link"];

/** Saves the whole form for the event (categoryId null) or one category, in order. */
export async function saveForm(eventId: string, categoryId: string | null, fields: FieldInput[]): Promise<R> {
  if (!isId(eventId) || (categoryId && !isId(categoryId))) return { error: "Not found" };
  if (fields.length > 40) return { error: "Up to 40 questions" };
  for (const f of fields) {
    if (!KINDS.includes(f.kind)) return { error: "Choose a field type" };
    if (!f.label.trim()) return { error: "Every question needs a name" };
    if (f.kind === "choice" && !f.options.some((o) => o.trim())) return { error: `Add choices to "${f.label}"` };
  }
  const supabase = await db();
  const { data: e } = await supabase.from("events").select("tenant_id").eq("id", eventId).maybeSingle();
  if (!e) return { error: "Not found" };
  let current = supabase.from("nomination_fields").select("id").eq("event_id", eventId);
  current = categoryId ? current.eq("category_id", categoryId) : current.is("category_id", null);
  const { data: existing } = await current;
  const keep = new Set(fields.map((f) => f.id).filter(Boolean));
  const gone = (existing ?? []).map((x) => x.id).filter((id) => !keep.has(id));
  if (gone.length) {
    const { error } = await supabase.from("nomination_fields").delete().in("id", gone);
    if (error) return { error: friendly(error.message) };
  }
  for (const [i, f] of fields.entries()) {
    const row = {
      kind: f.kind,
      label: f.label.trim().slice(0, 80),
      help: f.help?.trim().slice(0, 160) || null,
      required: f.required,
      options: f.kind === "choice" ? [...new Set(f.options.map((o) => o.trim().slice(0, 80)).filter(Boolean))].slice(0, 200) : null,
      position: i,
    };
    const { error } = f.id && isId(f.id) ? await supabase.from("nomination_fields").update(row).eq("id", f.id) : await supabase.from("nomination_fields").insert({ ...row, event_id: eventId, tenant_id: e.tenant_id, category_id: categoryId });
    if (error) return { error: friendly(error.message) };
  }
  revalidatePath(`/events/${eventId}/nominations`, "layout");
  return {};
}

export type WhoInput = { nominators: "anyone_code" | "invited"; allowlist: string[]; allowSelf: boolean; feeMinor: number | null; opensAt: string | null; closesAt: string | null; ownWindow: boolean };

export async function saveWho(eventId: string, w: WhoInput): Promise<R> {
  if (!isId(eventId)) return { error: "Not found" };
  const list = [...new Set(w.allowlist.map((x) => x.trim().toLowerCase()).filter((x) => /^@[a-z0-9.-]+\.[a-z]{2,}$/.test(x) || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))].slice(0, 5000);
  if (w.nominators === "invited" && !list.length) return { error: "Add at least one email or @domain" };
  if (w.feeMinor !== null && (!Number.isInteger(w.feeMinor) || w.feeMinor <= 0)) return { error: "Enter a fee, or turn the fee off" };
  if (w.ownWindow && w.opensAt && w.closesAt && new Date(w.closesAt) <= new Date(w.opensAt)) return { error: "Nominations must close after they open" };
  const patch: Record<string, unknown> = { nominators: w.nominators, nominator_allowlist: list, allow_self_nomination: w.allowSelf, nomination_fee_minor: w.feeMinor };
  if (w.ownWindow) {
    patch.nominations_open_at = w.opensAt;
    patch.nominations_close_at = w.closesAt;
  }
  const { error } = await (await db()).from("events").update(patch).eq("id", eventId);
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/events/${eventId}`, "layout");
  return {};
}

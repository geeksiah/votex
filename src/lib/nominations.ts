import "server-only";
import { cache } from "react";
import { createClient } from "./supabase/server";

// Nominations (Flow E). The form a nominator fills for a category: the category's own fields when it has
// any, otherwise the event's. Plus the window, fee and who may nominate.

export type FieldKind = "short_text" | "long_text" | "number" | "date" | "choice" | "photo" | "file" | "phone" | "email" | "link";
export type FormField = { id: string; categoryId: string | null; kind: FieldKind; label: string; help: string | null; required: boolean; options: string[] };

export type NominationSetup = {
  state: "open" | "not_open" | "closed" | "paused" | "none";
  opensAt: string | null;
  closesAt: string | null;
  feeMinor: number | null;
  allowSelf: boolean;
  invited: boolean;
  fields: FormField[];
  /** Categories that have their own form. */
  ownForms: string[];
  votingOpensAt: string | null;
  votingClosesAt: string | null;
};

export const getNominationSetup = cache(async (eventId: string): Promise<NominationSetup> => {
  const supabase = await createClient();
  const empty: NominationSetup = { state: "none", opensAt: null, closesAt: null, feeMinor: null, allowSelf: true, invited: false, fields: [], ownForms: [], votingOpensAt: null, votingClosesAt: null };
  if (!supabase) return empty;
  const [{ data: e }, { data: state }, { data: fields }] = await Promise.all([
    supabase.from("events").select("type, opens_at, closes_at, nominations_open_at, nominations_close_at, nomination_fee_minor, allow_self_nomination, nominators").eq("id", eventId).maybeSingle(),
    supabase.rpc("nominations_status", { p_event: eventId }),
    supabase.from("nomination_fields").select("id, category_id, kind, label, help, required, options, position").eq("event_id", eventId).order("position").order("created_at"),
  ]);
  if (!e) return empty;
  const list: FormField[] = (fields ?? []).map((f) => ({ id: f.id, categoryId: f.category_id, kind: f.kind as FieldKind, label: f.label, help: f.help, required: f.required, options: f.options ?? [] }));
  const nominationsOnly = e.type === "nominations";
  return {
    state: ((state as string | null) ?? "none") as NominationSetup["state"],
    opensAt: nominationsOnly ? e.opens_at : e.nominations_open_at,
    closesAt: nominationsOnly ? e.closes_at : e.nominations_close_at,
    feeMinor: e.nomination_fee_minor,
    allowSelf: e.allow_self_nomination,
    invited: e.nominators === "invited",
    fields: list,
    ownForms: [...new Set(list.filter((f) => f.categoryId).map((f) => f.categoryId!))],
    votingOpensAt: nominationsOnly ? null : e.opens_at,
    votingClosesAt: nominationsOnly ? null : e.closes_at,
  };
});

/** The fields a nominator fills for one category. */
export function fieldsFor(setup: Pick<NominationSetup, "fields" | "ownForms">, categoryId: string | null): FormField[] {
  return categoryId && setup.ownForms.includes(categoryId) ? setup.fields.filter((f) => f.categoryId === categoryId) : setup.fields.filter((f) => !f.categoryId);
}

export const NOMINATION_REFERENCE = /^NM-[0-9A-F]{12}$/;

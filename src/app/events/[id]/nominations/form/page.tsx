import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { FormBuilder } from "./form-builder";
import type { FieldKind } from "@/lib/nominations";

export const metadata: Metadata = { title: "Nomination form" };
export const dynamic = "force-dynamic";

// O8 · Form builder: the questions nominators answer (for every category, or a category's own form),
// and who can nominate, when, and for what fee.
export default async function FormPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; c?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/nominations/form`);
  if (!["nominations", "paid_voting", "free_poll"].includes(event.type)) notFound();
  const { tz } = countryZone(organiser.country);
  const [{ data: fields }, { data: cats }, { data: e }] = await Promise.all([
    supabase.from("nomination_fields").select("id, category_id, kind, label, help, required, options").eq("event_id", id).order("position").order("created_at"),
    supabase.from("categories").select("id, name").eq("event_id", id).is("deleted_at", null).order("position").order("created_at"),
    supabase.from("events").select("type, opens_at, closes_at, nominations_open_at, nominations_close_at, nominators, nominator_allowlist, allow_self_nomination, nomination_fee_minor").eq("id", id).single(),
  ]);
  const all = (fields ?? []).map((f) => ({ id: f.id as string | null, categoryId: f.category_id as string | null, kind: f.kind as FieldKind, label: f.label, help: f.help, required: f.required, options: f.options ?? [] }));
  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="nominations">
      <FormBuilder
        eventId={id}
        currency={event.currency}
        tz={tz}
        tab={sp.tab === "who" ? "who" : "form"}
        categories={cats ?? []}
        initialScope={cats?.some((c) => c.id === sp.c) ? sp.c! : null}
        fields={all}
        canEdit={role === "owner" || role === "admin"}
        who={{
          nominators: (e?.nominators ?? "anyone_code") as "anyone_code" | "invited",
          allowlist: e?.nominator_allowlist ?? [],
          allowSelf: e?.allow_self_nomination ?? true,
          feeMinor: e?.nomination_fee_minor ?? null,
          opensAt: (e?.type === "nominations" ? e?.opens_at : e?.nominations_open_at) ?? null,
          closesAt: (e?.type === "nominations" ? e?.closes_at : e?.nominations_close_at) ?? null,
          ownWindow: e?.type !== "nominations",
          votingOpensAt: e?.type === "nominations" ? null : (e?.opens_at ?? null),
        }}
      />
    </EventShell>
  );
}

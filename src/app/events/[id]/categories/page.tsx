import type { Metadata } from "next";
import { EventShell } from "@/components/dashboard/event-shell";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { CategoriesView, type CategoryItem } from "./categories-view";

export const metadata: Metadata = { title: "Categories" };
export const dynamic = "force-dynamic";

export default async function CategoriesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { id } = await params;
  const { edit } = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/categories`);
  const [{ data: cats }, { count: contestants }, { data: totals }] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name, group_name, position, price_minor, visible, category_entries(count)")
      .eq("event_id", id)
      .is("deleted_at", null)
      .order("position")
      .order("created_at"),
    supabase.from("contestants").select("id", { count: "exact", head: true }).eq("event_id", id),
    supabase.from("vote_totals").select("category_id, votes").eq("event_id", id),
  ]);
  const votesBy = new Map<string, number>();
  for (const t of totals ?? []) votesBy.set(t.category_id, (votesBy.get(t.category_id) ?? 0) + Number(t.votes));

  const items: CategoryItem[] = (cats ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    group: c.group_name,
    position: c.position,
    priceMinor: c.price_minor,
    visible: c.visible,
    contestants: (c.category_entries as unknown as { count: number }[])[0]?.count ?? 0,
    votes: votesBy.get(c.id) ?? 0,
  }));

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="categories">
      <CategoriesView
        event={{ id: event.id, tenantId: organiser.id, status: event.status, type: event.type, currency: event.currency, priceMinor: event.priceMinor }}
        categories={items}
        contestants={contestants ?? 0}
        canEdit={role === "owner" || role === "admin"}
        initialEdit={edit}
      />
    </EventShell>
  );
}

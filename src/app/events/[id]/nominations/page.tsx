import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventShell } from "@/components/dashboard/event-shell";
import { getNominationSetup } from "@/lib/nominations";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { dateTime, dayTime, sameDay, timeOnly } from "@/lib/when";
import { NominationsView, type NominationItem } from "./nominations-view";

export const metadata: Metadata = { title: "Nominations" };
export const dynamic = "force-dynamic";

const PAGE = 100;
type Filter = "to_review" | "shortlisted" | "rejected" | "maybe_same";

// O8 · Nominations review: chips, search, the list, one nomination in detail with its answers.
export default async function NominationsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string; q?: string; n?: string; page?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, user, role, organiser, event } = await requireEvent(id, `/events/${id}/nominations`);
  if (!["nominations", "paid_voting", "free_poll"].includes(event.type)) notFound();
  const { tz } = countryZone(organiser.country);
  const filter: Filter = (["to_review", "shortlisted", "rejected", "maybe_same"] as const).find((f) => f === sp.f) ?? "to_review";
  const q = (sp.q ?? "").trim().slice(0, 60);
  const page = Math.max(0, Number(sp.page) || 0);

  const [{ data: counts }, { data: keys }, { data: fields }, setup] = await Promise.all([
    supabase.rpc("nomination_counts", { p_event: id }),
    supabase.from("nominations").select("category_id, name_key, status").eq("event_id", id).not("status", "in", "(merged,rejected)").limit(20000),
    supabase.from("nomination_fields").select("id, label, kind").eq("event_id", id),
    getNominationSetup(id),
  ]);
  const dupCount = new Map<string, number>();
  for (const k of keys ?? []) dupCount.set(`${k.category_id}|${k.name_key}`, (dupCount.get(`${k.category_id}|${k.name_key}`) ?? 0) + 1);
  const dupKeys = [...dupCount.entries()].filter(([, n]) => n > 1).map(([k]) => k.split("|")[1]!);

  let list = supabase
    .from("nominations")
    .select("id, reference, nominee_name, name_key, category_id, answers, self_nomination, nominator_email, status, submitted_at, review_note, merged_into, paid_with, categories(name)", { count: "exact" })
    .eq("event_id", id)
    .order("submitted_at", { ascending: false })
    .range(page * PAGE, page * PAGE + PAGE - 1);
  list = filter === "maybe_same" ? list.eq("status", "to_review").in("name_key", dupKeys.length ? dupKeys : ["-"]) : list.eq("status", filter);
  if (q) list = list.ilike("nominee_name", `%${q.replace(/[%_,()]/g, " ")}%`);
  const { data: rows, count } = await list;

  const now = new Date();
  const label = new Map((fields ?? []).map((f) => [f.id, f]));
  const items: NominationItem[] = await Promise.all(
    (rows ?? []).map(async (r) => {
      const answers = Object.entries(r.answers as Record<string, string>).filter(([k]) => label.has(k));
      const details = await Promise.all(
        answers.map(async ([k, v]) => {
          const f = label.get(k)!;
          if (f.kind === "photo" || f.kind === "file") {
            const { data } = await supabase.storage.from("nomination-files").createSignedUrl(v, 3600);
            return { label: f.label, value: f.kind === "photo" ? "Photo" : "File", url: data?.signedUrl ?? null, photo: f.kind === "photo" };
          }
          return { label: f.label, value: v, url: f.kind === "link" ? (/^https?:\/\//.test(v) ? v : `https://${v}`) : null, photo: false };
        }),
      );
      const email = r.nominator_email as string;
      const [u, d] = email.split("@");
      return {
        id: r.id,
        reference: r.reference,
        name: r.nominee_name,
        category: (r.categories as unknown as { name: string }).name,
        categoryId: r.category_id,
        status: r.status as NominationItem["status"],
        when: r.submitted_at ? (sameDay(r.submitted_at, now, tz) ? timeOnly(r.submitted_at, tz) : dateTime(r.submitted_at, tz)) : "",
        by: `${r.self_nomination ? "Self-nominated · " : ""}${u!.slice(0, 1)}•••@${d} · email checked${r.paid_with ? ` · paid with ${r.paid_with}` : ""}`,
        dupes: (dupCount.get(`${r.category_id}|${r.name_key}`) ?? 1) - 1,
        note: r.review_note,
        details,
      };
    }),
  );
  const c = (counts as { to_review: number; shortlisted: number; rejected: number; maybe_same: number; total: number }[] | null)?.[0];
  const canEdit = role === "owner" || role === "admin";
  const status =
    setup.state === "open" ? `Open until ${setup.closesAt ? dayTime(setup.closesAt, tz) : "you close them"}` : setup.state === "not_open" ? `Open ${setup.opensAt ? dayTime(setup.opensAt, tz) : "soon"}` : setup.state === "closed" ? "Closed" : setup.state === "paused" ? "Paused" : "Not set up";

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="nominations">
      <NominationsView
        eventId={id}
        filter={filter}
        query={q}
        counts={{ toReview: Number(c?.to_review ?? 0), shortlisted: Number(c?.shortlisted ?? 0), rejected: Number(c?.rejected ?? 0), maybeSame: Number(c?.maybe_same ?? 0), total: Number(c?.total ?? 0) }}
        statusLine={`${status} · ${Number(c?.total ?? 0)} received · ${Number(c?.to_review ?? 0)} to review`}
        items={items}
        count={count ?? 0}
        page={page}
        pageSize={PAGE}
        selected={items.some((x) => x.id === sp.n) ? sp.n! : null}
        canEdit={canEdit}
        notSetUp={setup.state === "none"}
      />
    </EventShell>
  );
}

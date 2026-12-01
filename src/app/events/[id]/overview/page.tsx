import type { Metadata } from "next";
import { EventShell } from "@/components/dashboard/event-shell";
import { formatMoney } from "@/lib/money";
import { paystackKey } from "@/lib/paystack";
import { requireEvent, roleLabel } from "@/lib/organiser";
import { countryZone } from "@/lib/zoned-time";
import { dateOnly, dateTime, dayRange, dayTime, dayYearTime, daysLeft, maskPayer, sameDay, timeOnly } from "@/lib/when";
import { OverviewClient } from "./overview-client";
import type { Check, OverviewData, OverviewState } from "./overview-view";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

type Row = {
  slug: string;
  opens_at: string | null;
  closes_at: string | null;
  paused_at: string | null;
  paused_by: string | null;
  pause_reason: string | null;
  price_minor: number | null;
};

export default async function OverviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ category?: string }> }) {
  const { id } = await params;
  const { category: pickedCategory } = await searchParams;
  const ctx = await requireEvent(id, `/events/${id}/overview`);
  const { supabase, user, role, organiser, event } = ctx;
  const { tz, label: tzLabel } = countryZone(organiser.country);
  const canEdit = role === "owner" || role === "admin";
  const base = `/events/${id}`;

  const [{ data: e }, { data: cats }, { data: problems }, { data: tenant }] = await Promise.all([
    supabase.from("events").select("slug, opens_at, closes_at, paused_at, paused_by, pause_reason, price_minor").eq("id", id).single<Row>(),
    supabase.from("categories").select("id, name, position, category_entries(count)").eq("event_id", id).is("deleted_at", null).order("position").order("created_at"),
    event.status === "draft" ? supabase.rpc("event_publish_problems", { p_event: id }) : Promise.resolve({ data: [] as string[] }),
    supabase.from("tenants").select("payout_label").eq("id", organiser.id).maybeSingle(),
  ]);
  if (!e) throw new Error("Event not found");

  const started = event.status === "live" || event.status === "paused" || event.status === "closed";
  const [{ data: statsRows }, { data: hourlyRows }, { data: totals }, { data: orders }, { data: team }] = await Promise.all([
    started ? supabase.rpc("event_overview_stats", { p_event: id }) : Promise.resolve({ data: null }),
    started ? supabase.rpc("event_hourly_votes", { p_event: id }) : Promise.resolve({ data: null }),
    started ? supabase.from("vote_totals").select("category_id, votes, contestants(name)").eq("event_id", id).order("votes", { ascending: false }) : Promise.resolve({ data: null }),
    started && event.type === "paid_voting"
      ? supabase.from("vote_orders").select("id, created_at, payer_key, votes, amount_minor, status, contestants(name)").eq("event_id", id).neq("status", "abandoned").order("created_at", { ascending: false }).limit(5)
      : Promise.resolve({ data: null }),
    event.status === "paused" && e.paused_by ? supabase.rpc("team_members", { p_tenant: organiser.id }) : Promise.resolve({ data: null }),
  ]);

  const { data: regRows } = event.type === "election" ? await supabase.rpc("register_stats", { p_event: id }) : { data: null };
  const { data: nomRows } = event.type === "nominations" ? await supabase.rpc("nomination_counts", { p_event: id }) : { data: null };
  const nom = (nomRows as { to_review: number; shortlisted: number; rejected: number; total: number }[] | null)?.[0];
  const { data: ticketRows } = event.type !== "election" ? await supabase.rpc("ticket_stats", { p_event: id }) : { data: null };
  const ticketList = (ticketRows as { quantity: number; paid: number; revenue_minor: number; checked_in: number }[] | null) ?? [];
  const tickets = ticketList.length
    ? ticketList.reduce((a, t) => ({ sold: a.sold + Number(t.paid), total: a.total + Number(t.quantity), revenueMinor: a.revenueMinor + Number(t.revenue_minor), checkedIn: a.checkedIn + Number(t.checked_in) }), { sold: 0, total: 0, revenueMinor: 0, checkedIn: 0 })
    : null;
  const election =
    event.type === "election"
      ? ((regRows as { registered: number; voted: number; blocked: number }[] | null) ?? []).reduce<{ registered: number; voted: number; blocked: number; registerUrl: string }>(
          (a, r) => ({ ...a, registered: a.registered + Number(r.registered), voted: a.voted + Number(r.voted), blocked: a.blocked + Number(r.blocked) }),
          { registered: 0, voted: 0, blocked: 0, registerUrl: `${base}/register` },
        )
      : null;

  const categories = (cats ?? []).map((c) => ({ id: c.id as string, name: c.name as string, entries: (c.category_entries as unknown as { count: number }[])[0]?.count ?? 0 }));
  const money = (m: number) => formatMoney({ minor: m, currency: event.currency });

  // ---- State and status lines ----
  let state: OverviewState;
  let statusLine: string;
  let phoneStatusLine: string;
  const now = new Date();
  if (event.status === "draft") {
    const p = new Set((problems as string[] | null) ?? []);
    const withEntries = categories.filter((c) => c.entries > 0).length;
    const checks: Check[] = [];
    checks.push(
      p.has("dates") || p.has("dates_past")
        ? {
            key: "dates",
            done: false,
            title: p.has("dates_past") ? "Move the closing date" : "Set the dates",
            detail: p.has("dates_past") ? "Voting would already be closed" : "When voting opens and closes",
            href: `${base}/setup`,
            action: "Set dates",
          }
        : { key: "dates", done: true, title: "Dates set", detail: dayRange(e.opens_at!, e.closes_at!, tz) },
    );
    if (event.type === "paid_voting") {
      checks.push(
        p.has("price")
          ? { key: "price", done: false, title: "Set a price", detail: "What one vote costs", href: `${base}/setup`, action: "Set price" }
          : { key: "price", done: true, title: "Price set", detail: `${money(e.price_minor ?? 0)} a vote` },
      );
    }
    if (["paid_voting", "free_poll", "election"].includes(event.type)) {
      checks.push(
        p.has("contestant")
          ? {
              key: "contestant",
              done: false,
              title: "Add a contestant to a category",
              detail: categories.length ? `${categories.length} ${categories.length === 1 ? "category" : "categories"}, no contestants yet` : "No categories yet",
              href: categories.length ? `${base}/contestants` : `${base}/categories`,
              action: categories.length ? "Add contestants" : "Add categories",
            }
          : { key: "contestant", done: true, title: "Contestants added", detail: `${withEntries} ${withEntries === 1 ? "category has" : "categories have"} contestants` },
      );
    }
    if (event.type === "nominations") {
      checks.push(
        p.has("category")
          ? { key: "category", done: false, title: "Add a category", detail: "Nominators choose one", href: `${base}/categories`, action: "Add categories" }
          : { key: "category", done: true, title: "Categories added", detail: `${categories.length} ${categories.length === 1 ? "category" : "categories"}` },
        { key: "form", done: true, title: "Nomination form", detail: "Check the questions nominators answer", href: `${base}/nominations/form`, action: "Check form" },
      );
    }
    if (event.type === "tickets") {
      checks.push(
        p.has("tickets")
          ? { key: "tickets", done: false, title: "Add a ticket type", detail: "Regular, VIP or a table", href: `${base}/tickets`, action: "Add tickets" }
          : { key: "tickets", done: true, title: "Tickets added", detail: `${ticketList.length} ${ticketList.length === 1 ? "type" : "types"} on sale` },
      );
    }
    if (event.type === "election") {
      checks.push(
        p.has("register")
          ? { key: "register", done: false, title: "Add the voter register", detail: "Only people on it can vote", href: `${base}/register`, action: "Add voters" }
          : { key: "register", done: true, title: "Voter register added", detail: `${election?.registered ?? 0} people can vote` },
      );
    }
    if (p.has("verification")) {
      checks.push({ key: "verification", done: false, title: "Verify your organisation", detail: "Votex checks who runs paid events", href: "/settings/verify", action: "Verify" });
    }
    if (p.has("criteria")) {
      checks.push({ key: "criteria", done: false, title: "Set the judging criteria", detail: "Weights must add up to 100%", href: `${base}/judges`, action: "Set criteria" });
    }
    if (p.has("payout") || ["paid_voting", "tickets"].includes(event.type)) {
      checks.push(
        p.has("payout")
          ? { key: "payout", done: false, title: "Add your payout account", detail: paystackKey() ? "Where vote money is paid out" : "Payments are not switched on for Votex yet", href: `/settings/payout?next=${encodeURIComponent(`${base}/overview`)}`, action: "Add account" }
          : { key: "payout", done: true, title: "Payout account added", detail: tenant?.payout_label ?? "Paystack" },
      );
    }
    const left = checks.filter((c) => !c.done).length;
    state = { kind: "draft", checks, opensAt: e.opens_at, opensLabel: e.opens_at ? dayYearTime(e.opens_at, tz) : null };
    statusLine = left ? `Not published · finish ${left} ${left === 1 ? "thing" : "things"} below to publish` : "Not published · ready to publish";
    phoneStatusLine = "Not published";
  } else if (event.status === "scheduled") {
    state = { kind: "scheduled", opensAt: e.opens_at!, opensLabel: dayYearTime(e.opens_at!, tz), opensLong: `${dayYearTime(e.opens_at!, tz).replace(", ", " · ")} · ${tzLabel.replace(/ \(.*\)$/, "")}` };
    statusLine = `Published · voting opens ${dayTime(e.opens_at!, tz)}`;
    phoneStatusLine = `Opens ${dayTime(e.opens_at!, tz)}`;
  } else if (event.status === "paused") {
    const by = e.paused_by === user.id ? "you" : ((team as { user_id: string; email: string }[] | null) ?? []).find((m) => m.user_id === e.paused_by)?.email ?? "a team member";
    const since = e.paused_at ? (sameDay(e.paused_at, now, tz) ? timeOnly(e.paused_at, tz) : dateTime(e.paused_at, tz)) : "";
    state = { kind: "paused", since, by, reason: e.pause_reason ?? "No reason given" };
    statusLine = `Voting is paused · since ${since}${e.paused_at && sameDay(e.paused_at, now, tz) ? " today" : ""}`;
    phoneStatusLine = `Paused since ${since}`;
  } else if (event.status === "closed") {
    state = { kind: "closed", closedLabel: e.closes_at ? dateTime(e.closes_at, tz) : "", closedShort: e.closes_at ? dateOnly(e.closes_at, tz) : "" };
    statusLine = `Voting closed ${e.closes_at ? dateTime(e.closes_at, tz) : ""} · results are final`;
    phoneStatusLine = `Closed ${e.closes_at ? dateOnly(e.closes_at, tz) : ""} · final`;
  } else {
    const left = e.closes_at ? daysLeft(e.closes_at, now) : null;
    state = { kind: "live", closesLabel: e.closes_at ? dayTime(e.closes_at, tz) : null };
    statusLine = e.closes_at ? `Voting is open · closes ${dayTime(e.closes_at, tz)}${left !== null ? ` · ${left} ${left === 1 ? "day" : "days"} left` : ""}` : "Voting is open";
    phoneStatusLine = e.closes_at ? `Closes ${dayTime(e.closes_at, tz)}${left !== null ? ` · ${left} ${left === 1 ? "day" : "days"} left` : ""}` : "Voting is open";
  }

  // ---- Numbers ----
  const s = (statsRows as { votes: number; votes_today: number; revenue_minor: number; after_fees_minor: number; voters: number; voters_today: number }[] | null)?.[0];
  const { data: pollRows } = started && event.type === "free_poll" ? await supabase.rpc("poll_stats", { p_event: id }) : { data: null };
  const poll = (pollRows as { voters: number; votes: number; today: number }[] | null)?.[0];
  const stats = started
    ? {
        votes: Number(s?.votes ?? 0),
        votesToday: Number(s?.votes_today ?? 0),
        revenueMinor: Number(s?.revenue_minor ?? 0),
        afterFeesMinor: Number(s?.after_fees_minor ?? 0),
        voters: Number(poll ? poll.voters : (s?.voters ?? 0)),
        votersToday: Number(s?.voters_today ?? 0),
      }
    : null;

  const hours = ((hourlyRows as { hour: string; votes: number }[] | null) ?? []).map((h) => ({ at: h.hour, votes: Number(h.votes) }));
  const hourly = hours.map((h, i) => ({
    label: `${timeOnly(h.at, tz)} – ${timeOnly(new Date(new Date(h.at).getTime() + 3_600_000), tz)}`,
    votes: h.votes,
    i,
  }));
  const axis = hours.length
    ? [0, 6, 12, 18].map((i) => timeOnly(hours[i]!.at, tz)).concat(event.status === "closed" ? timeOnly(hours[hours.length - 1]!.at, tz) : "Now")
    : [];

  // ---- Leaders: the chosen category, else the one with the most votes ----
  const byCat = new Map<string, { name: string; votes: number }[]>();
  for (const t of (totals as { category_id: string; votes: number; contestants: { name: string } | null }[] | null) ?? []) {
    const list = byCat.get(t.category_id) ?? [];
    list.push({ name: t.contestants?.name ?? "Contestant", votes: Number(t.votes) });
    byCat.set(t.category_id, list);
  }
  const catVotes = (cid: string) => (byCat.get(cid) ?? []).reduce((a, r) => a + r.votes, 0);
  const chosen =
    categories.find((c) => c.id === pickedCategory) ??
    [...categories].sort((a, b) => catVotes(b.id) - catVotes(a.id))[0];
  const leaders = started && chosen ? { categoryId: chosen.id, category: chosen.name, rows: (byCat.get(chosen.id) ?? []).slice(0, 4) } : null;

  const payments = ((orders as { id: string; created_at: string; payer_key: string | null; votes: number; amount_minor: number; status: string; contestants: { name: string } | null }[] | null) ?? []).map((o) => ({
    id: o.id,
    time: timeOnly(o.created_at, tz),
    voter: maskPayer(o.payer_key),
    contestant: o.contestants?.name ?? "",
    votes: o.votes,
    amountMinor: Number(o.amount_minor),
    status: (o.status === "paid" ? "paid" : o.status === "pending" ? "pending" : o.status === "refunded" ? "refunded" : "failed") as "paid" | "pending" | "failed" | "refunded",
  }));

  const { data: openFlags } =
    started && canEdit ? await supabase.from("fraud_flags").select("title, summary").eq("event_id", id).in("status", ["open", "held"]).order("level").order("created_at", { ascending: false }).limit(20) : { data: null };
  const data: OverviewData = {
    eventName: event.name,
    state,
    statusLine,
    phoneStatusLine,
    stats,
    tickets: tickets ? { sold: tickets.sold, total: tickets.total, revenueMinor: tickets.revenueMinor } : null,
    nominationsOnly: event.type === "nominations" ? { total: Number(nom?.total ?? 0), toReview: Number(nom?.to_review ?? 0), shortlisted: Number(nom?.shortlisted ?? 0), url: `${base}/nominations` } : null,
    ticketsOnly: event.type === "tickets" ? { ...(tickets ?? { sold: 0, total: 0, revenueMinor: 0, checkedIn: 0 }), url: `${base}/tickets` } : null,
    hourly,
    axis,
    leaders,
    categories: categories.map(({ id: cid, name }) => ({ id: cid, name })),
    payments,
    currency: event.currency,
    publicUrl: event.status === "draft" ? null : `/${e.slug}`,
    resultsUrl: `/${e.slug}/results`,
    transactionsUrl: `${base}/transactions`,
    canEdit,
    isPaidVoting: event.type === "paid_voting",
    isFreePoll: event.type === "free_poll",
    flags: openFlags?.length ? { open: openFlags.length, top: `${openFlags[0]!.title}: ${openFlags[0]!.summary}`, href: `${base}/activity` } : null,
    election,
    setup:
      event.status === "draft"
        ? [
            { href: `/${e.slug}`, title: "Preview event page", detail: "Only your team can see it", icon: "eye" as const },
            ...(event.type === "tickets"
              ? [{ href: `${base}/tickets`, title: "Tickets", detail: `${ticketList.length} ${ticketList.length === 1 ? "type" : "types"}`, icon: "ticket" as const }]
              : [
                  { href: `${base}/categories`, title: event.type === "election" ? "Positions" : "Categories", detail: `${categories.length} added`, icon: "list" as const },
                  {
                    href: `${base}/contestants`,
                    title: event.type === "election" ? "Candidates" : "Contestants",
                    detail: `${categories.reduce((n, c) => n + c.entries, 0)} entries`,
                    icon: "users" as const,
                  },
                ]),
            ...(event.type === "paid_voting" || event.type === "free_poll" ? [{ href: `${base}/judges`, title: "Judges", detail: "Optional · score entries", icon: "chart" as const }] : []),
            { href: `${base}/share`, title: "Share & embed", detail: "Link, QR code, website", icon: "share" as const },
            { href: `${base}/settings`, title: "Event settings", detail: "Dates, price, rules", icon: "settings" as const },
          ]
        : null,
  };

  return (
    <EventShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} event={event} active="overview">
      <OverviewClient eventId={id} data={data} />
    </EventShell>
  );
}

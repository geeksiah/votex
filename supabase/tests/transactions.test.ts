import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// O14 Transactions and O19 Activity: who reads orders and fees, and the event activity feed.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner, Akoma Events
const AMA = "44444444-4444-4444-8444-444444444444"; // finance at Akoma Events
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer at Akoma Events
const ESI = "22222222-2222-4222-8222-222222222222"; // owner, another organiser

let db: PGlite;
let akoma: string;
let eventId: string;
let otherEvent: string;
let categoryId: string;
let kobby: string;
let paidRef: string;
let wrongRef: string;

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const asService = async <T>(fn: () => Promise<T>) => {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
};

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, AMA, "ama@akomaevents.com");
  await addUser(db, YAW, "yaw@akomaevents.com");
  await addUser(db, ESI, "esi@kca.edu.gh");
  akoma = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await as(db, ESI, () => q(`select public.create_tenant('Kumasi Campus Awards')`));
  await as(db, KOFI, async () => {
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer'), ($1, $3, 'finance')`, [akoma, YAW, AMA]);
    eventId = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, price_minor, opens_at, closes_at)
       values ($1, 'paid_voting', 'Akoma Music Awards 2026', 'ama-2026', 100, now() - interval '1 hour', now() + interval '7 days') returning id`,
      [akoma],
    ))[0]!.id;
    otherEvent = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, price_minor, opens_at, closes_at)
       values ($1, 'paid_voting', 'Miss Ashanti 2026', 'miss-ashanti-2026', 200, now() - interval '1 hour', now() + interval '7 days') returning id`,
      [akoma],
    ))[0]!.id;
    categoryId = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Afrobeats Song') returning id`, [eventId, akoma]))[0]!.id;
    kobby = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, 'Kobby Asiedu') returning id`, [eventId, akoma]))[0]!.id;
    await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [categoryId, kobby, akoma]);
  });
  await q(`update public.tenants set payout_subaccount = 'ACCT_test123', payout_label = 'MTN MoMo ••• 318' where id = $1`, [akoma]);
  await as(db, KOFI, async () => {
    await q(`select public.change_event_status($1, 'scheduled')`, [eventId]);
    await q(`select public.change_event_status($1, 'paused', 'Checking late MTN MoMo payments')`, [eventId]);
    await q(`select public.change_event_status($1, 'live')`, [eventId]);
    await q(`select public.log_activity($1, 'category.price_changed', 'category', $2, 'Price set by the board', '{"from": null, "to": 200}'::jsonb)`, [akoma, categoryId]);
    // Belongs to the other event: never shows on this one.
    await q(`select public.log_activity($1, 'event.paused', 'event', $2, 'Other event', '{}'::jsonb)`, [akoma, otherEvent]);
  });

  paidRef = (await as(db, null, () => q<{ reference: string }>(`select * from public.start_vote_order($1, $2, 10, 'mobile_money')`, [categoryId, kobby])))[0]!.reference;
  wrongRef = (await as(db, null, () => q<{ reference: string }>(`select * from public.start_vote_order($1, $2, 5, 'card')`, [categoryId, kobby])))[0]!.reference;
  await asService(async () => {
    await q(`select public.credit_vote_order($1, 'T2001', 1000, 'GHS', now(), 'MTN MoMo · 024 ••• 318', '0240000318', 20, '{}')`, [paidRef]);
    await q(`select public.credit_vote_order($1, 'T2002', 100, 'GHS', now(), '', '', 0, '{}')`, [wrongRef]);
  });
});

describe("transactions", () => {
  it("the whole team reads the event's orders; other organisers and voters do not", async () => {
    expect((await as(db, YAW, () => q(`select reference from public.vote_orders where event_id = $1`, [eventId]))).length).toBe(2);
    expect(await as(db, ESI, () => q(`select reference from public.vote_orders where event_id = $1`, [eventId]))).toEqual([]);
    await expect(as(db, null, () => q(`select reference from public.vote_orders`))).rejects.toThrow(/permission denied/);
  });

  it("the Paystack fee is for owners, admins and finance only", async () => {
    const fee = (user: string) => as(db, user, () => q<{ provider_fee_minor: string }>(`select provider_fee_minor from public.payments where event_id = $1`, [eventId]));
    expect((await fee(KOFI)).map((r) => Number(r.provider_fee_minor))).toEqual([20]);
    expect((await fee(AMA)).map((r) => Number(r.provider_fee_minor))).toEqual([20]);
    expect(await fee(YAW)).toEqual([]);
    expect(await fee(ESI)).toEqual([]);
  });

  it("finds an order by the last digits of the phone", async () => {
    const rows = await as(db, KOFI, () => q<{ reference: string }>(`select reference from public.vote_orders where event_id = $1 and payer_key like '%318'`, [eventId]));
    expect(rows.map((r) => r.reference)).toEqual([paidRef]);
  });
});

describe("activity", () => {
  type Entry = { action: string; kind: string; reason: string | null; actor_id: string | null; target_id: string; total: string };
  const feed = (user: string, kind = "all", limit = 50) => as(db, user, () => q<Entry>(`select * from public.event_activity($1, $2, $3)`, [eventId, kind, limit]));

  it("shows owners everything about this event, newest first, and nothing from other events", async () => {
    const rows = await feed(KOFI);
    expect(rows.map((r) => r.action)).toEqual(["payment.mismatch", "category.price_changed", "event.opened", "event.paused", "event.published"]);
    expect(rows.find((r) => r.action === "event.paused")).toMatchObject({ reason: "Checking late MTN MoMo payments", actor_id: KOFI, kind: "voting" });
    expect(rows.find((r) => r.action === "payment.mismatch")).toMatchObject({ actor_id: null, kind: "money", target_id: wrongRef });
    expect(rows.every((r) => r.reason !== "Other event")).toBe(true);
    expect(Number(rows[0]!.total)).toBe(5);
  });

  it("filters by chip and limits with the full total", async () => {
    expect((await feed(KOFI, "money")).map((r) => r.action)).toEqual(["payment.mismatch", "category.price_changed"]);
    expect((await feed(KOFI, "changes")).length).toBe(0);
    const first = await feed(KOFI, "all", 2);
    expect(first.length).toBe(2);
    expect(Number(first[0]!.total)).toBe(5);
  });

  it("counts entries per chip", async () => {
    const counts = await as(db, KOFI, () => q<{ kind: string; entries: string }>(`select * from public.event_activity_counts($1) order by kind`, [eventId]));
    expect(counts.map((c) => [c.kind, Number(c.entries)])).toEqual([
      ["money", 2],
      ["voting", 3],
    ]);
  });

  it("finance, viewers and other organisers see nothing", async () => {
    expect(await feed(AMA)).toEqual([]);
    expect(await feed(YAW)).toEqual([]);
    expect(await feed(ESI)).toEqual([]);
    expect(await as(db, YAW, () => q(`select * from public.event_activity_counts($1)`, [eventId]))).toEqual([]);
    await expect(as(db, null, () => q(`select * from public.event_activity($1)`, [eventId]))).rejects.toThrow(/permission denied/);
  });

  it("sorts settings changes by the field that changed", async () => {
    const kind = async (action: string, data: object) => (await q<{ k: string }>(`select private.activity_kind($1, $2::jsonb) as k`, [action, JSON.stringify(data)]))[0]!.k;
    expect(await kind("event.settings_changed", { field: "price_minor" })).toBe("money");
    expect(await kind("event.settings_changed", { field: "closes_at" })).toBe("voting");
    expect(await kind("event.settings_changed", { field: "show_live_results" })).toBe("changes");
    expect(await kind("event.paused", {})).toBe("voting");
    expect(await kind("contestant.hidden", {})).toBe("changes");
  });

  it("the helpers cannot be called directly", async () => {
    await expect(as(db, KOFI, () => q(`select * from private.event_audit($1)`, [eventId]))).rejects.toThrow(/permission denied/);
  });
});

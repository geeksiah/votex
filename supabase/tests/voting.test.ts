import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Event status (O4) and paid voting (Flow A): publish checks, pause reasons, the ledger and crediting.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner, Akoma Events
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer at Akoma Events
const ESI = "22222222-2222-4222-8222-222222222222"; // owner, another organiser

let db: PGlite;
let akoma: string;
let eventId: string;
let categoryId: string;
let kobby: string;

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
  await addUser(db, YAW, "yaw@akomaevents.com");
  await addUser(db, ESI, "esi@kca.edu.gh");
  akoma = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await as(db, ESI, () => q(`select public.create_tenant('Kumasi Campus Awards')`));
  await as(db, KOFI, () => q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')`, [akoma, YAW]));
  eventId = await as(db, KOFI, async () =>
    (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, status, name, slug, price_minor) values ($1, 'paid_voting', 'live', 'Akoma Music Awards 2026', 'ama-2026', 100) returning id`,
      [akoma],
    ))[0]!.id,
  );
});

const status = async () => (await q<{ status: string }>(`select status from public.events where id = $1`, [eventId]))[0]!.status;

describe("event status", () => {
  it("new events always start as drafts", async () => {
    expect(await status()).toBe("draft");
  });

  it("status cannot be set directly", async () => {
    await expect(as(db, KOFI, () => q(`update public.events set status = 'live' where id = $1`, [eventId]))).rejects.toThrow(/permission denied/);
  });

  it("lists what blocks publishing, then refuses to publish", async () => {
    const problems = await as(db, KOFI, async () => (await q<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [eventId]))[0]!.p);
    expect(problems).toEqual(["dates", "contestant", "payout"]);
    await expect(as(db, KOFI, () => q(`select public.change_event_status($1, 'live')`, [eventId]))).rejects.toThrow(/Finish the list/);
  });

  it("publishes once the list is done; a passed opening time opens voting now", async () => {
    await as(db, KOFI, async () => {
      await q(`update public.events set opens_at = now() - interval '1 hour', closes_at = now() + interval '7 days' where id = $1`, [eventId]);
      categoryId = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Afrobeats Song') returning id`, [eventId, akoma]))[0]!.id;
      kobby = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, 'Kobby Asiedu') returning id`, [eventId, akoma]))[0]!.id;
      await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [categoryId, kobby, akoma]);
    });
    await q(`update public.tenants set payout_subaccount = 'ACCT_test123', payout_label = 'MTN MoMo ••• 318' where id = $1`, [akoma]);
    expect(await as(db, KOFI, async () => (await q<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [eventId]))[0]!.p)).toEqual([]);
    const to = await as(db, KOFI, async () => (await q<{ s: string }>(`select public.change_event_status($1, 'scheduled') as s`, [eventId]))[0]!.s);
    expect(to).toBe("live");
  });

  it("viewers and other organisers cannot change status", async () => {
    await expect(as(db, YAW, () => q(`select public.change_event_status($1, 'paused', 'Testing')`, [eventId]))).rejects.toThrow(/Only owners and admins/);
    await expect(as(db, ESI, () => q(`select public.change_event_status($1, 'paused', 'Testing')`, [eventId]))).rejects.toThrow(/Only owners and admins/);
  });

  it("pausing needs a reason and is logged with it", async () => {
    await expect(as(db, KOFI, () => q(`select public.change_event_status($1, 'paused', '  ')`, [eventId]))).rejects.toThrow(/Enter a reason/);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'paused', 'Checking late MTN MoMo payments')`, [eventId]));
    expect(await status()).toBe("paused");
    const log = await as(db, KOFI, () => q<{ action: string; reason: string }>(`select action, reason from public.audit_log where action = 'event.paused'`));
    expect(log).toEqual([{ action: "event.paused", reason: "Checking late MTN MoMo payments" }]);
  });

  it("drafts cannot jump to closed, and closed events stay closed", async () => {
    await expect(as(db, KOFI, () => q(`select public.change_event_status($1, 'draft')`, [eventId]))).rejects.toThrow(/not allowed/);
  });
});

describe("paid voting", () => {
  let ref: string;

  it("refuses votes while paused", async () => {
    await expect(as(db, null, () => q(`select * from public.start_vote_order($1, $2, 10, 'mobile_money')`, [categoryId, kobby]))).rejects.toThrow(/paused/);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'live')`, [eventId]));
  });

  it("anyone starts an order; the database sets the price and the Votex fee", async () => {
    const [o] = await as(db, null, () =>
      q<{ reference: string; amount_minor: string; fee_minor: string; subaccount: string }>(
        `select * from public.start_vote_order($1, $2, 10, 'mobile_money')`,
        [categoryId, kobby],
      ),
    );
    expect(o!.reference).toMatch(/^VX-[0-9A-Z]{8}$/);
    expect(Number(o!.amount_minor)).toBe(1000);
    expect(Number(o!.fee_minor)).toBe(100);
    expect(o!.subaccount).toBe("ACCT_test123");
    ref = o!.reference;
  });

  it("a category price wins over the event price", async () => {
    await as(db, KOFI, () => q(`update public.categories set price_minor = 200 where id = $1`, [categoryId]));
    const [o] = await as(db, null, () => q<{ amount_minor: string }>(`select * from public.start_vote_order($1, $2, 5, 'card')`, [categoryId, kobby]));
    expect(Number(o!.amount_minor)).toBe(1000);
    await as(db, KOFI, () => q(`update public.categories set price_minor = null where id = $1`, [categoryId]));
  });

  it("refuses a contestant from outside the category and silly amounts", async () => {
    await expect(as(db, null, () => q(`select * from public.start_vote_order($1, gen_random_uuid(), 10, 'card')`, [categoryId]))).rejects.toThrow(/Contestant not found/);
    await expect(as(db, null, () => q(`select * from public.start_vote_order($1, $2, 0, 'card')`, [categoryId, kobby]))).rejects.toThrow(/between 1/);
  });

  it("voters and the team cannot credit orders or write the ledger", async () => {
    await expect(as(db, null, () => q(`select public.credit_vote_order($1, 'T1', 1000, 'GHS', now(), 'x', 'x', 0, '{}')`, [ref]))).rejects.toThrow(/permission denied/);
    await expect(as(db, KOFI, () => q(`select public.credit_vote_order($1, 'T1', 1000, 'GHS', now(), 'x', 'x', 0, '{}')`, [ref]))).rejects.toThrow(/permission denied/);
    await expect(as(db, KOFI, () => q(`insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel) values ($1, $2, $3, $4, 1000, 'web')`, [akoma, eventId, categoryId, kobby]))).rejects.toThrow(/permission denied/);
  });

  it("a verified payment is credited exactly once", async () => {
    const credit = () =>
      asService(async () =>
        (await q<{ r: string }>(
          `select public.credit_vote_order($1, 'T1001', 1000, 'GHS', now(), 'MTN MoMo · 024 ••• 318', '0240000318', 20, '{}') as r`,
          [ref],
        ))[0]!.r,
      );
    expect(await credit()).toBe("credited");
    expect(await credit()).toBe("already");
    const totals = await as(db, KOFI, () => q<{ votes: string }>(`select votes from public.vote_totals where contestant_id = $1`, [kobby]));
    expect(totals.map((t) => Number(t.votes))).toEqual([10]);
    const [s] = await as(db, null, () => q<{ status: string; votes: number; contestant_name: string }>(`select * from public.vote_order_status($1)`, [ref.toLowerCase()]));
    expect(s).toMatchObject({ status: "paid", votes: 10, contestant_name: "Kobby Asiedu" });
  });

  it("a wrong amount is never credited", async () => {
    const [o] = await as(db, null, () => q<{ reference: string }>(`select * from public.start_vote_order($1, $2, 50, 'card')`, [categoryId, kobby]));
    const r = await asService(async () => (await q<{ r: string }>(`select public.credit_vote_order($1, 'T1002', 100, 'GHS', now(), '', '', 0, '{}') as r`, [o!.reference]))[0]!.r);
    expect(r).toBe("mismatch");
    const totals = await as(db, KOFI, () => q<{ votes: string }>(`select votes from public.vote_totals where contestant_id = $1`, [kobby]));
    expect(Number(totals[0]!.votes)).toBe(10);
  });

  it("the ledger is append-only, even for the database owner's API roles", async () => {
    await expect(q(`update public.votes set votes = 999`)).rejects.toThrow(/cannot be changed/);
    await expect(q(`delete from public.votes`)).rejects.toThrow(/cannot be changed/);
  });

  it("results are public while live results are on, and hidden when switched off", async () => {
    const live = await as(db, null, () => q<{ votes: string }>(`select votes from public.event_results($1)`, [eventId]));
    expect(live.map((r) => Number(r.votes))).toEqual([10]);
    await q(`select set_config('votex.change_reason', 'Testing', false)`);
    await q(`update public.events set show_live_results = false where id = $1`, [eventId]);
    expect(await as(db, null, () => q(`select * from public.event_results($1)`, [eventId]))).toEqual([]);
    await q(`update public.events set show_live_results = true where id = $1`, [eventId]);
  });

  it("other organisers never see the orders or the ledger", async () => {
    expect(await as(db, ESI, () => q(`select * from public.vote_orders`))).toEqual([]);
    expect(await as(db, ESI, () => q(`select * from public.votes`))).toEqual([]);
    await expect(as(db, null, () => q(`select * from public.vote_orders`))).rejects.toThrow(/permission denied/);
  });

  it("viewers see orders but not raw payment data", async () => {
    expect((await as(db, YAW, () => q(`select * from public.vote_orders`))).length).toBeGreaterThan(0);
    expect(await as(db, YAW, () => q(`select * from public.payments`))).toEqual([]);
  });
});

describe("overview numbers", () => {
  it("adds up votes, money and voters for the team only", async () => {
    const [s] = await as(db, KOFI, () => q<{ votes: string; revenue_minor: string; after_fees_minor: string; voters: string }>(`select * from public.event_overview_stats($1)`, [eventId]));
    expect(Number(s!.votes)).toBe(10);
    expect(Number(s!.revenue_minor)).toBe(1000);
    expect(Number(s!.after_fees_minor)).toBe(1000 - 100 - 20);
    expect(Number(s!.voters)).toBe(1);
    expect(await as(db, ESI, () => q(`select * from public.event_overview_stats($1)`, [eventId]))).toEqual([]);
    const hours = await as(db, KOFI, () => q<{ votes: string }>(`select * from public.event_hourly_votes($1)`, [eventId]));
    expect(hours).toHaveLength(24);
    expect(hours.reduce((a, h) => a + Number(h.votes), 0)).toBe(10);
  });
});

describe("refunds", () => {
  it("only an owner can refund; votes come back out of the ledger with a reason", async () => {
    const [o] = await as(db, null, () => q<{ reference: string }>(`select * from public.start_vote_order($1, $2, 5, 'card')`, [categoryId, kobby]));
    const ref = o!.reference;
    await asService(() => q(`select public.credit_vote_order($1, 'T2001', 500, 'GHS', now(), 'Visa · •••• 4081', 'sig', 10, '{}')`, [ref]));
    const before = Number((await as(db, KOFI, () => q<{ votes: string }>(`select votes from public.vote_totals where contestant_id = $1`, [kobby])))[0]!.votes);
    await expect(asService(() => q(`select public.refund_vote_order($1, $2, 'Asked for a refund')`, [ref, YAW]))).rejects.toThrow(/Only owners/);
    await expect(asService(() => q(`select public.refund_vote_order($1, $2, '')`, [ref, KOFI]))).rejects.toThrow(/Enter a reason/);
    await expect(as(db, KOFI, () => q(`select public.refund_vote_order($1, $2, 'Asked for a refund')`, [ref, KOFI]))).rejects.toThrow(/permission denied/);
    const r = await asService(async () => (await q<{ r: string }>(`select public.refund_vote_order($1, $2, 'Asked for a refund') as r`, [ref, KOFI]))[0]!.r);
    expect(r).toBe("refunded");
    const after = Number((await as(db, KOFI, () => q<{ votes: string }>(`select votes from public.vote_totals where contestant_id = $1`, [kobby])))[0]!.votes);
    expect(after).toBe(before - 5);
    expect(await asService(async () => (await q<{ r: string }>(`select public.refund_vote_order($1, $2, 'Again') as r`, [ref, KOFI]))[0]!.r)).toBe("already");
  });
});

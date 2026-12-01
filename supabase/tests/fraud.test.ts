import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Fraud flags: burst and velocity on paid votes, failed payments, hold and release with refunds.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer

let db: PGlite;
let tenant: string;
let eventId: string;
let cat: string;
let kobby: string;
let ama: string;

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const svc = async <T>(fn: () => Promise<T>) => {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
};
const order = async (contestant: string, votes: number) =>
  (await as(db, null, () => q<{ reference: string }>(`select * from public.start_vote_order($1, $2, $3, 'mobile_money')`, [cat, contestant, votes])))[0]!.reference;
const pay = (ref: string, payer: string, votes: number) =>
  svc(() => q(`select public.credit_vote_order($1, 'P-' || $1, $2, 'GHS', now(), 'MTN MoMo', $3, 0, '{}')`, [ref, votes * 100, payer]));
const total = async (contestant: string) => Number((await q<{ v: string }>(`select coalesce(sum(votes), 0) as v from public.vote_totals where contestant_id = $1`, [contestant]))[0]!.v);
const flags = () => as(db, KOFI, () => q<{ id: string; kind: string; level: string; status: string; summary: string; order_ids: string[]; held_votes: number }>(`select * from public.fraud_flags order by created_at`));

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, YAW, "yaw@akomaevents.com");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await q(`update public.tenants set payout_subaccount = 'ACCT_test123' where id = $1`, [tenant]);
  await as(db, KOFI, async () => {
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')`, [tenant, YAW]);
    eventId = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, opens_at, closes_at, price_minor) values ($1, 'paid_voting', 'AMA', 'ama', now() - interval '1 hour', now() + interval '7 days', 100) returning id`,
      [tenant],
    ))[0]!.id;
    cat = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Song') returning id`, [eventId, tenant]))[0]!.id;
    for (const [n, set] of [["Kobby Asiedu", (x: string) => (kobby = x)], ["Ama Serwaa", (x: string) => (ama = x)]] as const) {
      const id = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, $3) returning id`, [eventId, tenant, n]))[0]!.id;
      set(id);
      await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [cat, id, tenant]);
    }
    await q(`select public.change_event_status($1, 'scheduled')`, [eventId]);
  });
});

describe("raising flags", () => {
  it("normal voting raises nothing", async () => {
    for (let i = 0; i < 5; i++) await pay(await order(ama, 10), `024 ••• 11${i} #h${i}`, 10);
    expect(await flags()).toHaveLength(0);
  });

  it("a burst from one payer raises one high flag and one velocity flag, updated not repeated", async () => {
    for (let i = 0; i < 25; i++) await pay(await order(kobby, 10), "024 ••• 118 #burst", 10);
    const f = await flags();
    expect(f.map((x) => x.kind).sort()).toEqual(["burst", "velocity"]);
    const burst = f.find((x) => x.kind === "burst")!;
    expect(burst.level).toBe("high");
    expect(burst.summary).toBe("250 votes for Kobby Asiedu in 3 minutes from 1 payer");
    expect(burst.order_ids).toHaveLength(25);
    expect(f.find((x) => x.kind === "velocity")!.summary).toBe("024 ••• 118 paid 25 times in 10 minutes (250 votes)");
  });

  it("viewers see flags but cannot review them", async () => {
    expect(await as(db, YAW, () => q(`select id from public.fraud_flags`))).toHaveLength(2);
    const id = (await flags())[0]!.id;
    await expect(as(db, YAW, () => q(`select public.review_fraud_flag($1, 'fine')`, [id]))).rejects.toThrow(/Only owners and admins/);
  });
});

describe("reviewing", () => {
  it("hold takes the votes off the results; a refund meanwhile is not counted twice; release puts the rest back", async () => {
    const burst = (await flags()).find((x) => x.kind === "burst")!;
    expect(await total(kobby)).toBe(250);
    expect(await as(db, KOFI, async () => (await q<{ s: string }>(`select public.review_fraud_flag($1, 'hold', 'Checking with Paystack') as s`, [burst.id]))[0]!.s)).toBe("held");
    expect(await total(kobby)).toBe(0);
    expect(await total(ama)).toBe(50);

    const ref = (await q<{ reference: string }>(`select reference from public.vote_orders where id = $1`, [burst.order_ids[0]]))[0]!.reference;
    await svc(() => q(`select public.refund_vote_order($1, $2, 'Paid twice')`, [ref, KOFI]));
    expect(await total(kobby)).toBe(0);
    expect((await flags()).find((x) => x.kind === "burst")!.held_votes).toBe(240);

    expect(await as(db, KOFI, async () => (await q<{ s: string }>(`select public.review_fraud_flag($1, 'release') as s`, [burst.id]))[0]!.s)).toBe("released");
    expect(await total(kobby)).toBe(240);
  });

  it("fine closes a flag and is logged", async () => {
    const v = (await flags()).find((x) => x.kind === "velocity")!;
    expect(await as(db, KOFI, async () => (await q<{ s: string }>(`select public.review_fraud_flag($1, 'fine', 'Known superfan') as s`, [v.id]))[0]!.s)).toBe("fine");
    const log = await q<{ action: string }>(`select action from public.audit_log where action like 'flag.%' order by id`);
    expect(log.map((l) => l.action)).toEqual(["flag.held", "flag.released", "flag.fine"]);
  });

  it("many failed payments raise a low flag; turning flags off stops new ones", async () => {
    for (let i = 0; i < 40; i++) {
      const ref = await order(ama, 1);
      await svc(() => q(`select public.fail_vote_order($1, 'Declined')`, [ref]));
    }
    const failed = (await flags()).filter((x) => x.kind === "failed_payments");
    expect(failed).toHaveLength(1);
    expect(failed[0]!.level).toBe("low");
    await as(db, KOFI, () => q(`update public.events set flag_unusual = false where id = $1`, [eventId]));
    for (let i = 0; i < 25; i++) await pay(await order(ama, 10), "055 ••• 902 #quiet", 10);
    expect((await flags()).filter((x) => x.status === "open" && x.kind !== "failed_payments")).toHaveLength(0);
  });

  it("new flags are handed to the notifier once", async () => {
    const first = await svc(() => q<{ title: string; emails: string[] }>(`select * from public.flags_to_notify()`));
    expect(first.length).toBeGreaterThan(0);
    expect(first[0]!.emails).toEqual(["kofi@akomaevents.com"]);
    expect(await svc(() => q(`select * from public.flags_to_notify()`))).toHaveLength(0);
  });
});

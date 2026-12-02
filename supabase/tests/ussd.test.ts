import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// USSD: event codes follow publishing and the USSD switch; only the server starts USSD orders.
const KOFI = "11111111-1111-4111-8111-111111111111";

let db: PGlite;
let tenant: string;
let eventId: string;
let cat: string;
let kobby: string;

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const svc = async <T>(fn: () => Promise<T>) => {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
};
const code = async (id = eventId) => (await q<{ ussd_code: string | null }>(`select ussd_code from public.events where id = $1`, [id]))[0]!.ussd_code;
const newEvent = (slug: string) =>
  as(db, KOFI, async () =>
    (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, opens_at, closes_at, price_minor, ussd_enabled) values ($1, 'paid_voting', $2, $2, now() - interval '1 hour', now() + interval '7 days', 100, true) returning id`,
      [tenant, slug],
    ))[0]!.id,
  );

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await q(`update public.tenants set payout_subaccount = 'ACCT_test123', ussd_allowed = true where id = $1`, [tenant]);
  eventId = await newEvent("ama");
  await as(db, KOFI, async () => {
    cat = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Song') returning id`, [eventId, tenant]))[0]!.id;
    kobby = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name, code) values ($1, $2, 'Kobby', 'AMA-12') returning id`, [eventId, tenant]))[0]!.id;
    await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [cat, kobby, tenant]);
  });
});

describe("ussd", () => {
  it("organisers need Votex to allow USSD first", async () => {
    await q(`update public.tenants set ussd_allowed = false where id = $1`, [tenant]);
    await expect(as(db, KOFI, () => q(`update public.events set ussd_enabled = false where id = $1`, [eventId]))).resolves.toBeDefined();
    await expect(as(db, KOFI, () => q(`update public.events set ussd_enabled = true where id = $1`, [eventId]))).rejects.toThrow(/Ask Votex/);
    await q(`update public.tenants set ussd_allowed = true where id = $1`, [tenant]);
    await as(db, KOFI, () => q(`update public.events set ussd_enabled = true where id = $1`, [eventId]));
  });

  it("a draft has no code; publishing gives one; switching USSD off takes it away", async () => {
    expect(await code()).toBeNull();
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'live')`, [eventId]));
    expect(await code()).toBe("10");
    await as(db, KOFI, () => q(`update public.events set ussd_enabled = false where id = $1`, [eventId]));
    expect(await code()).toBeNull();
    await as(db, KOFI, () => q(`update public.events set ussd_enabled = true where id = $1`, [eventId]));
    expect(await code()).toBe("10");
  });

  it("codes are unique, and a code returns to the pool 30 days after its event closed", async () => {
    const other = await newEvent("ghma");
    await q(`update public.events set status = 'live' where id = $1`, [other]);
    expect(await code(other)).toBe("11");
    await q(`update public.events set status = 'closed', opens_at = now() - interval '40 days', closes_at = now() - interval '31 days' where id = $1`, [other]);
    expect(await code(other)).toBe("11");
    const third = await newEvent("nma");
    await q(`update public.events set status = 'live' where id = $1`, [third]);
    expect(await code(third)).toBe("11");
    expect(await code(other)).toBeNull();
  });

  it("organisers cannot set a code or start a USSD order", async () => {
    await expect(as(db, KOFI, () => q(`update public.events set ussd_code = '99' where id = $1`, [eventId]))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, () => q(`select * from public.start_ussd_vote_order($1, $2, 5, 'x')`, [cat, kobby]))).rejects.toThrow(/permission denied/);
    await expect(as(db, KOFI, () => q(`select * from public.ussd_sessions`))).rejects.toThrow(/permission denied/);
  });

  it("the server starts a mobile money order on the USSD channel", async () => {
    expect(Number((await svc(() => q<{ p: string }>(`select public.ussd_price($1) as p`, [cat])))[0]!.p)).toBe(100);
    const o = (await svc(() => q<{ reference: string; amount_minor: string }>(`select * from public.start_ussd_vote_order($1, $2, 5, '024 ••• 318 #abc')`, [cat, kobby])))[0]!;
    expect(Number(o.amount_minor)).toBe(500);
    const row = (await q<{ channel: string; method: string; payer_key: string }>(`select channel, method, payer_key from public.vote_orders where reference = $1`, [o.reference]))[0]!;
    expect(row).toEqual({ channel: "ussd", method: "mobile_money", payer_key: "024 ••• 318 #abc" });
  });

  it("refuses when USSD is off or voting is paused", async () => {
    await as(db, KOFI, () => q(`update public.events set ussd_enabled = false where id = $1`, [eventId]));
    await expect(svc(() => q(`select * from public.start_ussd_vote_order($1, $2, 5, 'x')`, [cat, kobby]))).rejects.toThrow(/USSD voting is off/);
    await as(db, KOFI, () => q(`update public.events set ussd_enabled = true where id = $1`, [eventId]));
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'paused', 'Checking a complaint')`, [eventId]));
    await expect(svc(() => q(`select * from public.start_ussd_vote_order($1, $2, 5, 'x')`, [cat, kobby]))).rejects.toThrow(/paused/);
  });
});

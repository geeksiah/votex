import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Tickets and check-in (Flow G, O11): stock held while paying, issued once after payment, scanned once.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer (gate staff)
const ESI = "22222222-2222-4222-8222-222222222222"; // another organiser

let db: PGlite;
let tenant: string;
let eventId: string;
let otherEvent: string;
let regular: string;
let vip: string;
let free: string;
let category: string;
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
type Started = { reference: string; status: string; amount_minor: string; fee_minor: string; subaccount: string | null };
const start = (items: { type: string; quantity: number }[], method: string | null = "mobile_money", event = eventId) =>
  as(db, null, async () => (await q<Started>(`select * from public.start_ticket_order($1, $2, 'Ama Owusu', '024 551 2290', 'ama.owusu@gmail.com', $3)`, [event, JSON.stringify(items), method]))[0]!);
const credit = (ref: string, amount: number) =>
  svc(async () => (await q<{ r: string }>(`select public.credit_ticket_order($1, 'P1', $2, 'GHS', now(), 'MTN MoMo · 024 ••• 290', 'k', 30, '{}') as r`, [ref, amount]))[0]!.r);
const sold = async (id: string) => (await q<{ sold: number }>(`select sold from public.ticket_types where id = $1`, [id]))[0]!.sold;
const view = (ref: string) => as(db, null, () => q<{ status: string; code: string | null; ticket_type: string; votes_left: number }>(`select * from public.ticket_order_view($1)`, [ref]));
const scan = (who: string, code: string, event = eventId) => as(db, who, async () => (await q<{ result: string; holder_name: string; gate: string | null }>(`select * from public.check_in_ticket($1, $2, 'Gate A')`, [event, code]))[0]!);

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, YAW, "yaw@akomaevents.com");
  await addUser(db, ESI, "esi@kca.edu.gh");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await as(db, ESI, () => q(`select public.create_tenant('Kumasi Campus Awards')`));
  await as(db, KOFI, () => q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')`, [tenant, YAW]));
  await q(`update public.tenants set payout_subaccount = 'ACCT_test123' where id = $1`, [tenant]);
  await as(db, KOFI, async () => {
    eventId = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, price_minor, opens_at, closes_at) values ($1, 'paid_voting', 'Akoma Music Awards 2026', 'ama-2026', 100, now() - interval '1 hour', now() + interval '7 days') returning id`,
      [tenant],
    ))[0]!.id;
    otherEvent = (await q<{ id: string }>(`insert into public.events (tenant_id, type, name, slug, venue, opens_at) values ($1, 'tickets', 'Highlife Night', 'highlife-night', 'Grand Arena', now() + interval '3 days') returning id`, [tenant]))[0]!.id;
    category = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Afrobeats Song') returning id`, [eventId, tenant]))[0]!.id;
    kobby = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, 'Kobby Asiedu') returning id`, [eventId, tenant]))[0]!.id;
    await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [category, kobby, tenant]);
    const add = async (name: string, price: number, qty: number, votes = 0, max = 10) =>
      (await q<{ id: string }>(`insert into public.ticket_types (tenant_id, event_id, name, price_minor, quantity, votes_included, max_per_order) values ($1, $2, $3, $4, $5, $6, $7) returning id`, [tenant, eventId, name, price, qty, votes, max]))[0]!.id;
    regular = await add("Regular", 10000, 3);
    vip = await add("VIP", 30000, 10, 50, 4);
    free = await add("Press", 0, 2);
  });
});

describe("ticket types", () => {
  it("only owners and admins add types; nobody sees a draft event's types", async () => {
    await expect(as(db, YAW, () => q(`insert into public.ticket_types (tenant_id, event_id, name, price_minor, quantity) values ($1, $2, 'X', 1, 1)`, [tenant, eventId]))).rejects.toThrow(/row-level security/);
    expect(await as(db, null, () => q(`select id from public.ticket_types`))).toEqual([]);
    await expect(start([{ type: regular, quantity: 1 }])).rejects.toThrow(/Event not found/);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'live')`, [eventId]));
    expect((await as(db, null, () => q(`select id from public.ticket_types`))).length).toBe(3);
  });

  it("tickets-only events publish with a start time and a ticket type, no closing time", async () => {
    const p = await as(db, KOFI, async () => (await q<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [otherEvent]))[0]!.p);
    expect(p).toEqual(["tickets"]);
  });
});

describe("buying", () => {
  let ref: string;

  it("checks quantities, holds stock and prices on the server", async () => {
    await expect(start([{ type: vip, quantity: 5 }])).rejects.toThrow(/up to 4 VIP/);
    await expect(start([{ type: regular, quantity: 4 }])).rejects.toThrow(/only 3 left/);
    await expect(start([{ type: regular, quantity: 0 }])).rejects.toThrow(/at least one/);
    const o = await start([
      { type: regular, quantity: 2 },
      { type: vip, quantity: 1 },
    ]);
    expect(o.status).toBe("pending");
    expect(Number(o.amount_minor)).toBe(50000);
    expect(Number(o.fee_minor)).toBe(5000);
    expect(o.reference).toMatch(/^TK-[0-9A-F]{12}$/);
    expect(await sold(regular)).toBe(2);
    ref = o.reference;
    expect((await view(ref))[0]!.code).toBeNull();
  });

  it("the last seats cannot be sold twice", async () => {
    await start([{ type: regular, quantity: 1 }]);
    await expect(start([{ type: regular, quantity: 1 }])).rejects.toThrow(/sold out/);
  });

  it("issues tickets once after a verified payment, with free votes", async () => {
    expect(await credit(ref, 1)).toBe("mismatch");
    expect(await sold(regular)).toBe(1);
    expect(await credit(ref, 50000)).toBe("credited");
    expect(await credit(ref, 50000)).toBe("already");
    const t = await view(ref);
    expect(t.map((x) => x.ticket_type)).toEqual(["Regular", "Regular", "VIP"]);
    expect(t.every((x) => /^TK-[0-9A-F]{4}-[0-9A-F]{4}$/.test(x.code!))).toBe(true);
    expect(t.find((x) => x.ticket_type === "VIP")!.votes_left).toBe(50);
    expect(await sold(regular)).toBe(3);
  });

  it("free tickets are issued at once", async () => {
    const o = await start([{ type: free, quantity: 1 }], null);
    expect(o.status).toBe("paid");
    expect((await view(o.reference)).length).toBe(1);
  });

  it("unpaid orders give seats back after 30 minutes", async () => {
    const before = await sold(vip);
    const o = await start([{ type: vip, quantity: 2 }]);
    expect(await sold(vip)).toBe(before + 2);
    await q(`update public.ticket_orders set created_at = now() - interval '31 minutes' where reference = $1`, [o.reference]);
    expect(await svc(async () => (await q<{ n: number }>(`select public.expire_ticket_orders() as n`))[0]!.n)).toBeGreaterThanOrEqual(1);
    expect(await sold(vip)).toBe(before);
  });

  it("buyers cannot read other orders or tickets directly", async () => {
    await expect(as(db, null, () => q(`select * from public.tickets`))).rejects.toThrow(/permission denied/);
    expect(await as(db, ESI, () => q(`select * from public.tickets`))).toEqual([]);
  });
});

describe("check-in", () => {
  let code: string;
  let vipCode: string;
  beforeAll(async () => {
    const all = await q<{ code: string; name: string }>(`select t.code, tt.name from public.tickets t join public.ticket_types tt on tt.id = t.ticket_type_id order by t.number`);
    code = all.find((x) => x.name === "Regular")!.code;
    vipCode = all.find((x) => x.name === "VIP")!.code;
  });

  it("valid once, then already used; typed codes work", async () => {
    expect((await scan(YAW, code.toLowerCase().replace(/-/g, " "))).result).toBe("valid");
    const again = await scan(YAW, code);
    expect(again.result).toBe("used");
    expect(again.gate).toBe("Gate A");
  });

  it("wrong event, unknown codes and other organisers", async () => {
    expect((await scan(KOFI, vipCode, otherEvent)).result).toBe("wrong_event");
    expect((await scan(KOFI, "TK-0000-0000")).result).toBe("not_found");
    await expect(scan(ESI, vipCode)).rejects.toThrow(/Event not found/);
  });

  it("free votes are spent with the ticket code and land in the ledger", async () => {
    expect(await as(db, null, async () => (await q<{ n: number }>(`select public.spend_ticket_votes($1, $2, $3, 20) as n`, [vipCode, category, kobby]))[0]!.n)).toBe(30);
    await expect(as(db, null, () => q(`select public.spend_ticket_votes($1, $2, $3, 31)`, [vipCode, category, kobby]))).rejects.toThrow(/30 free votes left/);
    const v = await q<{ votes: number; channel: string }>(`select votes, channel from public.votes where contestant_id = $1`, [kobby]);
    expect(v).toEqual([{ votes: 20, channel: "ticket" }]);
  });
});

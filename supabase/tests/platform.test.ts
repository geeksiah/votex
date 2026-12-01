import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Platform admin: per-client fee, suspension, verification and the platform settings.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner
const ADJOA = "22222222-2222-4222-8222-222222222222"; // admin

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
const start = async () => (await as(db, null, () => q<{ fee_minor: string }>(`select * from public.start_vote_order($1, $2, 10, 'card')`, [cat, kobby])))[0]!;
const problems = () => as(db, KOFI, async () => (await q<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [eventId]))[0]!.p);

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, ADJOA, "adjoa@akomaevents.com");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await q(`update public.tenants set payout_subaccount = 'ACCT_test123' where id = $1`, [tenant]);
  await as(db, KOFI, async () => {
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'admin')`, [tenant, ADJOA]);
    eventId = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, opens_at, closes_at, price_minor) values ($1, 'paid_voting', 'AMA', 'ama', now() - interval '1 hour', now() + interval '7 days', 100) returning id`,
      [tenant],
    ))[0]!.id;
    cat = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Song') returning id`, [eventId, tenant]))[0]!.id;
    kobby = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, 'Kobby') returning id`, [eventId, tenant]))[0]!.id;
    await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [cat, kobby, tenant]);
  });
});

describe("platform", () => {
  it("publishing waits for verification only when the platform requires it", async () => {
    expect(await problems()).toEqual([]);
    await svc(() => q(`select public.platform_settings_set('{"require_verification": true}')`));
    expect(await problems()).toEqual(["verification"]);
  });

  it("only owners send verification, with an ID under their own folder", async () => {
    const data = { business_name: "Akoma Events Ltd", id_number: "GHA-724418093-5", id_path: `${tenant}/id.jpg` };
    await expect(as(db, ADJOA, () => q(`select public.submit_verification($1, $2)`, [tenant, JSON.stringify(data)]))).rejects.toThrow(/Only owners/);
    await expect(as(db, KOFI, () => q(`select public.submit_verification($1, $2)`, [tenant, JSON.stringify({ ...data, id_path: "other/id.jpg" })]))).rejects.toThrow(/Upload the documents again/);
    expect(await as(db, KOFI, async () => (await q<{ s: string }>(`select public.submit_verification($1, $2) as s`, [tenant, JSON.stringify(data)]))[0]!.s)).toBe("waiting");
    await svc(() => q(`update public.tenants set verification_status = 'verified', verified_at = now() where id = $1`, [tenant]));
    expect(await problems()).toEqual([]);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'scheduled')`, [eventId]));
  });

  it("the platform fee applies, unless the client has an agreed rate", async () => {
    expect(Number((await start()).fee_minor)).toBe(100);
    await svc(() => q(`update public.tenants set fee_basis_points = 600 where id = $1`, [tenant]));
    expect(Number((await start()).fee_minor)).toBe(60);
    await svc(() => q(`select public.platform_settings_set('{"fee_basis_points": 800}')`));
    expect(Number((await start()).fee_minor)).toBe(60);
  });

  it("a suspended client takes no payments", async () => {
    await svc(() => q(`update public.tenants set suspended_at = now(), suspended_reason = 'Chargebacks' where id = $1`, [tenant]));
    await expect(start()).rejects.toThrow(/on hold/);
  });

  it("organisers cannot change their own fee or read the platform tables", async () => {
    await expect(as(db, KOFI, () => q(`update public.tenants set fee_basis_points = 0 where id = $1`, [tenant]))).rejects.toThrow(/permission denied/);
    await expect(as(db, KOFI, () => q(`select * from public.platform_staff`))).rejects.toThrow(/permission denied/);
    await expect(as(db, KOFI, () => q(`select public.platform_settings_get()`))).rejects.toThrow(/permission denied/);
  });
});

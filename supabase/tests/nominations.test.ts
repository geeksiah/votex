import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Nominations (Flow E, O8): form, email code, review, merge, shortlist into contestants.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer
const ESI = "22222222-2222-4222-8222-222222222222"; // another organiser

let db: PGlite;
let tenant: string;
let eventId: string;
let newArtiste: string;
let regionField: string;
let photoField: string;

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const svc = async <T>(fn: () => Promise<T>) => {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
};
const H = (s: string) => s.padEnd(64, "0");
const nominate = (name: string, answers: Record<string, string>, email = "fan@gmail.com", code = "c1") =>
  svc(async () => (await q<{ status: string; reference: string }>(`select * from public.start_nomination($1, $2, $3, $4, $5, false, $6)`, [eventId, newArtiste, name, JSON.stringify(answers), email, H(code)]))[0]!);
const confirm = (ref: string, code = "c1") => svc(async () => (await q<{ status: string }>(`select * from public.confirm_nomination($1, $2)`, [ref, H(code)]))[0]!.status);
const idOf = async (ref: string) => (await q<{ id: string }>(`select id from public.nominations where reference = $1`, [ref]))[0]!.id;

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, YAW, "yaw@akomaevents.com");
  await addUser(db, ESI, "esi@kca.edu.gh");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await as(db, ESI, () => q(`select public.create_tenant('Kumasi Campus Awards')`));
  await as(db, KOFI, () => q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')`, [tenant, YAW]));
  await as(db, KOFI, async () => {
    eventId = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, opens_at, closes_at) values ($1, 'nominations', 'Akoma Music Awards 2026', 'ama-2026', now() - interval '1 hour', now() + interval '7 days') returning id`,
      [tenant],
    ))[0]!.id;
    newArtiste = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best New Artiste') returning id`, [eventId, tenant]))[0]!.id;
    regionField = (await q<{ id: string }>(`insert into public.nomination_fields (tenant_id, event_id, position, kind, label, required, options) values ($1, $2, 1, 'choice', 'Region', true, '{Ashanti,Greater Accra,Volta}') returning id`, [tenant, eventId]))[0]!.id;
    photoField = (await q<{ id: string }>(`insert into public.nomination_fields (tenant_id, event_id, position, kind, label) values ($1, $2, 2, 'photo', 'Photo') returning id`, [tenant, eventId]))[0]!.id;
  });
});

describe("form and window", () => {
  it("new nominations events get a starter form; viewers cannot change it", async () => {
    const f = await as(db, KOFI, () => q<{ label: string }>(`select label from public.nomination_fields where event_id = $1 order by position`, [eventId]));
    expect(f.map((x) => x.label)).toEqual(["Why they deserve it", "Region", "Photo"]);
    await expect(as(db, YAW, () => q(`insert into public.nomination_fields (tenant_id, event_id, kind, label) values ($1, $2, 'short_text', 'X')`, [tenant, eventId]))).rejects.toThrow(/row-level security/);
  });

  it("drafts take no nominations; publishing needs only a category", async () => {
    expect((await nominate("Ama Serwaa", { [regionField]: "Ashanti" })).status).toBe("none");
    expect(await as(db, KOFI, async () => (await q<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [eventId]))[0]!.p)).toEqual([]);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'live')`, [eventId]));
    expect(await as(db, null, async () => (await q<{ s: string }>(`select public.nominations_status($1) as s`, [eventId]))[0]!.s)).toBe("open");
  });

  it("checks required and choice answers and file paths", async () => {
    expect((await nominate("Ama Serwaa", {})).status).toBe("required:Region");
    expect((await nominate("Ama Serwaa", { [regionField]: "Lagos" })).status).toBe("invalid:Region");
    expect((await nominate("Ama Serwaa", { [regionField]: "Ashanti", [photoField]: "../../etc/passwd" })).status).toBe("invalid:Photo");
    expect((await nominate("Ama Serwaa", { [regionField]: "Ashanti" }, "not-an-email")).status).toBe("email");
  });
});

describe("nominating and review", () => {
  let a: string;
  let b: string;
  let c: string;

  it("stores unverified until the code is confirmed; the team cannot see unverified ones", async () => {
    const r = await nominate("Ama Serwaa", { [regionField]: "Ashanti", [photoField]: `${tenant}/${eventId}/3f2504e0-4f89-41d3-9a0c-0305e82c3301.jpg` });
    expect(r.status).toBe("sent");
    a = r.reference;
    expect(await as(db, KOFI, () => q(`select id from public.nominations`))).toEqual([]);
    expect(await confirm(a, "bad")).toBe("wrong");
    expect(await confirm(a)).toBe("done");
    expect(await confirm(a)).toBe("done");
    b = (await nominate("SERWAA AMA!", { [regionField]: "Ashanti" }, "x@gmail.com")).reference;
    c = (await nominate("Kwesi Arthur Jnr", { [regionField]: "Greater Accra" }, "y@gmail.com")).reference;
    await confirm(b);
    await confirm(c);
    const rows = await as(db, KOFI, () => q<{ name_key: string }>(`select name_key from public.nominations order by submitted_at`));
    expect(rows.map((x) => x.name_key)).toEqual(["ama serwaa", "ama serwaa", "arthur kwesi"]);
    expect(await as(db, ESI, () => q(`select id from public.nominations`))).toEqual([]);
  });

  it("counts likely duplicates", async () => {
    const [n] = await as(db, KOFI, () => q<{ to_review: string; maybe_same: string }>(`select * from public.nomination_counts($1)`, [eventId]));
    expect(Number(n!.to_review)).toBe(3);
    expect(Number(n!.maybe_same)).toBe(2);
  });

  it("viewers cannot review; owners merge and shortlist into a contestant", async () => {
    const [ia, ib, ic] = [await idOf(a), await idOf(b), await idOf(c)];
    await expect(as(db, YAW, () => q(`select public.shortlist_nomination($1)`, [ia]))).rejects.toThrow(/Only owners and admins/);
    expect(await as(db, KOFI, async () => (await q<{ n: number }>(`select public.merge_nominations($1, $2) as n`, [ia, [ib]]))[0]!.n)).toBe(1);
    const k = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.shortlist_nomination($1) as id`, [ia]))[0]!.id);
    const entry = await q<{ name: string }>(`select k.name from public.contestants k join public.category_entries ce on ce.contestant_id = k.id where k.id = $1 and ce.category_id = $2`, [k, newArtiste]);
    expect(entry).toEqual([{ name: "Ama Serwaa" }]);
    expect((await q<{ contestant_id: string }>(`select contestant_id from public.nominations where id = $1`, [ib]))[0]!.contestant_id).toBe(k);
    await as(db, KOFI, () => q(`select public.reject_nomination($1, 'Not a new artiste')`, [ic]));
    await expect(as(db, KOFI, () => q(`select public.reject_nomination($1)`, [ia]))).rejects.toThrow(/Already shortlisted/);
    const [n] = await as(db, KOFI, () => q<{ shortlisted: string; rejected: string; total: string }>(`select * from public.nomination_counts($1)`, [eventId]));
    expect([Number(n!.shortlisted), Number(n!.rejected), Number(n!.total)]).toEqual([1, 1, 2]);
  });

  it("closed nominations take nothing new", async () => {
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'closed', 'Shortlist time')`, [eventId]));
    expect((await nominate("Late Entry", { [regionField]: "Volta" })).status).toBe("closed");
  });
});

describe("fees and invited nominators", () => {
  let paidEvent: string;
  let cat: string;
  beforeAll(async () => {
    await q(`update public.tenants set payout_subaccount = 'ACCT_1' where id = $1`, [tenant]);
    await as(db, KOFI, async () => {
      paidEvent = (await q<{ id: string }>(
        `insert into public.events (tenant_id, type, name, slug, price_minor, opens_at, closes_at, nominations_open_at, nominations_close_at, nominators, nominator_allowlist)
         values ($1, 'paid_voting', 'Campus Awards', 'campus-awards', 100, now() + interval '10 days', now() + interval '20 days', now() - interval '1 hour', now() + interval '5 days', 'invited', '{@kca.edu.gh,guest@gmail.com}') returning id`,
        [tenant],
      ))[0]!.id;
      cat = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Most Popular') returning id`, [paidEvent, tenant]))[0]!.id;
    });
    // Voting events with a nomination round publish before they have contestants.
    expect(await as(db, KOFI, async () => (await q<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [paidEvent]))[0]!.p)).toEqual([]);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'scheduled')`, [paidEvent]));
  });
  const nom = (email: string) =>
    svc(async () => (await q<{ status: string; reference: string }>(`select * from public.start_nomination($1, $2, 'Abena Mensah', '{}', $3, false, $4)`, [paidEvent, cat, email, H("c9")]))[0]!);

  it("only invited emails or domains may nominate", async () => {
    expect((await nom("someone@gmail.com")).status).toBe("not_invited");
    expect((await nom("guest@gmail.com")).status).toBe("sent");
    expect((await nom("student@kca.edu.gh")).status).toBe("sent");
  });

  it("a fee is paid before the nomination counts", async () => {
    await q(`update public.events set nomination_fee_minor = 500 where id = $1`, [paidEvent]);
    const r = await nom("student@kca.edu.gh");
    expect(await confirm(r.reference, "c9")).toBe("pay");
    const pay = (amount: number) => svc(async () => (await q<{ r: string }>(`select public.credit_nomination($1, 'P', $2, 'GHS', 'MTN MoMo') as r`, [r.reference, amount]))[0]!.r);
    expect(await pay(100)).toBe("mismatch");
    expect(await pay(500)).toBe("credited");
    expect(await pay(500)).toBe("already");
    expect(await as(db, null, async () => (await q<{ status: string }>(`select status from public.nomination_receipt($1)`, [r.reference]))[0]!.status)).toBe("received");
  });
});

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Elections (Flow F, O10): the register, codes, one ballot per person, secret ballots, results after close.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner, Ridgeview EC
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer
const ESI = "22222222-2222-4222-8222-222222222222"; // another organiser

let db: PGlite;
let tenant: string;
let eventId: string;
let president: string;
let secretary: string;
let kwame: string;
let akosua: string;
let kojo: string;
let abena: string; // voter
let kofiA: string; // voter

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const svc = async <T>(fn: () => Promise<T>) => {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
};
const H = (s: string) => s.padEnd(64, "0"); // stand-in for a server-side hash

const request = (id: string, code = "c1") =>
  svc(async () => (await q<{ status: string; voter_id: string; email: string | null }>(`select * from public.register_request_code($1, $2, $3)`, [eventId, id, H(code)]))[0]!);
const verify = (voter: string, code: string, token: string) =>
  svc(async () => (await q<{ r: string }>(`select public.register_verify_code($1, $2, $3, $4) as r`, [eventId, voter, H(code), H(token)]))[0]!.r);
const cast = (token: string, choices: Record<string, string | null>, receipt: string) =>
  svc(async () => (await q<{ r: string }>(`select public.cast_ballot($1, $2, $3, $4) as r`, [eventId, H(token), JSON.stringify(choices), receipt]))[0]!.r);

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@ridgeview.edu.gh");
  await addUser(db, YAW, "yaw@ridgeview.edu.gh");
  await addUser(db, ESI, "esi@kca.edu.gh");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Ridgeview EC') as id`))[0]!.id);
  await as(db, ESI, () => q(`select public.create_tenant('Kumasi Campus Awards')`));
  await as(db, KOFI, () => q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')`, [tenant, YAW]));
  await as(db, KOFI, async () => {
    eventId = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, register_label, allow_blank_choice, opens_at, closes_at)
       values ($1, 'election', 'Ridgeview SRC Elections 2026', 'rc-src-2026', 'Student ID', true, now() - interval '1 hour', now() + interval '1 day') returning id`,
      [tenant],
    ))[0]!.id;
    president = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name, position) values ($1, $2, 'President', 0) returning id`, [eventId, tenant]))[0]!.id;
    secretary = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name, position) values ($1, $2, 'General Secretary', 1) returning id`, [eventId, tenant]))[0]!.id;
    const add = async (name: string, cat: string) => {
      const id = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name, subtitle) values ($1, $2, $3, 'Level 300') returning id`, [eventId, tenant, name]))[0]!.id;
      await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [cat, id, tenant]);
      return id;
    };
    kwame = await add("Kwame Owusu", president);
    akosua = await add("Akosua Boatemaa", president);
    kojo = await add("Kojo Asante", secretary);
  });
});

describe("voter register", () => {
  it("cannot publish without a register", async () => {
    const p = await as(db, KOFI, async () => (await q<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [eventId]))[0]!.p);
    expect(p).toContain("register");
  });

  it("owners add voters; viewers and other organisers cannot", async () => {
    await as(db, KOFI, async () => {
      abena = (await q<{ id: string }>(
        `insert into public.register_voters (tenant_id, event_id, member_id, name, group_name, email, phone) values ($1, $2, 'RC/2023/0412', 'Abena Owusu-Ansah', 'Engineering', 'abena@ridgeview.edu.gh', '+233244550771') returning id`,
        [tenant, eventId],
      ))[0]!.id;
      kofiA = (await q<{ id: string }>(
        `insert into public.register_voters (tenant_id, event_id, member_id, name, group_name, email) values ($1, $2, 'RC/2023/0413', 'Kofi Agyeman', 'Science', 'kofi.a@ridgeview.edu.gh') returning id`,
        [tenant, eventId],
      ))[0]!.id;
    });
    await expect(as(db, YAW, () => q(`insert into public.register_voters (tenant_id, event_id, member_id, name) values ($1, $2, 'X1', 'Someone')`, [tenant, eventId]))).rejects.toThrow(/row-level security/);
    expect(await as(db, ESI, () => q(`select id from public.register_voters`))).toEqual([]);
    await expect(as(db, KOFI, () => q(`insert into public.register_voters (tenant_id, event_id, member_id, name) values ($1, $2, 'rc/2023/0412', 'Twin')`, [tenant, eventId]))).rejects.toThrow(/duplicate key/);
  });

  it("publishes, then the register locks", async () => {
    expect(await as(db, KOFI, async () => (await q<{ s: string }>(`select public.change_event_status($1, 'scheduled') as s`, [eventId]))[0]!.s)).toBe("live");
    await expect(as(db, KOFI, () => q(`update public.register_voters set name = 'Changed' where id = $1`, [abena]))).rejects.toThrow(/locked/);
    await expect(as(db, KOFI, () => q(`delete from public.register_voters where id = $1`, [abena]))).rejects.toThrow(/locked/);
  });

  it("blocking after opening needs a reason and is logged", async () => {
    await expect(as(db, KOFI, () => q(`select public.register_set_blocked($1, true, '')`, [kofiA]))).rejects.toThrow(/Enter a reason/);
    expect(await as(db, KOFI, async () => (await q<{ r: string }>(`select public.register_set_blocked($1, true, 'Graduated') as r`, [kofiA]))[0]!.r)).toBe("blocked");
    await expect(as(db, YAW, () => q(`select public.register_set_blocked($1, false, 'x')`, [kofiA]))).rejects.toThrow(/Only owners and admins/);
    const log = await as(db, KOFI, () => q<{ action: string }>(`select action from public.audit_log where action like 'register.%'`));
    expect(log).toEqual([{ action: "register.blocked" }]);
  });
});

describe("casting a ballot", () => {
  it("voters cannot call the ballot functions directly", async () => {
    await expect(as(db, null, () => q(`select * from public.register_request_code($1, 'RC/2023/0412', $2)`, [eventId, H("x")]))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, () => q(`select public.cast_ballot($1, $2, '{}', 'AAAA-AAAA')`, [eventId, H("t")]))).rejects.toThrow(/permission denied/);
    await expect(as(db, KOFI, () => q(`select * from public.ballots`))).rejects.toThrow(/permission denied/);
  });

  it("finds voters by ID, email or phone; refuses the blocked and the unknown", async () => {
    expect((await request("rc/2023/0412")).status).toBe("sent");
    await db.exec(`update private.register_codes set last_sent_at = now() - interval '1 minute'`);
    expect((await request("ABENA@ridgeview.edu.gh")).email).toBe("abena@ridgeview.edu.gh");
    await db.exec(`update private.register_codes set last_sent_at = now() - interval '1 minute'`);
    expect((await request("0244 550 771")).voter_id).toBe(abena);
    expect((await request("RC/2023/0413")).status).toBe("blocked");
    expect((await request("RC/9999")).status).toBe("not_found");
  });

  it("limits resends and wrong codes", async () => {
    expect((await request("RC/2023/0412", "c2")).status).toBe("wait");
    for (let i = 0; i < 4; i++) expect(await verify(abena, "nope", "t0")).toBe("wrong");
    expect(await verify(abena, "nope", "t0")).toBe("too_many");
    expect(await verify(abena, "c1", "t0")).toBe("too_many");
    await db.exec(`update private.register_codes set last_sent_at = now() - interval '1 minute'`);
    expect((await request("RC/2023/0412", "c3")).status).toBe("sent");
    expect(await verify(abena, "c3", "tok-abena")).toBe("ok");
  });

  it("checks every choice", async () => {
    expect(await cast("tok-abena", { [president]: akosua }, "B7K2-9QX4")).toBe("incomplete");
    expect(await cast("tok-abena", { [president]: kojo, [secretary]: kojo }, "B7K2-9QX4")).toBe("invalid");
    expect(await cast("tok-abena", { [president]: akosua, [secretary]: null, "00000000-0000-4000-8000-000000000000": null }, "B7K2-9QX4")).toBe("invalid");
    expect(await cast("tok-wrong", { [president]: akosua, [secretary]: kojo }, "B7K2-9QX4")).toBe("expired");
  });

  it("casts once; the ballot has no link to the voter", async () => {
    expect(await cast("tok-abena", { [president]: akosua, [secretary]: null }, "B7K2-9QX4")).toBe("cast");
    expect(await cast("tok-abena", { [president]: kwame, [secretary]: kojo }, "C8L3-0RY5")).toBe("expired");
    expect((await request("RC/2023/0412")).status).toBe("voted");
    const cols = await q<{ column_name: string }>(`select column_name from information_schema.columns where table_name in ('ballots', 'ballot_choices') order by 1`);
    expect(cols.map((c) => c.column_name).sort()).toEqual(["ballot_id", "cast_on", "category_id", "contestant_id", "event_id", "id", "receipt"]);
    const voted = await q<{ voted_at: Date }>(`select voted_at from public.register_voters where id = $1`, [abena]);
    expect(new Date(voted[0]!.voted_at).getSeconds()).toBe(0);
    expect(await as(db, null, async () => (await q<{ ok: boolean }>(`select public.ballot_receipt($1, 'b7k2-9qx4') as ok`, [eventId]))[0]!.ok)).toBe(true);
  });

  it("ballots cannot be edited or deleted", async () => {
    await expect(q(`update public.ballot_choices set contestant_id = $1`, [kwame])).rejects.toThrow(/append-only/);
    await expect(q(`delete from public.ballots`)).rejects.toThrow(/append-only/);
  });

  it("elections take no payments", async () => {
    await expect(as(db, null, () => q(`select * from public.start_vote_order($1, $2, 1, 'card')`, [president, kwame]))).rejects.toThrow(/no paid voting/);
  });
});

describe("results and turnout", () => {
  it("turnout is for the team only and never shows choices", async () => {
    const s = await as(db, KOFI, () => q<{ group_name: string; registered: string; voted: string; blocked: string }>(`select * from public.register_stats($1)`, [eventId]));
    expect(s.map((r) => [r.group_name, Number(r.registered), Number(r.voted), Number(r.blocked)])).toEqual([
      ["Engineering", 1, 1, 0],
      ["Science", 1, 0, 1],
    ]);
    expect(await as(db, ESI, () => q(`select * from public.register_stats($1)`, [eventId]))).toEqual([]);
  });

  it("results stay hidden until close, for everyone", async () => {
    expect(await as(db, KOFI, () => q(`select * from public.election_results($1)`, [eventId]))).toEqual([]);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'closed', 'Polls closed at 17:00')`, [eventId]));
    const r = await as(db, null, () => q<{ category_id: string; contestant_id: string; votes: string; skipped: string; ballots: string }>(`select * from public.election_results($1)`, [eventId]));
    const get = (k: string) => r.find((x) => x.contestant_id === k)!;
    expect(Number(get(akosua).votes)).toBe(1);
    expect(Number(get(kwame).votes)).toBe(0);
    expect(Number(get(kojo).votes)).toBe(0);
    expect(Number(get(kojo).skipped)).toBe(1);
    expect(Number(get(kojo).ballots)).toBe(1);
  });

  it("no new codes after close", async () => {
    expect((await request("RC/2023/0412")).status).toBe("closed");
  });
});

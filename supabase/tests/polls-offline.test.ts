import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Free polls (email code, votes per person per category) and offline votes (proof, second approval).
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner
const ADJOA = "22222222-2222-4222-8222-222222222222"; // admin
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer

let db: PGlite;
let tenant: string;
let poll: string;
let paid: string;
let pollCat: string;
let paidCat: string;
let ama: string;
let efua: string;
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
const H = (s: string) => s.padEnd(64, "0");
const one = async <T>(sql: string, params: unknown[]) => (await q<T>(sql, params))[0]!;
const request = (contact: string, code: string) => svc(async () => (await one<{ s: string }>(`select public.poll_request_code($1, $2, $3) as s`, [poll, H(contact), H(code)])).s);
const verify = (contact: string, code: string, token: string) =>
  svc(async () => (await one<{ s: string }>(`select public.poll_verify_code($1, $2, 'k•••@gmail.com', $3, $4) as s`, [poll, H(contact), H(code), H(token)])).s);
const cast = (token: string, contestant: string) => svc(async () => one<{ status: string; votes_left: number }>(`select * from public.cast_poll_vote($1, $2, $3, $4)`, [poll, H(token), pollCat, contestant]));
const total = async (event: string) => Number((await one<{ n: string }>(`select coalesce(sum(votes), 0) as n from public.votes where event_id = $1`, [event])).n);

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, ADJOA, "adjoa@akomaevents.com");
  await addUser(db, YAW, "yaw@akomaevents.com");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await q(`update public.tenants set payout_subaccount = 'ACCT_test123' where id = $1`, [tenant]);
  await as(db, KOFI, async () => {
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'viewer')`, [tenant, ADJOA, YAW]);
    poll = (await one<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, opens_at, closes_at, poll_limit, poll_period) values ($1, 'free_poll', 'Campus Favourite', 'campus-fav', now() - interval '1 hour', now() + interval '7 days', 2, 'day') returning id`,
      [tenant],
    )).id;
    paid = (await one<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, opens_at, closes_at, price_minor) values ($1, 'paid_voting', 'Akoma Music Awards', 'ama', now() - interval '1 hour', now() + interval '7 days', 100) returning id`,
      [tenant],
    )).id;
    pollCat = (await one<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Hall') returning id`, [poll, tenant])).id;
    paidCat = (await one<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Song') returning id`, [paid, tenant])).id;
    for (const [n, ev, cat, set] of [
      ["Ama Owusu", poll, pollCat, (x: string) => (ama = x)],
      ["Efua Mensah", poll, pollCat, (x: string) => (efua = x)],
      ["Kobby Asiedu", paid, paidCat, (x: string) => (kobby = x)],
    ] as const) {
      const id = (await one<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, $3) returning id`, [ev, tenant, n])).id;
      set(id);
      await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [cat, id, tenant]);
    }
  });
});

describe("free polls", () => {
  it("no codes before the poll is published", async () => {
    expect(await request("ama@gmail.com", "111111")).toBe("not_open");
  });

  it("free polls publish without a price or payout", async () => {
    await q(`update public.tenants set payout_subaccount = null where id = $1`, [tenant]);
    expect(await as(db, KOFI, async () => (await one<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [poll])).p)).toEqual([]);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'scheduled')`, [poll]));
    await q(`update public.tenants set payout_subaccount = 'ACCT_test123' where id = $1`, [tenant]);
  });

  it("the browser cannot call the poll functions directly", async () => {
    await expect(as(db, YAW, () => q(`select public.poll_request_code($1, $2, $3)`, [poll, H("x"), H("y")]))).rejects.toThrow(/permission denied/);
  });

  it("codes are paced and wrong codes are counted", async () => {
    expect(await request("ama@gmail.com", "111111")).toBe("sent");
    expect(await request("ama@gmail.com", "222222")).toBe("wait");
    expect(await verify("ama@gmail.com", "999999", "t1")).toBe("wrong");
    expect(await verify("ama@gmail.com", "111111", "t1")).toBe("ok");
    expect(await verify("ama@gmail.com", "111111", "t1x")).toBe("expired");
  });

  it("votes count in the ledger up to the limit per person per category", async () => {
    expect(await cast("t1", efua)).toEqual({ status: "ok", votes_left: 1 });
    expect(await cast("t1", ama)).toEqual({ status: "ok", votes_left: 0 });
    expect((await cast("t1", efua)).status).toBe("limit");
    expect(await cast("nope", efua)).toEqual({ status: "no_session", votes_left: 0 });
    expect(await total(poll)).toBe(2);
    const left = await svc(() => one<{ votes_left: number; contact_mask: string }>(`select * from public.poll_votes_left($1, $2, $3)`, [poll, H("t1"), pollCat]));
    expect(left).toEqual({ votes_left: 0, contact_mask: "k•••@gmail.com" });
  });

  it("the team sees counts and masked contacts, never choices; owners can block", async () => {
    expect(await as(db, YAW, () => q(`select * from public.poll_stats($1)`, [poll]))).toEqual([{ voters: 1, votes: 2, today: 2 }]);
    const voters = await as(db, YAW, () => q<{ contact_mask: string }>(`select contact_mask from public.poll_voters`));
    expect(voters).toEqual([{ contact_mask: "k•••@gmail.com" }]);
    await expect(as(db, YAW, () => q(`select * from private.poll_votes`))).rejects.toThrow(/permission denied/);
    await as(db, KOFI, () => q(`update public.poll_voters set blocked = true where event_id = $1`, [poll]));
    expect(await request("ama@gmail.com", "333333")).toBe("blocked");
  });

  it("paid events cannot take free votes", async () => {
    const r = await svc(() => one<{ status: string }>(`select * from public.cast_poll_vote($1, $2, $3, $4)`, [paid, H("t1"), paidCat, kobby]));
    expect(r.status).toBe("not_poll");
  });
});

describe("offline votes", () => {
  const proof = () => `${tenant}/${paid}/goldstar.jpg`;

  beforeAll(async () => {
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'scheduled')`, [paid]));
  });

  it("only owners and admins add entries; money must match votes × price; proof is required", async () => {
    await expect(as(db, YAW, () => q(`select public.add_offline_votes($1, $2, $3, 1000, 100000, 'sponsor', 'GoldStar FM', $4, null)`, [paid, paidCat, kobby, proof()]))).rejects.toThrow(/Only owners and admins/);
    await expect(as(db, ADJOA, () => q(`select public.add_offline_votes($1, $2, $3, 1000, 50000, 'sponsor', 'GoldStar FM', $4, null)`, [paid, paidCat, kobby, proof()]))).rejects.toThrow(/must match/);
    await expect(as(db, ADJOA, () => q(`select public.add_offline_votes($1, $2, $3, 1000, 100000, 'sponsor', 'GoldStar FM', 'other/x.jpg', null)`, [paid, paidCat, kobby]))).rejects.toThrow(/Add the proof/);
  });

  it("counts only after a different admin approves", async () => {
    const id = await as(db, ADJOA, async () => (await one<{ id: string }>(`select public.add_offline_votes($1, $2, $3, 1000, 100000, 'sponsor', 'GoldStar FM', $4, 'Launch') as id`, [paid, paidCat, kobby, proof()])).id);
    expect(await total(paid)).toBe(0);
    await expect(as(db, ADJOA, () => q(`select public.decide_offline_votes($1, true)`, [id]))).rejects.toThrow(/Another owner or admin/);
    await expect(as(db, YAW, () => q(`select public.decide_offline_votes($1, true)`, [id]))).rejects.toThrow(/Only owners and admins/);
    expect(await as(db, KOFI, async () => (await one<{ s: string }>(`select public.decide_offline_votes($1, true) as s`, [id])).s)).toBe("approved");
    expect(await as(db, KOFI, async () => (await one<{ s: string }>(`select public.decide_offline_votes($1, true) as s`, [id])).s)).toBe("approved");
    expect(await total(paid)).toBe(1000);
    const row = await one<{ channel: string; reason: string }>(`select channel, reason from public.votes where event_id = $1`, [paid]);
    expect(row).toEqual({ channel: "offline", reason: "Offline (sponsor: GoldStar FM)" });
  });

  it("rejecting needs a reason and adds nothing", async () => {
    const id = await as(db, KOFI, async () => (await one<{ id: string }>(`select public.add_offline_votes($1, $2, $3, 5, 500, 'cash', null, $4, null) as id`, [paid, paidCat, kobby, proof()])).id);
    await expect(as(db, ADJOA, () => q(`select public.decide_offline_votes($1, false, '')`, [id]))).rejects.toThrow(/reason/);
    expect(await as(db, ADJOA, async () => (await one<{ s: string }>(`select public.decide_offline_votes($1, false, 'No receipt') as s`, [id])).s)).toBe("rejected");
    expect(await total(paid)).toBe(1000);
  });

  it("free polls take offline entries with no money (paper ballots)", async () => {
    const id = await as(db, KOFI, async () => (await one<{ id: string }>(`select public.add_offline_votes($1, $2, $3, 40, 0, 'paper_ballot', 'Hall box', $4, null) as id`, [poll, pollCat, ama, `${tenant}/${poll}/box.jpg`])).id);
    await as(db, ADJOA, () => q(`select public.decide_offline_votes($1, true)`, [id]));
    expect(await total(poll)).toBe(42);
  });
});

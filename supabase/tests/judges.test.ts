import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Judges (O9, O9b): criteria, invites, scoring, submit locks, hidden until release, weighted result.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer
const ABENA = "44444444-4444-4444-8444-444444444444"; // judge
const KWAME = "55555555-5555-4555-8555-555555555555"; // judge
const ESI = "22222222-2222-4222-8222-222222222222"; // stranger

let db: PGlite;
let tenant: string;
let eventId: string;
let round: string;
let cat: string;
let otherCat: string;
let ama: string;
let efua: string;
let crit: string[] = [];
let abenaJ: string;
let kwameJ: string;

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const score = (user: string, judge: string, contestant: string, criterion: string, s: number | null) =>
  as(db, user, () => q(`select public.save_judge_score($1, $2, $3, $4, $5::smallint)`, [judge, cat, contestant, criterion, s]));

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, YAW, "yaw@akomaevents.com");
  await addUser(db, ABENA, "abena@judges.gh");
  await addUser(db, KWAME, "Kwame@Judges.gh");
  await addUser(db, ESI, "esi@kca.edu.gh");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await as(db, KOFI, async () => {
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')`, [tenant, YAW]);
    eventId = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, opens_at, closes_at) values ($1, 'free_poll', 'Miss Akoma 2026', 'miss-akoma', now() - interval '1 hour', now() + interval '7 days') returning id`,
      [tenant],
    ))[0]!.id;
    cat = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Talent') returning id`, [eventId, tenant]))[0]!.id;
    otherCat = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Evening wear') returning id`, [eventId, tenant]))[0]!.id;
    for (const [n, set] of [["Ama Owusu", (x: string) => (ama = x)], ["Efua Mensah", (x: string) => (efua = x)]] as const) {
      const id = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, $3) returning id`, [eventId, tenant, n]))[0]!.id;
      set(id);
      await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [cat, id, tenant]);
      await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [otherCat, id, tenant]);
    }
    await q(`delete from public.rounds where event_id = $1`, [eventId]);
    await q(`insert into public.rounds (event_id, tenant_id, position, name, mode, weight_pct) values ($1, $2, 1, 'Public vote', 'public', 70)`, [eventId, tenant]);
    round = (await q<{ id: string }>(`insert into public.rounds (event_id, tenant_id, position, name, mode, weight_pct) values ($1, $2, 2, 'Judges', 'judges', 30) returning id`, [eventId, tenant]))[0]!.id;
  });
});

describe("criteria and invites", () => {
  it("publishing needs criteria adding to 100%", async () => {
    const problems = async () => as(db, KOFI, async () => (await q<{ p: string[] }>(`select public.event_publish_problems($1) as p`, [eventId]))[0]!.p);
    expect(await problems()).toContain("criteria");
    await as(db, KOFI, async () => {
      for (const [i, n, w] of [[1, "Stage presence", 40], [2, "Talent", 40], [3, "Q&A", 20]] as const) {
        crit.push((await q<{ id: string }>(`insert into public.judging_criteria (tenant_id, event_id, round_id, position, name, weight_pct) values ($1, $2, $3, $4, $5, $6) returning id`, [tenant, eventId, round, i, n, w]))[0]!.id);
      }
    });
    expect(await problems()).toEqual([]);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'scheduled')`, [eventId]));
  });

  it("viewers cannot set criteria or invite judges", async () => {
    await expect(as(db, YAW, () => q(`insert into public.judging_criteria (tenant_id, event_id, round_id, name, weight_pct) values ($1, $2, $3, 'X', 10)`, [tenant, eventId, round]))).rejects.toThrow(/row-level security/);
    await expect(as(db, YAW, () => q(`insert into public.judges (tenant_id, event_id, round_id, name, email) values ($1, $2, $3, 'X', 'x@y.co')`, [tenant, eventId, round]))).rejects.toThrow(/row-level security/);
  });

  it("invites link on sign-in by email, case-insensitive", async () => {
    await as(db, KOFI, async () => {
      abenaJ = (await q<{ id: string }>(`insert into public.judges (tenant_id, event_id, round_id, name, email, category_ids) values ($1, $2, $3, 'Abena Boateng', 'abena@judges.gh', $4) returning id`, [tenant, eventId, round, [cat]]))[0]!.id;
      kwameJ = (await q<{ id: string }>(`insert into public.judges (tenant_id, event_id, round_id, name, email, category_ids) values ($1, $2, $3, 'Kwame Asare', 'kwame@judges.gh', $4) returning id`, [tenant, eventId, round, [cat]]))[0]!.id;
    });
    await expect(as(db, KOFI, () => q(`insert into public.judges (tenant_id, event_id, round_id, name, email) values ($1, $2, $3, 'Dup', 'ABENA@judges.gh')`, [tenant, eventId, round]))).rejects.toThrow(/duplicate/);
    expect(await as(db, ABENA, async () => (await q<{ n: number }>(`select public.claim_judge_invites() as n`))[0]!.n)).toBe(1);
    expect(await as(db, KWAME, async () => (await q<{ n: number }>(`select public.claim_judge_invites() as n`))[0]!.n)).toBe(1);
    const home = await as(db, ABENA, () => q<{ category_name: string; entries: number; scored: number }>(`select * from public.judge_home()`));
    expect(home).toHaveLength(1);
    expect(home[0]).toMatchObject({ category_name: "Talent", entries: 2, scored: 0 });
    expect(await as(db, ESI, () => q(`select * from public.judge_home()`))).toHaveLength(0);
  });
});

describe("scoring", () => {
  it("judges score only their own categories, 0 to 10", async () => {
    await expect(as(db, ABENA, () => q(`select public.save_judge_score($1, $2, $3, $4, 5::smallint)`, [abenaJ, otherCat, ama, crit[0]]))).rejects.toThrow(/Not one of your categories/);
    await expect(score(KWAME, abenaJ, ama, crit[0]!, 5)).rejects.toThrow(/Not one of your categories/);
    await expect(score(ABENA, abenaJ, ama, crit[0]!, 11)).rejects.toThrow(/0 to 10/);
    await score(ABENA, abenaJ, ama, crit[0]!, 8);
    await score(ABENA, abenaJ, ama, crit[0]!, 9);
    expect(await as(db, ABENA, () => q(`select score from public.judge_scores where judge_id = $1`, [abenaJ]))).toEqual([{ score: 9 }]);
  });

  it("nobody else can read scores, not even the owner", async () => {
    expect(await as(db, KOFI, () => q(`select * from public.judge_scores`))).toHaveLength(0);
    expect(await as(db, KWAME, () => q(`select * from public.judge_scores`))).toHaveLength(0);
    await expect(as(db, ABENA, () => q(`insert into public.judge_scores (judge_id, category_id, contestant_id, criterion_id, score) values ($1, $2, $3, $4, 1)`, [abenaJ, cat, efua, crit[0]]))).rejects.toThrow(/permission denied/);
  });

  it("criteria lock once scoring starts", async () => {
    await expect(as(db, KOFI, () => q(`update public.judging_criteria set weight_pct = 30 where id = $1`, [crit[0]]))).rejects.toThrow(/cannot change now/);
  });

  it("submit needs every entry scored or marked did not perform, then locks", async () => {
    await expect(as(db, ABENA, () => q(`select public.submit_judge_category($1, $2)`, [abenaJ, cat]))).rejects.toThrow(/2 entries have no score yet/);
    await score(ABENA, abenaJ, ama, crit[1]!, 8);
    await score(ABENA, abenaJ, ama, crit[2]!, 7);
    await expect(as(db, ABENA, () => q(`select public.submit_judge_category($1, $2)`, [abenaJ, cat]))).rejects.toThrow(/1 entry has no score yet/);
    await as(db, ABENA, () => q(`select public.set_judge_skip($1, $2, $3, true)`, [abenaJ, cat, efua]));
    const progress = await as(db, KOFI, () => q<{ name: string; scored: number; submitted: number }>(`select * from public.judging_progress($1)`, [round]));
    expect(progress.find((p) => p.name === "Abena Boateng")).toMatchObject({ scored: 2, submitted: 0 });
    expect(await as(db, ABENA, async () => (await q<{ n: number }>(`select public.submit_judge_category($1, $2) as n`, [abenaJ, cat]))[0]!.n)).toBe(1);
    await expect(score(ABENA, abenaJ, ama, crit[0]!, 1)).rejects.toThrow(/submitted this category/);
  });
});

describe("release and results", () => {
  it("results stay hidden until release", async () => {
    expect(await as(db, KOFI, () => q(`select * from public.judge_results($1)`, [round]))).toHaveLength(0);
  });

  it("release waits for every judge, unless there is a reason; only owners and admins", async () => {
    await expect(as(db, YAW, () => q(`select public.release_judge_scores($1)`, [round]))).rejects.toThrow(/Only owners and admins/);
    await expect(as(db, KOFI, () => q(`select public.release_judge_scores($1)`, [round]))).rejects.toThrow(/Not every judge has submitted/);
    for (const c of crit) {
      await score(KWAME, kwameJ, ama, c, 6);
      await score(KWAME, kwameJ, efua, c, 10);
    }
    await as(db, KWAME, () => q(`select public.submit_judge_category($1, $2)`, [kwameJ, cat]));
    expect(await as(db, KOFI, async () => (await q<{ s: string }>(`select public.release_judge_scores($1) as s`, [round]))[0]!.s)).toBe("released");
    await expect(score(KWAME, kwameJ, ama, crit[0]!, 1)).rejects.toThrow(/released|submitted/);
  });

  it("weighted score per judge, averaged across judges; skipped entries leave that judge out", async () => {
    const rows = await as(db, KOFI, () => q<{ contestant_id: string; score: string; judges: number }>(`select * from public.judge_results($1)`, [round]));
    const by = Object.fromEntries(rows.map((r) => [r.contestant_id, r]));
    // Abena: 9*.4 + 8*.4 + 7*.2 = 8.2; Kwame: 6 → avg 7.1
    expect(Number(by[ama]!.score)).toBeCloseTo(7.1);
    expect(by[ama]!.judges).toBe(2);
    expect(Number(by[efua]!.score)).toBe(10);
    expect(by[efua]!.judges).toBe(1);
    // Public cannot read results before the event closes.
    expect(await as(db, ESI, () => q(`select * from public.judge_results($1)`, [round]))).toHaveLength(0);
  });
});

describe("judge entries", () => {
  it("lists a category with the judge's own scores and skips", async () => {
    const rows = await as(db, ABENA, () => q<{ name: string; skipped: boolean; scores: Record<string, number> }>(`select * from public.judge_entries($1, $2)`, [abenaJ, cat]));
    expect(rows.map((r) => r.name).sort()).toEqual(["Ama Owusu", "Efua Mensah"]);
    expect(rows.find((r) => r.name === "Efua Mensah")!.skipped).toBe(true);
    expect(Object.values(rows.find((r) => r.name === "Ama Owusu")!.scores).sort()).toEqual([7, 8, 9]);
    await expect(as(db, KWAME, () => q(`select * from public.judge_entries($1, $2)`, [abenaJ, cat]))).rejects.toThrow(/Not one of your categories/);
  });
});

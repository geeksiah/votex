import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Event settings and the Lock rule (master plan §3), and Finance numbers (O15).
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner, Akoma Events
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer at Akoma Events
const AMA = "44444444-4444-4444-8444-444444444444"; // finance at Akoma Events
const KWAME = "55555555-5555-4555-8555-555555555555"; // admin at Akoma Events
const ESI = "22222222-2222-4222-8222-222222222222"; // owner, another organiser

let db: PGlite;
let akoma: string;
let eventId: string;

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const asService = async <T>(fn: () => Promise<T>) => {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
};
const save = (user: string, changes: Record<string, unknown>, reason: string | null = null, event = eventId) =>
  as(db, user, () => q(`select public.update_event_settings($1, $2::jsonb, $3)`, [event, JSON.stringify(changes), reason]));
const row = async (event = eventId) =>
  (await q<Record<string, unknown>>(`select * from public.events where id = $1`, [event]))[0]!;
const settingsLog = () =>
  q<{ reason: string; data: { field: string; from: unknown; to: unknown } }>(
    `select reason, data from public.audit_log where action = 'event.settings_changed' order by id`,
  );

/** A paid voting event with one contestant in one category, ready to publish. */
async function readyEvent(slug: string, opensIn: string) {
  return as(db, KOFI, async () => {
    const id = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, price_minor, opens_at, closes_at)
       values ($1, 'paid_voting', 'Akoma Music Awards 2026', $2, 100, now() + $3::interval, now() + interval '14 days') returning id`,
      [akoma, slug, opensIn],
    ))[0]!.id;
    const cat = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Afrobeats Song') returning id`, [id, akoma]))[0]!.id;
    const k = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, 'Kobby Asiedu') returning id`, [id, akoma]))[0]!.id;
    await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [cat, k, akoma]);
    return { id, cat, k };
  });
}

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, YAW, "yaw@akomaevents.com");
  await addUser(db, AMA, "ama@akomaevents.com");
  await addUser(db, KWAME, "kwame@akomaevents.com");
  await addUser(db, ESI, "esi@kca.edu.gh");
  akoma = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await as(db, ESI, () => q(`select public.create_tenant('Kumasi Campus Awards')`));
  await as(db, KOFI, async () => {
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')`, [akoma, YAW]);
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'finance')`, [akoma, AMA]);
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'admin')`, [akoma, KWAME]);
  });
  await q(`update public.tenants set payout_subaccount = 'ACCT_test123', payout_label = 'MTN MoMo ••• 318' where id = $1`, [akoma]);
  const e = await readyEvent("ama-2026", "-1 hour");
  eventId = e.id;
});

describe("drafts", () => {
  it("anything changes freely before publishing, with nothing logged", async () => {
    await save(KOFI, { slug: "akoma-music-awards", currency: "NGN", price_minor: 200, quick_picks: [5, 1, 20], default_pick: 5 });
    await save(KOFI, { currency: "GHS", price_minor: 100, quick_picks: [1, 10, 50, 100], default_pick: 10 });
    const e = await row();
    expect(e.slug).toBe("akoma-music-awards");
    expect(e.currency).toBe("GHS");
    expect(await settingsLog()).toEqual([]);
  });

  it("refuses unknown settings and a default pick that is not a quick pick", async () => {
    await expect(save(KOFI, { status: "live" })).rejects.toThrow(/Unknown setting/);
    await expect(save(KOFI, { tenant_id: akoma })).rejects.toThrow(/Unknown setting/);
    await expect(save(KOFI, { default_pick: 7 })).rejects.toThrow(/quick picks/);
  });

  it("viewers, finance and other organisers cannot change anything", async () => {
    for (const who of [YAW, AMA, ESI]) {
      await expect(save(who, { name: "Changed" })).rejects.toThrow(/Only owners and admins/);
      await as(db, who, () => q(`update public.events set name = 'Changed' where id = $1`, [eventId]));
    }
    expect((await row()).name).toBe("Akoma Music Awards 2026");
  });

  it("only owners delete drafts", async () => {
    const draft = await as(db, KOFI, async () =>
      (await q<{ id: string }>(`insert into public.events (tenant_id, type, name, slug) values ($1, 'paid_voting', 'Miss Akoma 2026', 'miss-akoma-2026') returning id`, [akoma]))[0]!.id,
    );
    for (const who of [KWAME, YAW, ESI]) {
      await as(db, who, () => q(`delete from public.events where id = $1`, [draft]));
    }
    expect(await q(`select id from public.events where id = $1`, [draft])).toHaveLength(1);
    await as(db, KOFI, () => q(`delete from public.events where id = $1`, [draft]));
    expect(await q(`select id from public.events where id = $1`, [draft])).toHaveLength(0);
  });
});

describe("after voting opens", () => {
  beforeAll(async () => {
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'live')`, [eventId]));
  });

  it("the link and currency never change", async () => {
    await expect(save(KOFI, { slug: "ama-2027" }, "Typo on the poster")).rejects.toThrow(/link cannot change/);
    await expect(save(KOFI, { currency: "NGN" }, "Wrong currency")).rejects.toThrow(/currency cannot change/);
    await expect(as(db, KOFI, () => q(`update public.events set slug = 'ama-2027' where id = $1`, [eventId]))).rejects.toThrow(/link cannot change/);
  });

  it("name, description and accent change without a reason and are not logged", async () => {
    await save(KOFI, { name: "Akoma Music Awards", description: "Vote for your favourite artistes.", accent: "#0B6E4F" });
    const e = await row();
    expect(e.name).toBe("Akoma Music Awards");
    expect(e.accent).toBe("#0B6E4F");
    expect(await settingsLog()).toEqual([]);
  });

  it("a new price needs a reason and is logged with from and to", async () => {
    await expect(save(KOFI, { price_minor: 200 })).rejects.toThrow(/Enter a reason/);
    await expect(save(KOFI, { price_minor: 200 }, "  ")).rejects.toThrow(/Enter a reason/);
    await expect(as(db, KOFI, () => q(`update public.events set price_minor = 200 where id = $1`, [eventId]))).rejects.toThrow(/Enter a reason/);
    expect(Number((await row()).price_minor)).toBe(100);

    await save(KOFI, { price_minor: 200 }, "Finals cost more");
    expect(Number((await row()).price_minor)).toBe(200);
    expect(await settingsLog()).toEqual([{ reason: "Finals cost more", data: { field: "price_minor", from: 100, to: 200 } }]);
  });

  it("quick picks, results and the phone limit need a reason; one log row per field", async () => {
    await expect(save(KOFI, { quick_picks: [1, 5, 10, 50], default_pick: 5 })).rejects.toThrow(/Enter a reason/);
    await expect(save(KOFI, { show_live_results: false })).rejects.toThrow(/Enter a reason/);
    await expect(save(KOFI, { hide_results_last_hours: 24 })).rejects.toThrow(/Enter a reason/);
    await expect(save(KOFI, { max_votes_per_phone: 500 })).rejects.toThrow(/Enter a reason/);

    await save(KOFI, { show_live_results: false, hide_results_last_hours: 24, max_votes_per_phone: 500 }, "Sponsor asked for a surprise finish");
    const fields = (await settingsLog()).slice(1).map((l) => l.data.field);
    expect(fields).toEqual(["show_live_results", "hide_results_last_hours", "max_votes_per_phone"]);
    const e = await row();
    expect(e.show_live_results).toBe(false);
    expect(e.hide_results_last_hours).toBe(24);
    expect(e.max_votes_per_phone).toBe(500);
  });

  it("saving the same values again needs no reason", async () => {
    await save(KOFI, { price_minor: 200, show_live_results: false });
  });

  it("the opening time cannot move once open; the closing time moves forward with a reason", async () => {
    await expect(save(KOFI, { opens_at: new Date(Date.now() + 3_600_000).toISOString() }, "Start later")).rejects.toThrow(/already open/);
    await expect(save(KOFI, { closes_at: new Date(Date.now() - 60_000).toISOString() }, "End now")).rejects.toThrow(/in the future/);
    const later = new Date(Date.now() + 21 * 86_400_000).toISOString();
    await expect(save(KOFI, { closes_at: later })).rejects.toThrow(/Enter a reason/);
    await save(KOFI, { closes_at: later }, "Extended by one week for the sponsors");
    const last = (await settingsLog()).at(-1)!;
    expect(last.data.field).toBe("closes_at");
    expect(last.reason).toBe("Extended by one week for the sponsors");
  });

  it("viewers, finance and other organisers still cannot change anything", async () => {
    for (const who of [YAW, AMA, ESI]) {
      await expect(save(who, { price_minor: 50 }, "Cheaper")).rejects.toThrow(/Only owners and admins/);
      await as(db, who, () => q(`update public.events set price_minor = 50 where id = $1`, [eventId]));
    }
    expect(Number((await row()).price_minor)).toBe(200);
  });

  it("closing voting needs a reason; closed events cannot reopen by moving dates", async () => {
    await expect(as(db, KOFI, () => q(`select public.change_event_status($1, 'closed')`, [eventId]))).rejects.toThrow(/Enter a reason/);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'closed', 'Show night is over')`, [eventId]));
    const future = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await expect(save(KOFI, { closes_at: future }, "Open again")).rejects.toThrow(/Voting has closed/);
    await expect(as(db, KOFI, () => q(`update public.events set closes_at = $2 where id = $1`, [eventId, future]))).rejects.toThrow(/Voting has closed/);
    expect((await row()).status).toBe("closed");
  });
});

describe("published but not open yet", () => {
  it("dates and price change without a reason; the link is already fixed", async () => {
    const e = await readyEvent("miss-ghana-2026", "3 days");
    expect(await as(db, KOFI, async () => (await q<{ s: string }>(`select public.change_event_status($1, 'scheduled') as s`, [e.id]))[0]!.s)).toBe("scheduled");
    const before = (await settingsLog()).length;
    await save(KOFI, { price_minor: 150, opens_at: new Date(Date.now() + 5 * 86_400_000).toISOString() }, null, e.id);
    expect(Number((await row(e.id)).price_minor)).toBe(150);
    expect((await settingsLog()).length).toBe(before);
    await expect(save(KOFI, { slug: "miss-ghana" }, null, e.id)).rejects.toThrow(/link cannot change/);
    await expect(save(KOFI, { opens_at: null }, null, e.id)).rejects.toThrow(/Set both dates/);
    // Admins can change settings too.
    await save(KWAME, { name: "Miss Ghana 2026" }, null, e.id);
    expect((await row(e.id)).name).toBe("Miss Ghana 2026");
  });

  it("status changes still move dates on their own: open early, pause, open, close early", async () => {
    const e = await readyEvent("ghana-campus-queen", "2 days");
    const to = (s: string, reason: string | null = null) =>
      as(db, KOFI, async () => (await q<{ s: string }>(`select public.change_event_status($1, $2, $3) as s`, [e.id, s, reason]))[0]!.s);
    const before = (await settingsLog()).length;
    expect(await to("scheduled")).toBe("scheduled");
    // Opening early moves the opening time to now, with no reason needed.
    expect(await to("live")).toBe("live");
    expect(new Date((await row(e.id)).opens_at as string).getTime()).toBeLessThanOrEqual(Date.now());
    expect(await to("paused", "Checking late MTN MoMo payments")).toBe("paused");
    expect(await to("live")).toBe("live");
    // Closing early moves the closing time to now; the reason is required by change_event_status.
    expect(await to("closed", "Final held a week early")).toBe("closed");
    expect(new Date((await row(e.id)).closes_at as string).getTime()).toBeLessThanOrEqual(Date.now());
    // These are status changes, logged as such, not as settings changes.
    expect((await settingsLog()).length).toBe(before);
  });

  it("the minute job closes finished events", async () => {
    const e = await readyEvent("akwaaba-awards", "-2 hours");
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'live')`, [e.id]));
    // Move the closing time into the past as the database owner, then run the job.
    await db.exec(`alter table public.events disable trigger events_settings_lock`);
    await q(`update public.events set closes_at = now() - interval '1 minute' where id = $1`, [e.id]);
    await db.exec(`alter table public.events enable trigger events_settings_lock`);
    await q(`select private.advance_event_statuses()`);
    expect((await row(e.id)).status).toBe("closed");
  });
});

describe("finance", () => {
  beforeAll(async () => {
    // Two paid orders on the first event (credited by the webhook), one left pending.
    const second = await readyEvent("ghana-dj-awards", "-1 hour");
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'live')`, [second.id]));
    const order = async (cat: string, k: string, votes: number) =>
      (await as(db, null, () => q<{ reference: string }>(`select * from public.start_vote_order($1, $2, $3, 'mobile_money')`, [cat, k, votes])))[0]!.reference;
    const a = await order(second.cat, second.k, 10); // 10 × 1.00 = 10.00, Votex fee 1.00
    const b = await order(second.cat, second.k, 5); // 5.00, fee 0.50
    await order(second.cat, second.k, 3); // stays pending
    await asService(() => q(`select public.credit_vote_order($1, 'T1', 1000, 'GHS', now(), 'MTN MoMo · 024 ••• 318', '0240000318', 20, '{}')`, [a]));
    await asService(() => q(`select public.credit_vote_order($1, 'T2', 500, 'GHS', now(), 'Telecel Cash · 020 ••• 114', '0200000114', 10, '{}')`, [b]));
  });

  it("owners, admins and finance see the totals; paid to you is after both fees", async () => {
    for (const who of [KOFI, KWAME, AMA]) {
      const [s] = await as(db, who, () =>
        q<{ currency: string; payments: string; votes: string; revenue_minor: string; votex_fee_minor: string; paystack_fee_minor: string; paid_to_you_minor: string }>(
          `select * from public.tenant_finance_summary($1)`,
          [akoma],
        ),
      );
      expect(s!.currency).toBe("GHS");
      expect(Number(s!.payments)).toBe(2);
      expect(Number(s!.votes)).toBe(15);
      expect(Number(s!.revenue_minor)).toBe(1500);
      expect(Number(s!.votex_fee_minor)).toBe(150);
      expect(Number(s!.paystack_fee_minor)).toBe(30);
      expect(Number(s!.paid_to_you_minor)).toBe(1320);
    }
  });

  it("lists money per event, including published events with no payments yet", async () => {
    const rows = await as(db, AMA, () =>
      q<{ name: string; status: string; payments: string; revenue_minor: string; paid_to_you_minor: string }>(`select * from public.tenant_event_revenue($1)`, [akoma]),
    );
    expect(rows[0]).toMatchObject({ name: "Akoma Music Awards 2026", status: "live" });
    expect(Number(rows[0]!.revenue_minor)).toBe(1500);
    expect(Number(rows[0]!.paid_to_you_minor)).toBe(1320);
    expect(rows.map((r) => Number(r.payments))).toEqual([2, 0, 0, 0, 0]);
  });

  it("viewers and other organisers cannot see money", async () => {
    for (const who of [YAW, ESI]) {
      await expect(as(db, who, () => q(`select * from public.tenant_finance_summary($1)`, [akoma]))).rejects.toThrow(/Only owners and finance/);
      await expect(as(db, who, () => q(`select * from public.tenant_event_revenue($1)`, [akoma]))).rejects.toThrow(/Only owners and finance/);
    }
    await expect(as(db, null, () => q(`select * from public.tenant_finance_summary($1)`, [akoma]))).rejects.toThrow(/permission denied/);
  });
});

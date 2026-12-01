import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Contestant portal: a contestant sees their own page by email; votes and place follow the settings.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner
const KOBBY = "44444444-4444-4444-8444-444444444444"; // contestant
const ESI = "55555555-5555-4555-8555-555555555555"; // someone else

let db: PGlite;
let tenant: string;
let eventId: string;
let cat: string;
let kobby: string;
let ama: string;

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const page = (user: string) => as(db, user, async () => (await q<{ p: Record<string, unknown> }>(`select public.contestant_portal($1) as p`, [kobby]))[0]!.p);

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, KOBBY, "Kobby.Asiedu@gmail.com");
  await addUser(db, ESI, "esi@gmail.com");
  tenant = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await as(db, KOFI, async () => {
    eventId = (await q<{ id: string }>(
      `insert into public.events (tenant_id, type, name, slug, opens_at, closes_at, poll_limit) values ($1, 'free_poll', 'AMA', 'ama', now() - interval '1 hour', now() + interval '7 days', 1) returning id`,
      [tenant],
    ))[0]!.id;
    cat = (await q<{ id: string }>(`insert into public.categories (event_id, tenant_id, name) values ($1, $2, 'Best Song') returning id`, [eventId, tenant]))[0]!.id;
    for (const [n, set] of [["Kobby Asiedu", (x: string) => (kobby = x)], ["Ama Serwaa", (x: string) => (ama = x)]] as const) {
      const id = (await q<{ id: string }>(`insert into public.contestants (event_id, tenant_id, name) values ($1, $2, $3) returning id`, [eventId, tenant, n]))[0]!.id;
      set(id);
      await q(`insert into public.category_entries (category_id, contestant_id, tenant_id) values ($1, $2, $3)`, [cat, id, tenant]);
    }
    await q(`insert into public.contestant_contacts (contestant_id, tenant_id, email) values ($1, $2, 'kobby.asiedu@gmail.com')`, [kobby, tenant]);
  });
  await q(`insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel) values ($1, $2, $3, $4, 30, 'web'), ($1, $2, $3, $5, 50, 'web')`, [tenant, eventId, cat, kobby, ama]);
});

describe("contestant portal", () => {
  it("nothing shows before the event is published", async () => {
    expect(await as(db, KOBBY, () => q(`select * from public.my_contestant_pages()`))).toHaveLength(0);
    await expect(page(KOBBY)).rejects.toThrow(/not published/);
    await as(db, KOFI, () => q(`select public.change_event_status($1, 'scheduled')`, [eventId]));
  });

  it("the contestant finds their page by email, any letter case", async () => {
    const pages = await as(db, KOBBY, () => q<{ name: string; event_slug: string }>(`select name, event_slug from public.my_contestant_pages()`));
    expect(pages).toEqual([{ name: "Kobby Asiedu", event_slug: "ama" }]);
  });

  it("shows their own votes and no place by default; never other contestants' counts", async () => {
    const p = await page(KOBBY);
    const c = (p.categories as Record<string, unknown>[])[0]!;
    expect(c).toMatchObject({ name: "Best Song", votes: 30, today: 30, rank: null, of: 2 });
    expect(JSON.stringify(p)).not.toContain("50");
  });

  it("place shows when the organiser turns it on; votes hide when turned off", async () => {
    await as(db, KOFI, () => q(`update public.events set portal_show_rank = true, portal_show_votes = false where id = $1`, [eventId]));
    const c = ((await page(KOBBY)).categories as Record<string, unknown>[])[0]!;
    expect(c).toMatchObject({ votes: null, rank: 2, of: 2 });
  });

  it("other people cannot open the page", async () => {
    await expect(page(ESI)).rejects.toThrow(/Not your page/);
    await expect(as(db, null, () => q(`select public.contestant_portal($1)`, [kobby]))).rejects.toThrow(/permission denied/);
  });
});

import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";

// credit_vote_order after a refund, and after a late mobile money approval.
describe("credit guard", () => {
  let db: PGlite;
  const credit = async (ref: string) =>
    (await db.query<{ r: string }>(`select public.credit_vote_order($1, 'P-' || $1, 500, 'GHS', now(), 'x', 'k', 0, '{}') as r`, [ref])).rows[0]!.r;

  beforeAll(async () => {
    db = await freshDb();
    // Bare orders without the event setup; foreign keys are not what this test is about.
    await db.exec(`set session_replication_role = replica;`);
    for (const [ref, status] of [["VX-REFUND01", "refunded"], ["VX-LATEMOMO", "failed"]]) {
      await db.query(
        `insert into public.vote_orders (reference, tenant_id, event_id, category_id, contestant_id, votes, unit_price_minor, amount_minor, fee_minor, currency, method, status)
         values ($1, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 5, 100, 500, 50, 'GHS', 'mobile_money', $2)`,
        [ref, status],
      );
    }
  });

  it("never credits a refunded order again", async () => {
    expect(await credit("VX-REFUND01")).toBe("already");
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.votes where votes > 0`);
    expect(rows[0]!.n).toBe(0);
  });

  it("still credits a failed order whose payment later succeeds, once", async () => {
    expect(await credit("VX-LATEMOMO")).toBe("credited");
    expect(await credit("VX-LATEMOMO")).toBe("already");
  });
});

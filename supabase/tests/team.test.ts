import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addUser, as, freshDb } from "./db";

// Team and roles (O18): invites, joining on sign-in, role changes, removals and the activity log.
const KOFI = "11111111-1111-4111-8111-111111111111"; // owner, Akoma Events
const AMA = "44444444-4444-4444-8444-444444444444"; // admin at Akoma Events
const YAW = "33333333-3333-4333-8333-333333333333"; // viewer at Akoma Events
const ESI = "22222222-2222-4222-8222-222222222222"; // owner, another organiser
const ABENA = "55555555-5555-4555-8555-555555555555"; // invited to Akoma Events as finance
const KWAME = "66666666-6666-4666-8666-666666666666"; // signs in, never invited

let db: PGlite;
let akoma: string;

const q = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const invite = (user: string, email: string, role: string) =>
  as(db, user, async () => (await q<{ id: string }>(`insert into public.tenant_invites (tenant_id, email, role) values ($1, $2, $3) returning id`, [akoma, email, role]))[0]!.id);
const roleOf = async (user: string) =>
  (await q<{ role: string }>(`select role from public.tenant_members where tenant_id = $1 and user_id = $2`, [akoma, user]))[0]?.role;
const actions = async () => (await q<{ action: string }>(`select action from public.audit_log where tenant_id = $1 and action like 'team.%' order by id`, [akoma])).map((r) => r.action);

beforeAll(async () => {
  db = await freshDb();
  await addUser(db, KOFI, "kofi@akomaevents.com");
  await addUser(db, AMA, "ama@akomaevents.com");
  await addUser(db, YAW, "yaw@akomaevents.com");
  await addUser(db, ESI, "esi@kca.edu.gh");
  await addUser(db, ABENA, "Abena.Owusu@gmail.com");
  await addUser(db, KWAME, "kwame@gmail.com");
  akoma = await as(db, KOFI, async () => (await q<{ id: string }>(`select public.create_tenant('Akoma Events') as id`))[0]!.id);
  await as(db, ESI, () => q(`select public.create_tenant('Kumasi Campus Awards')`));
  await as(db, KOFI, async () => {
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'admin')`, [akoma, AMA]);
    await q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')`, [akoma, YAW]);
  });
});

describe("invites", () => {
  it("an owner invites; the email is stored in lower case and the invite is logged", async () => {
    await invite(KOFI, "  Abena.Owusu@Gmail.com ", "finance");
    const rows = await as(db, KOFI, () => q<{ email: string; role: string; invited_by: string }>(`select email, role, invited_by from public.tenant_invites`));
    expect(rows).toEqual([{ email: "abena.owusu@gmail.com", role: "finance", invited_by: KOFI }]);
    expect(await actions()).toContain("team.invited");
  });

  it("refuses a second pending invite for the same email", async () => {
    await expect(invite(KOFI, "abena.owusu@gmail.com", "viewer")).rejects.toThrow(/duplicate key/);
  });

  it("refuses people already on the team", async () => {
    await expect(invite(KOFI, "YAW@akomaevents.com", "admin")).rejects.toThrow(/Already on your team/);
  });

  it("refuses emails that are not emails", async () => {
    await expect(invite(KOFI, "kwesi at gmail", "viewer")).rejects.toThrow(/check constraint/);
  });

  it("an admin invites, but cannot invite an owner", async () => {
    await invite(AMA, "efua@akomaevents.com", "viewer");
    await expect(invite(AMA, "nana@akomaevents.com", "owner")).rejects.toThrow(/row-level security/);
  });

  it("a viewer cannot invite", async () => {
    await expect(invite(YAW, "kojo@akomaevents.com", "viewer")).rejects.toThrow(/row-level security/);
  });

  it("another organiser cannot see or add invites", async () => {
    expect(await as(db, ESI, () => q(`select id from public.tenant_invites`))).toEqual([]);
    await expect(invite(ESI, "kojo@kca.edu.gh", "viewer")).rejects.toThrow(/row-level security/);
  });

  it("the whole team sees the invites", async () => {
    expect(await as(db, YAW, () => q(`select id from public.tenant_invites`))).toHaveLength(2);
  });

  it("only owners and admins revoke, and a revoke cannot be undone", async () => {
    const [efua] = await as(db, KOFI, () => q<{ id: string }>(`select id from public.tenant_invites where email = 'efua@akomaevents.com'`));
    const viewerTry = await as(db, YAW, () => q(`update public.tenant_invites set revoked_at = now() where id = $1 returning id`, [efua!.id]));
    expect(viewerTry).toEqual([]);
    const [r] = await as(db, AMA, () => q<{ revoked_by: string }>(`update public.tenant_invites set revoked_at = '2000-01-01' where id = $1 returning revoked_by, revoked_at`, [efua!.id]));
    expect(r!.revoked_by).toBe(AMA);
    const back = await as(db, KOFI, () => q(`update public.tenant_invites set revoked_at = null where id = $1 returning id`, [efua!.id]));
    expect(back).toEqual([]);
    expect(await actions()).toContain("team.invite_revoked");
  });

  it("invite fields other than revoke cannot be changed", async () => {
    await expect(as(db, KOFI, () => q(`update public.tenant_invites set role = 'owner'`))).rejects.toThrow(/permission denied/);
  });
});

describe("joining on sign-in", () => {
  it("someone who was not invited joins nothing", async () => {
    expect(await as(db, KWAME, async () => (await q<{ n: number }>(`select public.accept_my_invites() as n`))[0]!.n)).toBe(0);
    expect(await as(db, KWAME, () => q(`select tenant_id from public.tenant_members`))).toEqual([]);
  });

  it("cannot accept someone else's invite by writing to the tables", async () => {
    await expect(as(db, KWAME, () => q(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'finance')`, [akoma, KWAME]))).rejects.toThrow(
      /row-level security/,
    );
    const changed = await as(db, KWAME, () => q(`update public.tenant_invites set revoked_at = now() returning id`));
    expect(changed).toEqual([]);
  });

  it("signed-out people cannot accept", async () => {
    await expect(as(db, null, () => q(`select public.accept_my_invites()`))).rejects.toThrow(/permission denied/);
  });

  it("the invited person joins with the invited role, matched without case", async () => {
    expect(await as(db, ABENA, async () => (await q<{ n: number }>(`select public.accept_my_invites() as n`))[0]!.n)).toBe(1);
    expect(await roleOf(ABENA)).toBe("finance");
    const [inv] = await q<{ accepted_by: string }>(`select accepted_by from public.tenant_invites where email = 'abena.owusu@gmail.com'`);
    expect(inv!.accepted_by).toBe(ABENA);
    expect(await actions()).toContain("team.joined");
    // A second sign-in joins nothing new.
    expect(await as(db, ABENA, async () => (await q<{ n: number }>(`select public.accept_my_invites() as n`))[0]!.n)).toBe(0);
  });

  it("a revoked invite cannot be accepted", async () => {
    await addUser(db, "77777777-7777-4777-8777-777777777777", "efua@akomaevents.com");
    expect(await as(db, "77777777-7777-4777-8777-777777777777", async () => (await q<{ n: number }>(`select public.accept_my_invites() as n`))[0]!.n)).toBe(0);
  });
});

describe("roles and removal", () => {
  it("an admin changes a role, and the change is logged", async () => {
    const r = await as(db, AMA, () => q(`update public.tenant_members set role = 'viewer' where tenant_id = $1 and user_id = $2 returning user_id`, [akoma, ABENA]));
    expect(r).toHaveLength(1);
    expect(await roleOf(ABENA)).toBe("viewer");
    const [log] = await q<{ data: { from: string; to: string; email: string } }>(`select data from public.audit_log where action = 'team.role_changed'`);
    expect(log!.data).toMatchObject({ from: "finance", to: "viewer", email: "Abena.Owusu@gmail.com" });
  });

  it("an admin cannot make anyone an owner or change an owner", async () => {
    await expect(as(db, AMA, () => q(`update public.tenant_members set role = 'owner' where tenant_id = $1 and user_id = $2`, [akoma, ABENA]))).rejects.toThrow(/row-level security/);
    expect(await as(db, AMA, () => q(`update public.tenant_members set role = 'viewer' where tenant_id = $1 and user_id = $2 returning user_id`, [akoma, KOFI]))).toEqual([]);
    expect(await roleOf(KOFI)).toBe("owner");
  });

  it("a viewer cannot change roles or remove anyone", async () => {
    expect(await as(db, YAW, () => q(`update public.tenant_members set role = 'admin' where tenant_id = $1 returning user_id`, [akoma]))).toEqual([]);
    expect(await as(db, YAW, () => q(`delete from public.tenant_members where tenant_id = $1 returning user_id`, [akoma]))).toEqual([]);
  });

  it("the last owner cannot be removed or demoted", async () => {
    await expect(as(db, KOFI, () => q(`delete from public.tenant_members where tenant_id = $1 and user_id = $2`, [akoma, KOFI]))).rejects.toThrow(/at least one owner/);
    await expect(as(db, KOFI, () => q(`update public.tenant_members set role = 'admin' where tenant_id = $1 and user_id = $2`, [akoma, KOFI]))).rejects.toThrow(/at least one owner/);
  });

  it("an owner removes someone, and the removal is logged", async () => {
    const r = await as(db, KOFI, () => q(`delete from public.tenant_members where tenant_id = $1 and user_id = $2 returning user_id`, [akoma, ABENA]));
    expect(r).toHaveLength(1);
    expect(await roleOf(ABENA)).toBeUndefined();
    expect((await actions()).filter((a) => a === "team.removed")).toHaveLength(1);
  });

  it("the activity log cannot be written directly", async () => {
    await expect(as(db, KOFI, () => q(`insert into public.audit_log (tenant_id, action) values ($1, 'team.joined')`, [akoma]))).rejects.toThrow(/permission denied/);
  });
});

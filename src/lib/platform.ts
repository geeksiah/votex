import "server-only";
import { notFound, redirect } from "next/navigation";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Votex staff (P1–P8). A signed-in person is staff when they have a platform_staff row. The first owner is
// whoever signs in with an address in PLATFORM_OWNER_EMAILS (comma-separated) while no staff exist; staff
// invited later join when they first sign in with the invited email. After the check, pages read and write
// with the service role; every change is written to platform_audit.

export type StaffRole = "owner" | "finance" | "compliance" | "support" | "operations";
export type Staff = { userId: string; email: string; role: StaffRole; scope: string };

/** What each role may do (P5). Owners can do everything. */
export const CAN: Record<string, StaffRole[]> = {
  clients: ["owner", "finance", "compliance", "support", "operations"],
  fee: ["owner", "finance"],
  suspend: ["owner", "compliance"],
  verify: ["owner", "compliance"],
  fraud: ["owner", "compliance"],
  payments: ["owner", "finance", "support"],
  settings: ["owner"],
  sms: ["owner", "operations"],
  staff: ["owner"],
};

export async function requireStaff(area?: keyof typeof CAN) {
  const supabase = await createClient();
  const db = adminClient();
  if (!supabase || !db) notFound();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect(`/sign-in?next=${encodeURIComponent("/platform")}`);
  const userId = claims.sub;
  const email = typeof claims.email === "string" ? claims.email.toLowerCase() : "";

  let { data: row } = await db.from("platform_staff").select("role, scope").eq("user_id", userId).maybeSingle();
  if (!row && email) {
    const { data: invite } = await db.from("platform_staff_invites").select("role, scope").eq("email", email).maybeSingle();
    const owners = (process.env.PLATFORM_OWNER_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    const { count } = await db.from("platform_staff").select("user_id", { count: "exact", head: true });
    const role = invite?.role ?? (owners.includes(email) && !count ? "owner" : null);
    if (role) {
      await db.from("platform_staff").insert({ user_id: userId, role, scope: invite?.scope ?? "All countries" });
      if (invite) await db.from("platform_staff_invites").delete().eq("email", email);
      await audit(db, userId, "staff.joined", null, email, null, { role });
      row = { role, scope: invite?.scope ?? "All countries" };
    }
  }
  if (!row) notFound();
  await db.from("platform_staff").update({ last_seen_at: new Date().toISOString() }).eq("user_id", userId);
  const staff: Staff = { userId, email, role: row.role as StaffRole, scope: row.scope };
  if (area && !CAN[area]!.includes(staff.role)) notFound();
  return { db, staff };
}

export async function audit(
  db: NonNullable<ReturnType<typeof adminClient>>,
  actor: string,
  action: string,
  tenantId: string | null,
  target: string | null,
  reason: string | null,
  data: Record<string, unknown> = {},
) {
  await db.from("platform_audit").insert({ actor_id: actor, action, tenant_id: tenantId, target, reason, data });
}

export const roleName: Record<StaffRole, string> = { owner: "Owner", finance: "Finance", compliance: "Compliance", support: "Support", operations: "Operations" };

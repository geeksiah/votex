import type { Metadata } from "next";
import { PlatformShell } from "@/components/platform/platform-shell";
import { requireStaff, roleName, type StaffRole } from "@/lib/platform";
import { dateTime } from "@/lib/when";
import { StaffView } from "./staff-view";

export const metadata: Metadata = { title: "Staff" };
export const dynamic = "force-dynamic";

// P5 · Staff and roles: people, their role and scope, last seen; invites; what each role can do.
export default async function StaffPage() {
  const { db, staff } = await requireStaff("staff");
  const [{ data: rows }, { data: invites }] = await Promise.all([
    db.from("platform_staff").select("user_id, role, scope, last_seen_at, created_at").order("created_at"),
    db.from("platform_staff_invites").select("email, role, scope, created_at").order("created_at"),
  ]);
  const people = await Promise.all(
    (rows ?? []).map(async (r) => ({
      userId: r.user_id as string,
      email: (await db.auth.admin.getUserById(r.user_id)).data.user?.email ?? "",
      role: roleName[r.role as StaffRole],
      scope: r.scope as string,
      seen: r.last_seen_at ? dateTime(r.last_seen_at) : "Not yet",
      me: r.user_id === staff.userId,
    })),
  );
  return (
    <PlatformShell staff={staff} active="staff">
      <StaffView people={people} invites={(invites ?? []).map((i) => ({ email: i.email as string, role: roleName[i.role as StaffRole], scope: i.scope as string }))} />
    </PlatformShell>
  );
}

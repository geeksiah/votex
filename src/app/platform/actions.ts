"use server";

import { revalidatePath } from "next/cache";
import { isValidEmail, normaliseEmail } from "@/app/sign-in/auth-helpers";
import { linkEmail, sendEmail } from "@/lib/email";
import { audit, requireStaff, type StaffRole } from "@/lib/platform";

// Platform staff actions. Each checks the staff role, writes with the service role and logs to platform_audit.

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const site = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");

export async function setClientFee(tenantId: string, bps: number | null, reason: string): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("fee");
  if (!isId(tenantId)) return { error: "Client not found" };
  if (bps !== null && (!Number.isInteger(bps) || bps < 0 || bps > 5000)) return { error: "Fee is 0% to 50%" };
  if (reason.trim().length < 3) return { error: "Enter a reason" };
  const { data: t } = await db.from("tenants").select("fee_basis_points").eq("id", tenantId).maybeSingle();
  if (!t) return { error: "Client not found" };
  const { error } = await db.from("tenants").update({ fee_basis_points: bps }).eq("id", tenantId);
  if (error) return { error: "Not saved" };
  await audit(db, staff.userId, "client.fee_changed", tenantId, tenantId, reason.trim(), { from: t.fee_basis_points, to: bps });
  revalidatePath("/platform", "layout");
  return {};
}

export async function setClientSms(tenantId: string, on: boolean): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("sms");
  if (!isId(tenantId)) return { error: "Client not found" };
  const { error, data } = await db.from("tenants").update({ sms_enabled: on }).eq("id", tenantId).select("id");
  if (error || !data?.length) return { error: "Not saved" };
  await audit(db, staff.userId, on ? "client.sms_on" : "client.sms_off", tenantId, tenantId, null);
  revalidatePath("/platform", "layout");
  return {};
}

export async function setClientUssd(tenantId: string, on: boolean): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("sms");
  if (!isId(tenantId)) return { error: "Client not found" };
  const { error, data } = await db.from("tenants").update({ ussd_allowed: on }).eq("id", tenantId).select("id");
  if (error || !data?.length) return { error: "Not saved" };
  // Events that already had USSD switched on get (or lose) their codes now.
  if (on) await db.from("events").update({ ussd_enabled: true }).eq("tenant_id", tenantId).eq("ussd_enabled", true);
  else await db.from("events").update({ ussd_code: null }).eq("tenant_id", tenantId).not("ussd_code", "is", null);
  await audit(db, staff.userId, on ? "client.ussd_on" : "client.ussd_off", tenantId, tenantId, null);
  revalidatePath("/platform", "layout");
  return {};
}

export async function setSuspended(tenantId: string, suspend: boolean, reason: string): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("suspend");
  if (!isId(tenantId)) return { error: "Client not found" };
  if (reason.trim().length < 3) return { error: "Enter a reason" };
  const { error } = await db
    .from("tenants")
    .update(suspend ? { suspended_at: new Date().toISOString(), suspended_reason: reason.trim().slice(0, 300) } : { suspended_at: null, suspended_reason: null })
    .eq("id", tenantId);
  if (error) return { error: "Not saved" };
  await audit(db, staff.userId, suspend ? "client.suspended" : "client.resumed", tenantId, tenantId, reason.trim());
  revalidatePath("/platform", "layout");
  return {};
}

export async function decideVerification(tenantId: string, decision: "verified" | "more_needed" | "rejected", note: string): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("verify");
  if (!isId(tenantId)) return { error: "Client not found" };
  if (decision !== "verified" && note.trim().length < 3) return { error: "Tell the client what to fix" };
  const { data: t } = await db.from("tenants").select("name, verification_status").eq("id", tenantId).maybeSingle();
  if (!t) return { error: "Client not found" };
  if (t.verification_status !== "waiting") return { error: "This client is not waiting for a check" };
  const { error } = await db
    .from("tenants")
    .update({ verification_status: decision, verification_note: note.trim().slice(0, 500) || null, verified_at: decision === "verified" ? new Date().toISOString() : null })
    .eq("id", tenantId);
  if (error) return { error: "Not saved" };
  await audit(db, staff.userId, `verification.${decision}`, tenantId, tenantId, note.trim() || null);
  // Tell the owners.
  const { data: owners } = await db.from("tenant_members").select("user_id").eq("tenant_id", tenantId).eq("role", "owner");
  for (const o of owners ?? []) {
    const { data: u } = await db.auth.admin.getUserById(o.user_id);
    if (!u.user?.email) continue;
    await sendEmail({
      to: u.user.email,
      ...linkEmail({
        event: t.name,
        heading: decision === "verified" ? "Your organisation is verified" : decision === "more_needed" ? "We need a little more to verify you" : "We could not verify your organisation",
        line: decision === "verified" ? "You can publish paid events and receive payouts." : note.trim(),
        button: decision === "verified" ? "Go to your events" : "Update your details",
        url: decision === "verified" ? `${site()}/events` : `${site()}/settings/verify`,
        footer: "Sent by Votex.",
      }),
    });
  }
  revalidatePath("/platform", "layout");
  return {};
}

export async function savePlatformSettings(changes: Record<string, unknown>, reason: string): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("settings");
  const allowed = ["fee_basis_points", "require_verification", "large_refund_minor", "sms_bulk_limit", "ussd_base", "settlement_wait_hours"];
  const clean = Object.fromEntries(Object.entries(changes).filter(([k]) => allowed.includes(k)));
  if (!Object.keys(clean).length) return {};
  const fee = clean.fee_basis_points as number | undefined;
  if (fee !== undefined && (!Number.isInteger(fee) || fee < 0 || fee > 5000)) return { error: "Fee is 0% to 50%" };
  if (reason.trim().length < 3) return { error: "Enter a reason" };
  const { data: before } = await db.rpc("platform_settings_get");
  const { error } = await db.rpc("platform_settings_set", { p_changes: clean });
  if (error) return { error: "Not saved. Check the values." };
  await audit(db, staff.userId, "platform.settings_changed", null, null, reason.trim(), { before, changes: clean });
  revalidatePath("/platform", "layout");
  return {};
}

export async function inviteStaff(email: string, role: StaffRole, scope: string): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("staff");
  const e = normaliseEmail(email);
  if (!isValidEmail(e)) return { error: "Enter an email" };
  if (!["owner", "finance", "compliance", "support", "operations"].includes(role)) return { error: "Choose a role" };
  const { error } = await db.from("platform_staff_invites").upsert({ email: e, role, scope: scope.trim().slice(0, 60) || "All countries", invited_by: staff.userId });
  if (error) return { error: "Not saved" };
  await audit(db, staff.userId, "staff.invited", null, e, null, { role, scope });
  await sendEmail({
    to: e,
    ...linkEmail({
      event: "Votex Platform",
      heading: "You are invited to Votex staff",
      line: `Sign in with this email to open the platform (${role}).`,
      button: "Open Votex Platform",
      url: `${site()}/sign-in?next=/platform`,
      footer: "Sent by Votex.",
    }),
  });
  revalidatePath("/platform/staff");
  return {};
}

export async function removeStaff(target: { userId?: string; email?: string }): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("staff");
  if (target.userId) {
    if (target.userId === staff.userId) return { error: "You cannot remove yourself" };
    const { count } = await db.from("platform_staff").select("user_id", { count: "exact", head: true }).eq("role", "owner").neq("user_id", target.userId);
    const { data: row } = await db.from("platform_staff").select("role").eq("user_id", target.userId).maybeSingle();
    if (row?.role === "owner" && !count) return { error: "Keep at least one owner" };
    await db.from("platform_staff").delete().eq("user_id", target.userId);
  } else if (target.email) {
    await db.from("platform_staff_invites").delete().eq("email", target.email);
  }
  await audit(db, staff.userId, "staff.removed", null, target.userId ?? target.email ?? null, null);
  revalidatePath("/platform/staff");
  return {};
}

/** Staff close a client's flag as fine (logged on both sides). */
export async function markFlagFine(flagId: string): Promise<{ error?: string }> {
  const { db, staff } = await requireStaff("fraud");
  if (!isId(flagId)) return { error: "Flag not found" };
  const { data: f } = await db.from("fraud_flags").select("id, tenant_id, event_id, status, title, summary").eq("id", flagId).maybeSingle();
  if (!f) return { error: "Flag not found" };
  if (f.status === "held") return { error: "The client is holding these votes. Ask them to release or refund." };
  if (f.status !== "open") return {};
  await db.from("fraud_flags").update({ status: "fine", reviewed_at: new Date().toISOString(), note: "Checked by Votex" }).eq("id", flagId);
  await db.from("audit_log").insert({ tenant_id: f.tenant_id, actor_id: null, action: "flag.fine", target_type: "event", target_id: f.event_id, reason: "Checked by Votex", data: { event_id: f.event_id, flag: f.id, title: f.title, summary: f.summary } });
  await audit(db, staff.userId, "flag.fine", f.tenant_id, f.id, null, { title: f.title });
  revalidatePath("/platform", "layout");
  return {};
}

import "server-only";
import { intlDigits, maskPhone } from "./phone";
import { adminClient } from "./supabase/admin";

// SMS through Arkesel (Ghana). One-to-one messages only (voter codes, ticket links, single invites), and only
// for organisers the platform has switched SMS on for. Bulk sends stay on email. Every send is logged with the
// number masked.

export type SmsKind = "ballot_code" | "ticket" | "invite" | "test";

const API = "https://sms.arkesel.com/api/v2/sms/send";

export function smsReady(): boolean {
  return !!process.env.ARKESEL_API_KEY && /^[A-Za-z0-9 ]{3,11}$/.test(process.env.SMS_SENDER_ID ?? "");
}

/** GSM text is 160 characters a part (153 when split); longer messages cost more. */
export function smsParts(text: string): number {
  return text.length <= 160 ? 1 : Math.ceil(text.length / 153);
}

export async function smsAllowed(tenantId: string): Promise<boolean> {
  if (!smsReady()) return false;
  const db = adminClient();
  if (!db) return false;
  const { data } = await db.from("tenants").select("sms_enabled").eq("id", tenantId).maybeSingle<{ sms_enabled: boolean }>();
  return !!data?.sms_enabled;
}

/** Sends one SMS if this organiser has SMS. Returns false when it was not sent (no SMS, bad number, provider error). */
export async function sendSms(o: { tenantId: string; eventId?: string | null; to: string; text: string; kind: SmsKind }): Promise<boolean> {
  const to = intlDigits(o.to);
  if (!to || !(await smsAllowed(o.tenantId))) return false;
  const db = adminClient()!;
  const text = o.text.slice(0, 459);
  let ok = false;
  let ref: string | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(API, {
      method: "POST",
      headers: { "api-key": process.env.ARKESEL_API_KEY!, "Content-Type": "application/json" },
      body: JSON.stringify({ sender: process.env.SMS_SENDER_ID, message: text, recipients: [to] }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as { status?: string; message?: string; data?: { id?: string }[] } | null;
    ok = res.ok && body?.status === "success";
    ref = body?.data?.[0]?.id ?? null;
    if (!ok) error = (body?.message ?? `HTTP ${res.status}`).slice(0, 200);
  } catch (e) {
    error = e instanceof Error ? e.message.slice(0, 200) : "Network error";
  }
  await db.from("sms_log").insert({ tenant_id: o.tenantId, event_id: o.eventId ?? null, kind: o.kind, to_mask: maskPhone(to), parts: smsParts(text), status: ok ? "sent" : "failed", provider_ref: ref, error });
  return ok;
}

import "server-only";
import { chargeMobileMoney, paystackKey, PaystackError, phonePayerKey, submitChargeOtp, type ChargeStatus } from "./paystack";
import { networkOf } from "./phone";
import { adminClient } from "./supabase/admin";
import type { ChargeOutcome, UssdContestant, UssdDeps, UssdEvent, UssdState } from "./ussd";

// Wires the USSD menu to the database (service role) and Paystack. Sessions are kept in public.ussd_sessions,
// which only the service role can read.

type Db = NonNullable<ReturnType<typeof adminClient>>;

export function siteHostName(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/** The platform USSD number for screens ("*800#"); the default when the platform has not set one. */
export async function ussdBaseCode(): Promise<string> {
  const db = adminClient();
  return db ? ussdBase(db) : "*800#";
}

export async function ussdBase(db: Db): Promise<string> {
  const { data } = await db.rpc("platform_settings_get");
  const base = (data as { ussd_base?: string } | null)?.ussd_base;
  return base && /^\*[\d*]+#$/.test(base) ? base : "*800#";
}

function outcome(r: ChargeStatus): ChargeOutcome {
  switch (r.status) {
    case "send_otp":
      return { kind: "otp" };
    case "failed":
      return { kind: "failed", message: r.display_text ?? r.message ?? undefined };
    default:
      // pay_offline, pending, ongoing, success: the network prompt is on its way (or done); the webhook credits.
      return { kind: "prompt" };
  }
}

function failure(e: unknown): ChargeOutcome {
  if (e instanceof PaystackError) return { kind: "failed", message: e.message };
  // Timed out: the charge may still go through, and the payment re-check will credit it.
  return { kind: "slow" };
}

export function ussdDeps(db: Db, phone: string, network: string | null, sessionId: string): UssdDeps {
  const provider = networkOf(phone, network);
  let pending: { reference: string; amountMinor: number; feeMinor: number; currency: string; subaccount: string; eventSlug: string } | null = null;

  return {
    host: siteHostName(),

    async findEvent(code) {
      const { data } = await db
        .from("events")
        .select("id, name, slug, type, status, opens_at, closes_at, currency, ussd_enabled")
        .eq("ussd_code", code)
        .maybeSingle<{ id: string; name: string; slug: string; type: string; status: UssdEvent["status"]; opens_at: string | null; closes_at: string | null; currency: string; ussd_enabled: boolean }>();
      if (!data) return null;
      return { id: data.id, name: data.name, slug: data.slug, type: data.type, status: data.status, opensAt: data.opens_at, closesAt: data.closes_at, currency: data.currency, ussd: data.ussd_enabled };
    },

    async contestants(eventId) {
      type Row = { id: string; name: string; code: string; category_entries: { categories: { id: string; name: string; visible: boolean; deleted_at: string | null; position: number } | null }[] };
      const { data } = await db
        .from("contestants")
        .select("id, name, code, category_entries(categories(id, name, visible, deleted_at, position))")
        .eq("event_id", eventId)
        .eq("visible", true)
        .is("deleted_at", null)
        .returns<Row[]>();
      return (data ?? [])
        .map((c): UssdContestant => ({
          id: c.id,
          name: c.name,
          code: c.code,
          categories: c.category_entries
            .map((e) => e.categories)
            .filter((k): k is NonNullable<typeof k> => !!k && k.visible && !k.deleted_at)
            .sort((a, b) => a.position - b.position)
            .map((k) => ({ id: k.id, name: k.name })),
        }))
        .filter((c) => c.categories.length > 0);
    },

    async price(categoryId) {
      const { data } = await db.rpc("ussd_price", { p_category: categoryId });
      return typeof data === "number" ? data : data === null ? null : Number(data);
    },

    async startOrder({ categoryId, contestantId, votes }) {
      if (!paystackKey()) return { error: "Payments are not set up yet. Please try again later." };
      if (!provider) return { error: "Pay with MTN MoMo, Telecel Cash or AT Money. Vote on the web for other ways to pay." };
      const { data, error } = await db.rpc("start_ussd_vote_order", { p_category: categoryId, p_contestant: contestantId, p_votes: votes, p_phone_key: phonePayerKey(phone) });
      const o = (data as { reference: string; amount_minor: number; fee_minor: number; currency: string; subaccount: string; event_slug: string }[] | null)?.[0];
      if (error || !o) return { error: error?.message && error.message.length < 120 ? error.message : "Something went wrong. You have not been charged. Please try again." };
      pending = { reference: o.reference, amountMinor: Number(o.amount_minor), feeMinor: Number(o.fee_minor), currency: o.currency, subaccount: o.subaccount, eventSlug: o.event_slug };
      return { reference: o.reference, amountMinor: Number(o.amount_minor) };
    },

    async charge(reference) {
      const o = pending;
      if (!o || o.reference !== reference || !provider) return { kind: "failed" };
      try {
        return outcome(
          await chargeMobileMoney({
            reference,
            amountMinor: o.amountMinor,
            currency: o.currency,
            email: `voter+${reference.toLowerCase()}@votex.eventpeepo.com`,
            phone,
            provider,
            subaccount: o.subaccount,
            feeMinor: o.feeMinor,
            metadata: { reference, channel: "ussd", session: sessionId },
            // USSD gateways wait about 10 seconds for an answer.
            timeoutMs: 6_000,
          }),
        );
      } catch (e) {
        return failure(e);
      }
    },

    async submitOtp(reference, otp) {
      try {
        return outcome(await submitChargeOtp(reference, otp, 6_000));
      } catch (e) {
        return failure(e);
      }
    },
  };
}

export async function loadSession(db: Db, id: string): Promise<UssdState | null> {
  const { data } = await db.from("ussd_sessions").select("state").eq("id", id).maybeSingle<{ state: UssdState }>();
  return data?.state ?? null;
}

export async function saveSession(db: Db, id: string, provider: string, phone: string, state: UssdState | null): Promise<void> {
  if (!state) {
    await db.from("ussd_sessions").delete().eq("id", id);
    return;
  }
  await db.from("ussd_sessions").upsert({ id, provider, phone, state, updated_at: new Date().toISOString() });
}

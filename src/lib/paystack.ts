import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { maskPayer } from "./when";

// Paystack hosted checkout (master plan §5). The secret key lives only in the server environment.
// Votes are credited only after a webhook with a valid signature AND a status check by reference.

const API = "https://api.paystack.co";

export function paystackKey(): string | null {
  const k = process.env.PAYSTACK_SECRET_KEY;
  return k && /^sk_(test|live)_[A-Za-z0-9]+$/.test(k) ? k : null;
}

export function paystackTestMode(): boolean {
  return paystackKey()?.startsWith("sk_test_") ?? false;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = paystackKey();
  if (!key) throw new PaystackError("Payments are not set up yet");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
    signal: init.signal ?? AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
  if (!res.ok || !body?.status) throw new PaystackError(body?.message ?? `Paystack error ${res.status}`);
  return body.data as T;
}

export class PaystackError extends Error {}

export async function initializeCheckout(o: {
  reference: string;
  amountMinor: number;
  currency: string;
  email: string;
  /** "any": Paystack shows every channel (mobile money and card). */
  method: "mobile_money" | "card" | "any";
  subaccount: string;
  feeMinor: number;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}): Promise<{ authorization_url: string; access_code: string }> {
  return call("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      reference: o.reference,
      amount: o.amountMinor,
      currency: o.currency,
      email: o.email,
      channels: o.method === "any" ? ["mobile_money", "card"] : [o.method],
      subaccount: o.subaccount,
      // Votex fee goes to the main account; Paystack's own fee comes from the organiser's share.
      transaction_charge: o.feeMinor,
      bearer: "subaccount",
      callback_url: o.callbackUrl,
      metadata: o.metadata,
    }),
  });
}

/** Paystack's answer to a direct charge: what the payer has to do next. */
export type ChargeStatus = { status: string; reference: string; display_text?: string | null; message?: string | null };

/**
 * USSD voting: charge a mobile money wallet directly (no hosted page), with the same split as checkout.
 * Usually answers "pay_offline" (the network sends an approval prompt) or "send_otp" (the network texts a code).
 */
export async function chargeMobileMoney(o: {
  reference: string;
  amountMinor: number;
  currency: string;
  email: string;
  phone: string;
  provider: "mtn" | "vod" | "atl";
  subaccount: string;
  feeMinor: number;
  metadata: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<ChargeStatus> {
  return call("/charge", {
    method: "POST",
    body: JSON.stringify({
      reference: o.reference,
      amount: o.amountMinor,
      currency: o.currency,
      email: o.email,
      mobile_money: { phone: o.phone.startsWith("233") ? `0${o.phone.slice(3)}` : o.phone, provider: o.provider },
      subaccount: o.subaccount,
      transaction_charge: o.feeMinor,
      bearer: "subaccount",
      metadata: o.metadata,
    }),
    signal: AbortSignal.timeout(o.timeoutMs ?? 15_000),
  });
}

export async function submitChargeOtp(reference: string, otp: string, timeoutMs = 15_000): Promise<ChargeStatus> {
  return call("/charge/submit_otp", { method: "POST", body: JSON.stringify({ otp, reference }), signal: AbortSignal.timeout(timeoutMs) });
}

export type PaystackTransaction = {
  id: number;
  status: "success" | "failed" | "abandoned" | "ongoing" | "pending" | "processing" | "queued" | "reversed";
  reference: string;
  amount: number;
  currency: string;
  channel: string;
  fees: number | null;
  paid_at: string | null;
  gateway_response: string | null;
  customer: { email: string | null; phone: string | null } | null;
  authorization: { bank?: string | null; brand?: string | null; last4?: string | null; mobile_money_number?: string | null; signature?: string | null; channel?: string | null } | null;
};

export async function verifyTransaction(reference: string): Promise<PaystackTransaction> {
  return call(`/transaction/verify/${encodeURIComponent(reference)}`);
}

/** Paystack signs each webhook body with HMAC-SHA512 using the secret key. */
export function validSignature(rawBody: string, signature: string | null): boolean {
  const key = paystackKey();
  if (!key || !signature) return false;
  const expected = createHmac("sha512", key).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** "MTN MoMo · 024 ••• 318" or "Visa · •••• 4081" for receipts. */
export function paidWith(t: PaystackTransaction): string {
  const a = t.authorization ?? {};
  if (t.channel === "mobile_money") {
    const network = (a.bank ?? "").toUpperCase();
    const name = network.includes("MTN") ? "MTN MoMo" : network.includes("VOD") || network.includes("TELECEL") ? "Telecel Cash" : network.includes("ATL") || network.includes("AIRTEL") || network.includes("TIGO") ? "AT Money" : "Mobile money";
    const num = a.mobile_money_number ?? t.customer?.phone ?? null;
    return num ? `${name} · ${maskPayer(num)}` : name;
  }
  const brand = a.brand ? a.brand.charAt(0).toUpperCase() + a.brand.slice(1).toLowerCase() : "Card";
  return a.last4 ? `${brand} · •••• ${a.last4}` : brand;
}

/**
 * Who paid, for counting voters without keeping their number: the masked number or card plus a keyed
 * hash, e.g. "024 ••• 318 #9f2c41d0a7be3e15". The same payer always gives the same key; the full number
 * is never stored and cannot be recovered from the key.
 */
export function payerKey(t: PaystackTransaction): string | null {
  const a = t.authorization ?? {};
  const phone = localPhone((a.mobile_money_number ?? t.customer?.phone ?? "").replace(/\D/g, ""));
  const raw = phone || a.signature || "";
  if (!raw) return null;
  const hash = payerHash(raw);
  const label = phone ? maskPayer(phone) : a.last4 ? `•••• ${a.last4}` : "Card";
  return `${label} #${hash}`;
}

function payerHash(raw: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? paystackKey() ?? "votex";
  return createHmac("sha256", secret).update(raw).digest("hex").slice(0, 16);
}

/** Ghana numbers in one form ("0244123456") so the same wallet always gives the same payer key. */
function localPhone(digits: string): string {
  return digits.startsWith("233") && digits.length === 12 ? `0${digits.slice(3)}` : digits;
}

/** The payer key for a phone we already know (USSD), matching what payerKey gives after payment. */
export function phonePayerKey(intlDigits: string): string {
  const phone = localPhone(intlDigits);
  return `${maskPayer(phone)} #${payerHash(phone)}`;
}

export type Bank = { name: string; code: string; type: string };

export async function listBanks(currency: string): Promise<Bank[]> {
  const rows = await call<{ name: string; code: string; type: string; active: boolean }[]>(`/bank?currency=${encodeURIComponent(currency)}&perPage=200`);
  return rows.filter((b) => b.active !== false).map((b) => ({ name: b.name, code: b.code, type: b.type }));
}

export async function createSubaccount(o: { businessName: string; bankCode: string; accountNumber: string; percentageCharge: number; email?: string }): Promise<{ subaccount_code: string; account_name: string | null; settlement_bank: string }> {
  return call("/subaccount", {
    method: "POST",
    body: JSON.stringify({
      business_name: o.businessName,
      settlement_bank: o.bankCode,
      account_number: o.accountNumber,
      percentage_charge: o.percentageCharge,
      primary_contact_email: o.email,
    }),
  });
}

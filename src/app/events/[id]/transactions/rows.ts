// One payment as the Transactions screen and its CSV see it. Built on the server; the voter's phone or
// card is only ever masked ("024 ••• 318"), never sent in full.
import { minorDigits } from "@/lib/money";

export type TxStatus = "paid" | "pending" | "failed" | "refunded";
export type TxFilter = "all" | "paid" | "pending" | "failed";

export type TxRow = {
  id: string;
  reference: string;
  /** Table label: "Today, 20:30" or "21 Nov, 20:30". */
  when: string;
  /** Phone label: "20:30" today, else "21 Nov". */
  short: string;
  /** For the CSV: "21 Nov 2026" and "20:30" in the organiser's time zone. */
  date: string;
  time: string;
  startedLabel: string;
  paidLabel: string | null;
  voter: string;
  contestant: string;
  category: string;
  votes: number;
  amountMinor: number;
  feeMinor: number;
  /** Paystack's fee. Null when not known or when the person may not see it (only owners, admins, finance). */
  providerFeeMinor: number | null;
  currency: string;
  method: "mobile_money" | "card";
  channel: string;
  status: TxStatus;
  paidWith: string | null;
  /** Why it failed, in plain words. Null unless failed. */
  failure: string | null;
};

export const methodLabel = (m: string) => (m === "card" ? "Card" : "Mobile money");

export const channelLabel = (c: string) =>
  ({ web: "Event page", embed: "Embedded on a website", ussd: "USSD", ticket: "Ticket", offline: "Offline" })[c] ?? c;

/** Paystack and database reasons in plain words, for the team. */
export function plainFailure(reason: string | null): string {
  const r = reason ?? "";
  if (/amount did not match/i.test(r)) return "The amount paid did not match. No votes were added.";
  if (/insufficient/i.test(r)) return "Not enough money in the account. No money was taken.";
  if (/timeout|timed out|expired/i.test(r)) return "The voter did not approve in time. No money was taken.";
  if (/abandon|cancel/i.test(r)) return "The voter cancelled. No money was taken.";
  if (/declin|not honou?r|do not honou?r/i.test(r)) return "The bank or network declined it. No money was taken.";
  if (/pin|otp|authori[sz]/i.test(r)) return "The voter did not finish approving. No money was taken.";
  return "The payment did not go through. No money was taken.";
}

/** "12.50" for 1250 GHS minor units: plain numbers that add up in a spreadsheet. */
export function decimal(minor: number, currency: string): string {
  const d = minorDigits(currency);
  return (minor / 10 ** d).toFixed(d);
}

const statusLabel: Record<TxStatus, string> = { paid: "Paid", pending: "Pending", failed: "Failed", refunded: "Refunded" };

/** CSV with a byte-order mark so Excel reads "GH₵" and "•" correctly. */
export function transactionsCsv(rows: TxRow[], withProviderFee: boolean): string {
  // Cells that start like a formula are prefixed so spreadsheets show them as text.
  const esc = (v: string | number) => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = [
    "Date",
    "Time",
    "Reference",
    "Voter",
    "Contestant",
    "Category",
    "Votes",
    "Currency",
    "Amount",
    "Votex fee",
    ...(withProviderFee ? ["Paystack fee"] : []),
    "Status",
    "Paid with",
    "Method",
    "Channel",
    "Paid at",
    "Why it failed",
  ];
  const lines = rows.map((r) =>
    [
      r.date,
      r.time,
      r.reference,
      r.voter,
      r.contestant,
      r.category,
      r.votes,
      r.currency,
      decimal(r.amountMinor, r.currency),
      decimal(r.feeMinor, r.currency),
      ...(withProviderFee ? [r.providerFeeMinor === null ? "" : decimal(r.providerFeeMinor, r.currency)] : []),
      statusLabel[r.status],
      r.paidWith ?? "",
      methodLabel(r.method),
      channelLabel(r.channel),
      r.paidLabel ?? "",
      r.failure ?? "",
    ]
      .map(esc)
      .join(","),
  );
  return `﻿${[head.map(esc).join(","), ...lines].join("\r\n")}\r\n`;
}

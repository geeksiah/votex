// Phone numbers for USSD and SMS. Stored and sent as international digits without "+", e.g. 233244123456.

/** "0244 123 456", "+233 24 412 3456" or "233244123456" → "233244123456". Null when it is not a usable number. */
export function intlDigits(input: string, country = "233"): string | null {
  let d = input.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = country + d.slice(1);
  else if (d.length === 9 && country === "233") d = country + d;
  return /^[1-9]\d{8,14}$/.test(d) ? d : null;
}

/** "024 ••• 318": enough to recognise a number without keeping it. */
export function maskPhone(intl: string): string {
  const local = intl.startsWith("233") ? `0${intl.slice(3)}` : intl;
  return `${local.slice(0, 3)} ••• ${local.slice(-3)}`;
}

export type Network = "mtn" | "vod" | "atl";

const PREFIX: Record<string, Network> = {
  "24": "mtn", "25": "mtn", "53": "mtn", "54": "mtn", "55": "mtn", "59": "mtn",
  "20": "vod", "50": "vod",
  "26": "atl", "27": "atl", "56": "atl", "57": "atl",
};

/**
 * The mobile money network for Paystack ("mtn", "vod" for Telecel, "atl" for AT). The gateway's own network
 * name wins when it sends one (numbers can be ported); otherwise the Ghana prefix decides.
 */
export function networkOf(intl: string, hint?: string | null): Network | null {
  const h = (hint ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (h) {
    if (h.includes("MTN") || h === "62001") return "mtn";
    if (h.includes("VOD") || h.includes("TELECEL") || h === "62002") return "vod";
    if (h.includes("AIRTEL") || h.includes("TIGO") || h === "AT" || h.includes("ATMONEY") || h === "62003" || h === "62006") return "atl";
  }
  if (!intl.startsWith("233") || intl.length !== 12) return null;
  return PREFIX[intl.slice(3, 5)] ?? null;
}

export const NETWORK_NAME: Record<Network, string> = { mtn: "MTN MoMo", vod: "Telecel Cash", atl: "AT Money" };

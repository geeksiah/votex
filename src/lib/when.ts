// Dates and times as people read them in the event's country (default Ghana, GMT).
// "Tue 1 Dec, 9:00" · "Tue 1 Dec 2026, 9:00" · "14 Dec 2025, 22:00" · "20:30".

const f = (o: Intl.DateTimeFormatOptions, tz: string) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: tz });

export function timeOnly(iso: string | Date, tz = "Africa/Accra"): string {
  return f({ hour: "numeric", minute: "2-digit", hour12: false }, tz).format(new Date(iso));
}

/** "Tue 1 Dec, 9:00" */
export function dayTime(iso: string | Date, tz = "Africa/Accra"): string {
  const d = new Date(iso);
  return `${f({ weekday: "short", day: "numeric", month: "short" }, tz).format(d).replace(",", "")}, ${timeOnly(d, tz)}`;
}

/** "Tue 1 Dec 2026, 9:00" */
export function dayYearTime(iso: string | Date, tz = "Africa/Accra"): string {
  const d = new Date(iso);
  return `${f({ weekday: "short", day: "numeric", month: "short", year: "numeric" }, tz).format(d).replace(",", "")}, ${timeOnly(d, tz)}`;
}

/** "14 Dec 2025, 22:00" */
export function dateTime(iso: string | Date, tz = "Africa/Accra"): string {
  const d = new Date(iso);
  return `${f({ day: "numeric", month: "short", year: "numeric" }, tz).format(d)}, ${timeOnly(d, tz)}`;
}

/** "14 Dec 2025" */
export function dateOnly(iso: string | Date, tz = "Africa/Accra"): string {
  return f({ day: "numeric", month: "short", year: "numeric" }, tz).format(new Date(iso));
}

/** "Tue 1 Dec – Sun 20 Dec 2026" */
export function dayRange(a: string | Date, b: string | Date, tz = "Africa/Accra"): string {
  const s = f({ weekday: "short", day: "numeric", month: "short" }, tz).format(new Date(a)).replace(",", "");
  const e = f({ weekday: "short", day: "numeric", month: "short", year: "numeric" }, tz).format(new Date(b)).replace(",", "");
  return `${s} – ${e}`;
}

/** True when both moments fall on the same calendar day in the zone. */
export function sameDay(a: string | Date, b: string | Date, tz = "Africa/Accra"): boolean {
  const k = f({ year: "numeric", month: "2-digit", day: "2-digit" }, tz);
  return k.format(new Date(a)) === k.format(new Date(b));
}

/** Whole days left until a moment, never negative. */
export function daysLeft(iso: string | Date, now = new Date()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / 86_400_000));
}

/** "024 ••• 318" for a phone, "k•••@gmail.com" for an email. */
export function maskPayer(key: string | null): string {
  if (!key) return "—";
  // Stored payer keys are already masked: "024 ••• 318 #<hash>".
  if (key.includes(" #")) return key.split(" #")[0]!;
  if (key.includes("@")) {
    const [u, d] = key.split("@");
    return `${(u ?? "").slice(0, 1)}•••@${d}`;
  }
  const digits = key.replace(/\D/g, "");
  const local = digits.startsWith("233") ? `0${digits.slice(3)}` : digits;
  return local.length >= 6 ? `${local.slice(0, 3)} ••• ${local.slice(-3)}` : "•••";
}

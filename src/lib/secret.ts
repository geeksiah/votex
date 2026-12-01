import "server-only";
import { createHmac, randomBytes, randomInt } from "node:crypto";

// Codes and tokens are made here and only their keyed hashes reach the database, so a database copy
// alone cannot be used to vote or to guess codes.
function key(): string {
  const k = process.env.BALLOT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) throw new Error("BALLOT_SECRET is not set");
  return k;
}

export function keyedHash(value: string, purpose: string): string {
  return createHmac("sha256", key()).update(`${purpose}:${value}`).digest("hex");
}

export function sixDigitCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function token(): string {
  return randomBytes(32).toString("base64url");
}

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** "B7K2-9QX4": eight characters with no 0/O or 1/I mix-ups. */
export function receiptCode(): string {
  const b = randomBytes(8);
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[b[i]! % ALPHABET.length];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** "024 ••• 771" or "a•••@ridgeview.edu.gh": enough for the voter to know where the code went. */
export function maskContact(v: { email: string | null; phone: string | null }): string {
  if (v.email) {
    const [user, domain] = v.email.split("@");
    return `${user!.slice(0, 1)}•••@${domain}`;
  }
  if (v.phone) {
    const d = v.phone.replace(/\D/g, "");
    const local = d.startsWith("233") ? `0${d.slice(3)}` : d;
    return `${local.slice(0, 3)} ••• ${local.slice(-3)}`;
  }
  return "";
}

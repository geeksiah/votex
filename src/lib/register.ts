// Voter register files (O10 · Import). Pure functions so they run in the browser and in tests.
import { parseCsv } from "./csv";

export type RegisterField = "member_id" | "name" | "group" | "email" | "phone" | "skip";

export const REGISTER_FIELD_LABEL: Record<RegisterField, string> = {
  member_id: "ID",
  name: "Name",
  group: "Group",
  email: "Email",
  phone: "Phone",
  skip: "Don't import",
};

export function guessRegisterField(heading: string): RegisterField {
  const h = heading.trim().toLowerCase();
  if (/e-?mail/.test(h)) return "email";
  if (/phone|mobile|tel|momo|number$/.test(h) && !/id|index|student|member/.test(h)) return "phone";
  if (/\b(id|index|matric|student no|member no|staff no|number|no\.?)\b|\bid$/.test(h)) return "member_id";
  if (/name/.test(h)) return "name";
  if (/college|faculty|department|dept|school|branch|hall|house|group|level|class|region|chapter/.test(h)) return "group";
  return "skip";
}

export type RegisterRow = { member_id: string; name: string; group_name: string | null; email: string | null; phone: string | null };

export type CheckedRegister = {
  rows: RegisterRow[];
  total: number;
  duplicates: number[];
  noContact: number[];
  missing: number[];
  badEmail: number[];
};

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** "024 455 0771" → "+233244550771"; any other country code is kept; short or odd numbers are dropped. */
export function normalisePhone(raw: string, country = "233"): string | null {
  let d = raw.replace(/[^\d+]/g, "");
  if (!d) return null;
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = country + d.slice(1);
  return /^\d{7,15}$/.test(d) ? `+${d}` : null;
}

export function checkRegister(table: string[][], fields: RegisterField[], hasHeader: boolean): CheckedRegister {
  const body = hasHeader ? table.slice(1) : table;
  const col = (f: RegisterField) => fields.indexOf(f);
  const seen = new Set<string>();
  const out: CheckedRegister = { rows: [], total: body.length, duplicates: [], noContact: [], missing: [], badEmail: [] };
  body.forEach((r, i) => {
    const line = i + (hasHeader ? 2 : 1);
    const get = (f: RegisterField) => (col(f) >= 0 ? (r[col(f)] ?? "").trim() : "");
    const id = get("member_id").slice(0, 40);
    const name = get("name").slice(0, 80) || id;
    if (!id) return void out.missing.push(line);
    const key = id.toLowerCase();
    if (seen.has(key)) return void out.duplicates.push(line);
    seen.add(key);
    let email: string | null = get("email").toLowerCase() || null;
    if (email && !EMAIL.test(email)) {
      out.badEmail.push(line);
      email = null;
    }
    const phone = get("phone") ? normalisePhone(get("phone")) : null;
    if (!email) out.noContact.push(line);
    out.rows.push({ member_id: id, name, group_name: get("group").slice(0, 60) || null, email, phone });
  });
  return out;
}

export function readRegister(text: string) {
  const table = parseCsv(text);
  const first = table[0] ?? [];
  const fields = first.map(guessRegisterField);
  const hasHeader = fields.some((f) => f !== "skip");
  return { table, headings: hasHeader ? first : first.map((_, i) => `Column ${i + 1}`), fields: hasHeader ? fields : first.map((_, i) => (["member_id", "name", "group", "email", "phone"][i] ?? "skip") as RegisterField), hasHeader };
}

export const REGISTER_EXAMPLE = "Student ID,Name,College,Email,Phone\nRC/2023/0412,Abena Owusu-Ansah,Engineering,abena@ridgeview.edu.gh,0244550771\nRC/2023/0413,Kofi Agyeman,Science,kofi.a@ridgeview.edu.gh,\n";

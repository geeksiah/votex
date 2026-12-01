import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// B6 photo and file fields: a short-lived signed link to upload one file into the private
// nomination-files bucket, under {organiser}/{event}/. Only while nominations are open, only for a
// field of that event's form, only the allowed types and sizes. The team opens files with their session.
export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: Request) {
  let b: { eventId?: string; fieldId?: string; type?: string; size?: number };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Try again" }, { status: 400 });
  }
  if (!b.eventId || !UUID.test(b.eventId) || !b.fieldId || !UUID.test(b.fieldId)) return NextResponse.json({ error: "Try again" }, { status: 400 });
  const ext = TYPES[String(b.type)];
  const supabase = await createClient();
  const db = adminClient();
  if (!supabase || !db) return NextResponse.json({ error: "Try again later" }, { status: 503 });
  const [{ data: state }, { data: field }, { data: event }] = await Promise.all([
    supabase.rpc("nominations_status", { p_event: b.eventId }),
    supabase.from("nomination_fields").select("kind").eq("id", b.fieldId).eq("event_id", b.eventId).maybeSingle(),
    db.from("events").select("tenant_id").eq("id", b.eventId).maybeSingle(),
  ]);
  if (state !== "open" || !field || !event) return NextResponse.json({ error: "Nominations are not open" }, { status: 409 });
  if (!ext || (field.kind === "photo" && !b.type!.startsWith("image/"))) return NextResponse.json({ error: field.kind === "photo" ? "Choose a JPG, PNG or WebP photo" : "Choose a PDF, Word file or photo" }, { status: 400 });
  if (!Number.isFinite(b.size) || (b.size as number) > (field.kind === "photo" ? 5 : 10) * 1024 * 1024) return NextResponse.json({ error: `The file is over ${field.kind === "photo" ? 5 : 10} MB` }, { status: 400 });
  const path = `${event.tenant_id}/${b.eventId}/${randomUUID()}.${ext}`;
  const { data, error } = await db.storage.from("nomination-files").createSignedUploadUrl(path);
  if (error || !data) return NextResponse.json({ error: "Try again" }, { status: 500 });
  return NextResponse.json({ path, token: data.token });
}

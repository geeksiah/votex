import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { intlDigits } from "@/lib/phone";
import { adminClient } from "@/lib/supabase/admin";
import { dialExtension, ussdStep, type UssdReply } from "@/lib/ussd";
import { loadSession, saveSession, ussdBase, ussdDeps } from "@/lib/ussd-server";

// USSD gateway callback: /api/ussd/<provider>?key=<USSD_CALLBACK_SECRET>
//   "at"      Africa's Talking and gateways with the same format: form fields sessionId, serviceCode, phoneNumber,
//             text (every answer so far, joined by "*"), networkCode. Reply in plain text: "CON …" or "END …".
//   "arkesel" JSON sessionID, userID, newSession, msisdn, userData, network. Reply JSON with continueSession.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Parsed = { sessionId: string; phone: string; input: string; dialled: string; isNew: boolean | null; network: string | null; echo: Record<string, unknown> };

function keyOk(req: Request): boolean {
  const want = process.env.USSD_CALLBACK_SECRET;
  const got = new URL(req.url).searchParams.get("key") ?? "";
  if (!want || want.length < 16) return false;
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function fields(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)]));
  }
  const f = await req.formData().catch(() => null);
  const out: Record<string, string> = {};
  f?.forEach((v, k) => {
    if (typeof v === "string") out[k] = v;
  });
  return out;
}

function parse(provider: string, f: Record<string, string>): Parsed | null {
  if (provider === "at") {
    const text = f.text ?? "";
    const parts = text === "" ? [] : text.split("*");
    return {
      sessionId: f.sessionId ?? "",
      phone: f.phoneNumber ?? "",
      input: parts.at(-1) ?? "",
      dialled: f.serviceCode ?? "",
      // The first request has no answers yet; some gateways put the dialled extension in text instead.
      isNew: null,
      network: f.networkCode ?? null,
      echo: {},
    };
  }
  if (provider === "arkesel") {
    const isNew = f.newSession === "true" || f.newSession === "1";
    return {
      sessionId: f.sessionID ?? "",
      phone: f.msisdn ?? "",
      input: isNew ? "" : (f.userData ?? ""),
      dialled: isNew ? (f.userData ?? "") : "",
      isNew,
      network: f.network ?? null,
      echo: { sessionID: f.sessionID, userID: f.userID, msisdn: f.msisdn },
    };
  }
  return null;
}

function respond(provider: string, p: Parsed | null, r: UssdReply): Response {
  if (provider === "arkesel") return NextResponse.json({ ...(p?.echo ?? {}), message: r.text, continueSession: !r.end });
  return new Response(`${r.end ? "END" : "CON"} ${r.text}`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

const sorry = (text: string): UssdReply => ({ end: true, text, state: { step: "event" } });

export async function POST(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (provider !== "at" && provider !== "arkesel") return NextResponse.json({ error: "Unknown provider" }, { status: 404 });
  if (!keyOk(req)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });

  const p = parse(provider, await fields(req));
  const phone = p ? intlDigits(p.phone) : null;
  if (!p || !p.sessionId || p.sessionId.length > 120 || !phone) return respond(provider, p, sorry("Something went wrong. Please dial again."));

  const db = adminClient();
  if (!db) return respond(provider, p, sorry("Voting by USSD is not available right now. Please try again later."));

  try {
    const saved = p.isNew === true ? null : await loadSession(db, p.sessionId);
    const deps = ussdDeps(db, phone, p.network, p.sessionId);
    let reply: UssdReply;
    if (!saved) {
      // New session: the event code may come in the dial string (*800*24#) or, for "at", as the first text.
      const base = await ussdBase(db);
      const opening = dialExtension(p.dialled, base) || (provider === "at" ? p.input : "");
      reply = await ussdStep(null, "", deps, opening);
      // Housekeeping: forget sessions idle for an hour.
      await db.from("ussd_sessions").delete().lt("updated_at", new Date(Date.now() - 3_600_000).toISOString());
    } else {
      reply = await ussdStep(saved, p.input, deps);
    }
    await saveSession(db, p.sessionId, provider, phone, reply.end ? null : reply.state);
    return respond(provider, p, reply);
  } catch {
    return respond(provider, p, sorry("Something went wrong. You have not been charged. Please dial again."));
  }
}

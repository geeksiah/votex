import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { storageUrl } from "./event-metadata";
import { adminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import { supabaseEnv } from "./supabase/env";
import { keyedHash } from "./secret";

// Elections (Flow F). What the ballot shows, and the two short-lived cookies a voter carries:
// who asked for a code (to confirm it) and the ballot session (to cast). Both are httpOnly.

export type Candidate = { id: string; name: string; subtitle: string | null; photoUrl: string | null };
export type Position = { id: string; name: string; candidates: Candidate[] };

export const getBallot = cache(async (eventId: string): Promise<Position[]> => {
  const supabase = await createClient();
  if (!supabase) return [];
  const env = supabaseEnv();
  const [{ data: cats }, { data: people }] = await Promise.all([
    supabase.from("categories").select("id, name").eq("event_id", eventId).order("position").order("created_at"),
    supabase.from("contestants").select("id, name, subtitle, photo_path, category_entries(category_id)").eq("event_id", eventId).order("name"),
  ]);
  return (cats ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    candidates: (people ?? [])
      .filter((k) => (k.category_entries as unknown as { category_id: string }[]).some((e) => e.category_id === c.id))
      .map((k) => ({ id: k.id, name: k.name, subtitle: k.subtitle, photoUrl: k.photo_path && env ? storageUrl("contestant-photos", k.photo_path, env.url) : null })),
  }));
});

export const getElectionSettings = cache(async (eventId: string) => {
  const supabase = await createClient();
  const { data } = supabase ? await supabase.from("events").select("register_label, allow_blank_choice").eq("id", eventId).maybeSingle() : { data: null };
  return { registerLabel: data?.register_label ?? "Member ID", allowSkip: data?.allow_blank_choice ?? false };
});

const voterCookie = (eventId: string) => `vx_bv_${eventId.slice(0, 8)}`;
const sessionCookie = (eventId: string) => `vx_bs_${eventId.slice(0, 8)}`;
const secure = process.env.NODE_ENV === "production";

export type PendingVoter = { voterId: string; sentTo: string; identifier: string };

export async function setPendingVoter(eventId: string, v: PendingVoter) {
  (await cookies()).set(voterCookie(eventId), JSON.stringify(v), { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 15 * 60 });
}

export async function pendingVoter(eventId: string): Promise<PendingVoter | null> {
  const raw = (await cookies()).get(voterCookie(eventId))?.value;
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as PendingVoter;
    return /^[0-9a-f-]{36}$/.test(v.voterId) ? v : null;
  } catch {
    return null;
  }
}

export async function setBallotSession(eventId: string, token: string) {
  const jar = await cookies();
  jar.delete(voterCookie(eventId));
  jar.set(sessionCookie(eventId), token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 30 * 60 });
}

export async function ballotToken(eventId: string): Promise<string | null> {
  return (await cookies()).get(sessionCookie(eventId))?.value ?? null;
}

export async function endBallotSession(eventId: string) {
  (await cookies()).delete(sessionCookie(eventId));
}

/** The voter's first name while their ballot session is valid, else null. */
export async function ballotGreeting(eventId: string): Promise<string | null> {
  const t = await ballotToken(eventId);
  const db = adminClient();
  if (!t || !db) return null;
  const { data } = await db.rpc("ballot_session", { p_event: eventId, p_token_hash: keyedHash(t, "ballot") });
  return (data as string | null) ?? null;
}

export type ElectionResult = { positionId: string; rows: { contestantId: string; votes: number }[]; skipped: number; ballots: number };

export async function getElectionResults(eventId: string): Promise<Map<string, ElectionResult>> {
  const supabase = await createClient();
  const out = new Map<string, ElectionResult>();
  if (!supabase) return out;
  const { data } = await supabase.rpc("election_results", { p_event: eventId });
  for (const r of (data as { category_id: string; contestant_id: string; votes: number; skipped: number; ballots: number }[] | null) ?? []) {
    const e = out.get(r.category_id) ?? { positionId: r.category_id, rows: [], skipped: Number(r.skipped), ballots: Number(r.ballots) };
    e.rows.push({ contestantId: r.contestant_id, votes: Number(r.votes) });
    out.set(r.category_id, e);
  }
  for (const e of out.values()) e.rows.sort((a, b) => b.votes - a.votes);
  return out;
}

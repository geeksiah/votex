import "server-only";
import { dialString } from "./ussd";
import { ussdBaseCode } from "./ussd-server";
import { redirect } from "next/navigation";
import { storageUrl } from "@/lib/event-metadata";
import { supabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

// O17b · Contestant page data. Read through contestant_portal(), which checks the signed-in email against
// the contact the organiser added and applies the event's portal settings.

export type PortalCategory = { id: string; name: string; votes: number | null; today: number | null; rank: number | null; of: number };
export type Portal = {
  id: string;
  name: string;
  code: string;
  subtitle: string | null;
  photoUrl: string | null;
  event: { id: string; name: string; slug: string; type: string; status: string; accent: string | null; logoUrl: string | null; opensAt: string | null; closesAt: string | null; ussd: boolean; ussdDial: string | null };
  shareCards: boolean;
  categories: PortalCategory[];
};

export async function requireContestant(next: string) {
  const supabase = await createClient();
  if (!supabase) redirect("/me/sign-in");
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect(`/me/sign-in?next=${encodeURIComponent(next)}`);
  return { supabase, email: typeof claims.email === "string" ? claims.email : "" };
}

async function ussdDialFor(supabase: Awaited<ReturnType<typeof requireContestant>>["supabase"], eventId: string, show: boolean): Promise<string | null> {
  if (!show) return null;
  const { data } = await supabase.from("events").select("ussd_code").eq("id", eventId).maybeSingle<{ ussd_code: string | null }>();
  return data?.ussd_code ? dialString(await ussdBaseCode(), data.ussd_code) : null;
}

export async function getPortal(contestantId: string): Promise<Portal | null> {
  if (!/^[0-9a-f-]{36}$/i.test(contestantId)) return null;
  const { supabase } = await requireContestant(`/me/${contestantId}`);
  const { data, error } = await supabase.rpc("contestant_portal", { p_contestant: contestantId });
  if (error || !data) return null;
  const p = data as {
    id: string;
    name: string;
    code: string;
    subtitle: string | null;
    photo_path: string | null;
    event: { id: string; name: string; slug: string; type: string; status: string; accent: string | null; logo_path: string | null; opens_at: string | null; closes_at: string | null; ussd: boolean };
    share_cards: boolean;
    categories: PortalCategory[];
  };
  const env = supabaseEnv();
  const img = (bucket: string, path: string | null) => (path && env ? storageUrl(bucket, path, env.url) : null);
  return {
    id: p.id,
    name: p.name,
    code: p.code,
    subtitle: p.subtitle,
    photoUrl: img("contestant-photos", p.photo_path),
    event: {
      id: p.event.id,
      name: p.event.name,
      slug: p.event.slug,
      type: p.event.type,
      status: p.event.status,
      accent: p.event.accent,
      logoUrl: img("event-logos", p.event.logo_path),
      opensAt: p.event.opens_at,
      closesAt: p.event.closes_at,
      ussd: p.event.ussd,
      ussdDial: await ussdDialFor(supabase, p.event.id, p.event.ussd),
    },
    shareCards: p.share_cards,
    categories: p.categories.map((c) => ({ id: c.id, name: c.name, votes: c.votes, today: c.today, rank: c.rank, of: Number(c.of) })),
  };
}

export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");

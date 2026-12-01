import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/shell";
import { requireOrganiser, roleLabel, type MemberRole } from "@/lib/organiser";
import { dateOnly } from "@/lib/when";
import { TeamView, type TeamInvite, type TeamMember } from "./team-view";

export const metadata: Metadata = { title: "Team" };
export const dynamic = "force-dynamic";

/** "today", "yesterday", "2 days ago", then the date. */
function invitedAgo(iso: string, now: number): string {
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "Invited today";
  if (days === 1) return "Invited yesterday";
  if (days < 30) return `Invited ${days} days ago`;
  return `Invited ${dateOnly(iso)}`;
}

export default async function TeamPage() {
  const { supabase, user, role, organiser } = await requireOrganiser("/team");
  const [{ data: people }, { data: pending }] = await Promise.all([
    supabase.rpc("team_members", { p_tenant: organiser.id }),
    supabase
      .from("tenant_invites")
      .select("id, email, role, created_at")
      .eq("tenant_id", organiser.id)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false }),
  ]);

  const now = Date.now();
  const members: TeamMember[] = ((people ?? []) as { user_id: string; email: string; role: MemberRole; joined_at: string }[]).map((m) => ({
    userId: m.user_id,
    email: m.email,
    role: m.role,
    joined: `Joined ${dateOnly(m.joined_at)}`,
  }));
  const invites: TeamInvite[] = (pending ?? []).map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role as MemberRole,
    invited: invitedAgo(i.created_at, now),
  }));
  const signInUrl = `${(process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "")}/sign-in`;

  return (
    <DashboardShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} active="team">
      <TeamView tenantId={organiser.id} me={{ id: user.id, role }} members={members} invites={invites} signInUrl={signInUrl} />
    </DashboardShell>
  );
}

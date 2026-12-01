import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/shell";
import { requireOrganiser, roleLabel } from "@/lib/organiser";
import { VerifyForm } from "./verify-form";

export const metadata: Metadata = { title: "Verify your organisation" };
export const dynamic = "force-dynamic";

// Organiser side of P3: the owner sends the business name, the owner's ID and an optional certificate.
export default async function VerifyPage() {
  const { supabase, user, role, organiser } = await requireOrganiser("/settings/verify");
  if (role !== "owner") redirect("/settings");
  const { data: t } = await supabase.from("tenants").select("verification_status, verification_note, verification, country").eq("id", organiser.id).single();
  if (t?.verification_status === "verified" || t?.verification_status === "waiting") redirect("/settings");
  const v = (t?.verification ?? {}) as Record<string, string>;
  return (
    <DashboardShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} active="settings">
      <VerifyForm tenantId={organiser.id} country={organiser.country} note={t?.verification_note ?? null} initial={{ businessName: v.business_name ?? organiser.name, registration: v.registration_number ?? "", ownerName: v.owner_name ?? "", town: v.town ?? "", idType: v.id_type ?? (organiser.country === "NG" ? "NIN" : "Ghana Card"), idNumber: v.id_number ?? "" }} />
    </DashboardShell>
  );
}

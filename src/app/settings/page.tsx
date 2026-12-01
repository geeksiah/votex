import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/shell";
import { requireOrganiser, roleLabel } from "@/lib/organiser";
import { COUNTRIES, CURRENCIES } from "@/lib/regions";
import { SettingsView } from "./settings-view";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { supabase, user, role, organiser } = await requireOrganiser("/settings");
  const { data: t } = await supabase.from("tenants").select("payout_label, verification_status, verification_note").eq("id", organiser.id).maybeSingle();
  const country = COUNTRIES.find((c) => c.code === organiser.country)?.name ?? organiser.country;
  const currency = CURRENCIES.find((c) => c.code === organiser.currency);

  return (
    <DashboardShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} active="settings">
      <SettingsView
        organiser={organiser}
        countryName={country}
        currencyName={currency ? `${currency.code} · ${currency.name}` : organiser.currency}
        payoutLabel={t?.payout_label ?? null}
        email={user.email}
        canEdit={role === "owner" || role === "admin"}
        canPayout={role === "owner"}
        verification={{ status: t?.verification_status ?? "unverified", note: t?.verification_note ?? null }}
      />
    </DashboardShell>
  );
}

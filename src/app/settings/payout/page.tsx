import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/shell";
import { requireOrganiser, roleLabel } from "@/lib/organiser";
import { safeNext } from "@/app/sign-in/auth-helpers";
import { listBanks, paystackKey, paystackTestMode, type Bank } from "@/lib/paystack";
import { PayoutForm } from "./payout-form";

// O1 · Payout account. Paystack makes a subaccount for the organiser; every vote payment is split at
// checkout, so the organiser's share goes straight to them (master plan §5). Owners only.
export const metadata: Metadata = { title: "Payout account" };
export const dynamic = "force-dynamic";

export default async function PayoutPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const { supabase, user, role, organiser } = await requireOrganiser("/settings/payout");
  const { data: t } = await supabase.from("tenants").select("payout_label").eq("id", organiser.id).maybeSingle();
  let banks: Bank[] = [];
  let unavailable = !paystackKey();
  if (!unavailable) {
    try {
      banks = await listBanks(organiser.currency);
    } catch {
      unavailable = true;
    }
  }
  const safe = safeNext(next);
  const back = safe === "/" ? "/settings" : safe;
  return (
    <DashboardShell organisation={organiser.name} person={{ email: user.email, role: roleLabel[role] }} active="settings">
      <PayoutForm
        organisation={organiser.name}
        current={t?.payout_label ?? null}
        canEdit={role === "owner"}
        banks={banks}
        unavailable={unavailable}
        testMode={paystackTestMode()}
        back={back}
      />
    </DashboardShell>
  );
}

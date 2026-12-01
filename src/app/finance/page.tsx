import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/shell";
import { requireOrganiser, roleLabel } from "@/lib/organiser";
import { FinanceView, type FinanceData } from "./finance-view";

// O15 · Finance. Owners, admins and finance see money; viewers and judge coordinators do not
// (same people who can read payments in the database).
export const metadata: Metadata = { title: "Finance" };
export const dynamic = "force-dynamic";

type SummaryRow = {
  currency: string;
  payments: number | string;
  votes: number | string;
  revenue_minor: number | string;
  votex_fee_minor: number | string;
  paystack_fee_minor: number | string;
  paid_to_you_minor: number | string;
};
type EventRow = SummaryRow & { event_id: string; name: string; status: FinanceData["events"][number]["status"] };

export default async function FinancePage() {
  const { supabase, user, role, organiser } = await requireOrganiser("/finance");
  const canSee = role === "owner" || role === "admin" || role === "finance";
  const shell = { organisation: organiser.name, person: { email: user.email, role: roleLabel[role] } };

  if (!canSee) {
    return (
      <DashboardShell {...shell} active="finance">
        <FinanceView data={null} />
      </DashboardShell>
    );
  }

  const [{ data: tenant }, { data: summary }, { data: events }] = await Promise.all([
    supabase.from("tenants").select("payout_label").eq("id", organiser.id).maybeSingle(),
    supabase.rpc("tenant_finance_summary", { p_tenant: organiser.id }),
    supabase.rpc("tenant_event_revenue", { p_tenant: organiser.id }),
  ]);

  const n = (v: number | string | null | undefined) => Number(v ?? 0);
  const data: FinanceData = {
    payoutLabel: (tenant?.payout_label as string | null) ?? null,
    canChangePayout: role === "owner",
    totals: ((summary as SummaryRow[] | null) ?? []).map((s) => ({
      currency: s.currency,
      payments: n(s.payments),
      votes: n(s.votes),
      revenueMinor: n(s.revenue_minor),
      votexFeeMinor: n(s.votex_fee_minor),
      paystackFeeMinor: n(s.paystack_fee_minor),
      paidToYouMinor: n(s.paid_to_you_minor),
    })),
    events: ((events as EventRow[] | null) ?? []).map((e) => ({
      id: e.event_id,
      name: e.name,
      status: e.status,
      currency: e.currency,
      payments: n(e.payments),
      votes: n(e.votes),
      revenueMinor: n(e.revenue_minor),
      feesMinor: n(e.votex_fee_minor) + n(e.paystack_fee_minor),
      paidToYouMinor: n(e.paid_to_you_minor),
    })),
  };

  return (
    <DashboardShell {...shell} active="finance">
      <FinanceView data={data} />
    </DashboardShell>
  );
}

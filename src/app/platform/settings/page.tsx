import type { Metadata } from "next";
import { PlatformShell } from "@/components/platform/platform-shell";
import { requireStaff } from "@/lib/platform";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Platform settings" };
export const dynamic = "force-dynamic";

// P4 · Platform settings: default Votex fee, verification rule, safety limits, SMS and USSD defaults.
export default async function PlatformSettingsPage() {
  const { db, staff } = await requireStaff("settings");
  const { data } = await db.rpc("platform_settings_get");
  const s = (data ?? {}) as { fee_basis_points: number; require_verification: boolean; large_refund_minor: number; sms_bulk_limit: number; ussd_base: string; settlement_wait_hours: number };
  return (
    <PlatformShell staff={staff} active="settings">
      <SettingsForm initial={s} />
    </PlatformShell>
  );
}

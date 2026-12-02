"use server";

import { revalidatePath } from "next/cache";
import { EXAMPLE_FEE_BASIS_POINTS } from "@/lib/event-setup";
import { requireOrganiser } from "@/lib/organiser";
import { createSubaccount, listBanks, PaystackError } from "@/lib/paystack";
import { adminClient } from "@/lib/supabase/admin";

// Owner only. Paystack checks the account and returns the name on it; we keep only the subaccount code
// and a short label ("MTN MoMo ••• 318"). The full number never touches our database.
export async function savePayoutAccount(input: { bankCode: string; accountNumber: string }): Promise<{ error?: string; label?: string; accountName?: string | null }> {
  const { user, role, organiser } = await requireOrganiser("/settings/payout");
  if (role !== "owner") return { error: "Only owners can change the payout account" };
  const number = input.accountNumber.replace(/\D/g, "");
  if (number.length < 9 || number.length > 20) return { error: "Enter the full account or phone number" };

  let bankName: string;
  let mobile: boolean;
  try {
    const bank = (await listBanks(organiser.currency)).find((b) => b.code === input.bankCode);
    if (!bank) return { error: "Choose where to get paid" };
    bankName = bank.name;
    mobile = bank.type === "mobile_money";
  } catch (e) {
    return { error: e instanceof PaystackError ? `Paystack: ${e.message}` : "Could not reach Paystack. Try again." };
  }

  const db = adminClient();
  // The payout account is saved with the server key; without it nothing can be stored.
  if (!db) return { error: "The server is missing SUPABASE_SERVICE_ROLE_KEY. Add it in Vercel and redeploy." };
  try {
    const sub = await createSubaccount({
      businessName: organiser.name,
      bankCode: input.bankCode,
      accountNumber: number,
      percentageCharge: EXAMPLE_FEE_BASIS_POINTS / 100,
      email: user.email || undefined,
    });
    const short = mobile ? bankName.replace(/mobile money/i, "MoMo").replace(/\s+/g, " ").trim() : bankName;
    const label = `${short} ••• ${number.slice(-3)}`;
    const { data: before } = await db.from("tenants").select("payout_label").eq("id", organiser.id).single();
    const { error } = await db.from("tenants").update({ payout_subaccount: sub.subaccount_code, payout_label: label }).eq("id", organiser.id);
    if (error) return { error: "Not saved. Try again." };
    await db.from("audit_log").insert({
      tenant_id: organiser.id,
      actor_id: user.id,
      action: before?.payout_label ? "payout.changed" : "payout.added",
      target_type: "tenant",
      target_id: organiser.id,
      data: { from: before?.payout_label ?? null, to: label },
    });
    revalidatePath("/", "layout");
    return { label, accountName: sub.account_name };
  } catch (e) {
    if (e instanceof PaystackError) return { error: /account/i.test(e.message) ? "Check the number. Paystack could not find this account." : e.message };
    return { error: "Not saved. Try again." };
  }
}

"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Toggle } from "@/app/events/wizard/wizard-fields";
import { PageHeadClient } from "@/components/platform/page-head";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { savePlatformSettings } from "../actions";

type S = { fee_basis_points: number; require_verification: boolean; large_refund_minor: number; sms_bulk_limit: number; ussd_base: string; settlement_wait_hours: number };

export function SettingsForm({ initial }: { initial: S }) {
  const router = useRouter();
  const [fee, setFee] = useState(String(initial.fee_basis_points / 100));
  const [verify, setVerify] = useState(initial.require_verification);
  const refund = String(initial.large_refund_minor / 100);
  const [bulk, setBulk] = useState(String(initial.sms_bulk_limit));
  const [ussd, setUssd] = useState(initial.ussd_base);
  const wait = String(initial.settlement_wait_hours);
  const [ask, setAsk] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const changes: Partial<S> = {};
  const feeBps = Math.round(Number(fee.replace(",", ".")) * 100);
  if (feeBps !== initial.fee_basis_points) changes.fee_basis_points = feeBps;
  if (verify !== initial.require_verification) changes.require_verification = verify;
  const refundMinor = Math.round(Number(refund.replace(/[^\d.]/g, "")) * 100);
  if (refundMinor !== initial.large_refund_minor) changes.large_refund_minor = refundMinor;
  if (Number(bulk) !== initial.sms_bulk_limit) changes.sms_bulk_limit = Number(bulk);
  if (ussd.trim() !== initial.ussd_base) changes.ussd_base = ussd.trim();
  if (Number(wait) !== initial.settlement_wait_hours) changes.settlement_wait_hours = Number(wait);
  const dirty = Object.keys(changes).length > 0;

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-16 md:gap-6 md:px-10 md:pt-10">
      <PageHeadClient
        title="Platform settings"
        line="Changes apply to new payments and new events. Every change is logged."
        action={
          <Button size="md" disabled={!dirty} onClick={() => setAsk(true)}>
            Save changes
          </Button>
        }
      />
      {msg ? <Toast type={msg.type} message={msg.text} /> : null}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-5 md:p-6">
          <h2 className="vx-body-lg-strong text-fg">Votex fee</h2>
          <TextField label="Fee per payment (default, %)" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.,]/g, ""))} inputMode="decimal" valueSize="md" />
          <p className="vx-caption text-muted">Split at checkout on every Paystack payment. Clients with an agreed rate keep theirs. The Paystack fee is paid from the client&apos;s share.</p>
        </section>
        <section className="flex flex-col rounded-lg border border-border bg-bg px-5 pt-5 pb-2 md:px-6">
          <h2 className="pb-2 vx-body-lg-strong text-fg">Safety</h2>
          <Toggle label="Verify clients before paid events" note={verify ? "Paid events publish only after Votex checks the organiser" : "Off: clients publish once they add a payout account"} checked={verify} onChange={setVerify} />
          <Toggle label="Email code for every staff sign-in" note="Staff never use passwords. Cannot be turned off." checked fixed />
          <Toggle label="Fraud flags on every event" note="On for new events. A client can turn them off for one event in its settings." checked fixed />
        </section>
        <section className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-5 md:p-6">
          <h2 className="vx-body-lg-strong text-fg">SMS add-on</h2>
          <TextField label="Bulk limit (email only above this)" value={bulk} onChange={(e) => setBulk(e.target.value.replace(/\D/g, ""))} inputMode="numeric" valueSize="md" />
          <p className="vx-caption text-muted">Sends to more people than this go by email only. Voter payment receipts never go by SMS. SMS needs a provider; none is connected yet.</p>
        </section>
        <section className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-5 md:p-6">
          <h2 className="vx-body-lg-strong text-fg">USSD codes</h2>
          <TextField label="Base code" value={ussd} onChange={(e) => setUssd(e.target.value.replace(/[^\d*#]/g, "").slice(0, 12))} valueSize="md" />
          <p className="vx-caption text-muted">
            Event number 4 becomes {ussd.replace(/#$/, "")}*4#. USSD needs a shortcode from a provider; none is connected yet.
          </p>
        </section>
      </div>
      {ask ? (
        <Modal
          title="Save platform settings?"
          description="These apply to every client from now on. The change is logged."
          onClose={() => setAsk(false)}
          actions={
            <Button
              data-primary
              block
              busy={pending}
              disabled={reason.trim().length < 3}
              onClick={() =>
                start(async () => {
                  const r = await savePlatformSettings(changes, reason);
                  if (r.error) setMsg({ type: "error", text: r.error });
                  else {
                    setMsg({ type: "success", text: "Settings saved" });
                    setAsk(false);
                    setReason("");
                    router.refresh();
                  }
                })
              }
            >
              Save
            </Button>
          }
        >
          <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} valueSize="md" autoFocus placeholder="New pricing from January" />
        </Modal>
      ) : null}
    </div>
  );
}

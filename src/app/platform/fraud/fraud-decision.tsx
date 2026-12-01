"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { markFlagFine, setSuspended } from "../actions";

export function FraudDecision({ flagId, tenantId, clientName, suspended }: { flagId: string; tenantId: string; clientName: string; suspended: boolean }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      {error ? <Toast type="error" message={error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/platform/clients/${tenantId}`} className={buttonClass({ variant: "secondary", size: "md" })}>
          Open client
        </Link>
        {!suspended ? (
          <button type="button" onClick={() => setAsk(true)} className="vx-press rounded-sm px-2 py-2 vx-body-md-strong text-danger-fg">
            Pause client payments
          </button>
        ) : (
          <span className="vx-body-md text-muted">Client payments are on hold</span>
        )}
        <span className="flex-1" />
        <Button
          size="md"
          busy={pending}
          onClick={() =>
            start(async () => {
              const r = await markFlagFine(flagId);
              if (r.error) setError(r.error);
              else router.refresh();
            })
          }
        >
          Mark as fine
        </Button>
      </div>
      <p className="vx-caption text-muted">Pausing payments stops new payments for every event of {clientName} and is logged. Votes already paid still count.</p>
      {ask ? (
        <Modal
          role="alertdialog"
          title={`Pause payments for ${clientName}?`}
          onClose={() => setAsk(false)}
          actions={
            <Button
              data-primary
              block
              busy={pending}
              disabled={reason.trim().length < 3}
              className="bg-danger-fg! text-white!"
              onClick={() =>
                start(async () => {
                  const r = await setSuspended(tenantId, true, reason);
                  if (r.error) setError(r.error);
                  else {
                    setAsk(false);
                    router.refresh();
                  }
                })
              }
            >
              Pause payments
            </Button>
          }
        >
          <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} valueSize="md" autoFocus placeholder="412 votes in 3 minutes from 2 phones, checking with Paystack" />
        </Modal>
      ) : null}
    </>
  );
}

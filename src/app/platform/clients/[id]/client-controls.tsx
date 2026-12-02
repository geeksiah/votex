"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceCard, Modal } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { Toggle } from "@/app/events/wizard/wizard-fields";
import { setClientFee, setClientSms, setClientUssd, setSuspended } from "../../actions";

// P2 · Votex fee (platform fee or an agreed rate) and Suspend / Resume. Each change asks for a reason.
export function ClientControls({ tenantId, fee, platformFee, suspended, canFee, canSuspend }: { tenantId: string; fee: number | null; platformFee: number; suspended: boolean; canFee: boolean; canSuspend: boolean }) {
  const router = useRouter();
  const [own, setOwn] = useState(fee !== null);
  const [pct, setPct] = useState(fee !== null ? String(fee / 100) : String(platformFee / 100));
  const [ask, setAsk] = useState<null | "fee" | "suspend">(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const bps = Math.round(Number(pct.replace(",", ".")) * 100);
  const dirty = own !== (fee !== null) || (own && bps !== fee);

  const confirm = () =>
    start(async () => {
      const r = ask === "fee" ? await setClientFee(tenantId, own ? bps : null, reason) : await setSuspended(tenantId, !suspended, reason);
      if (r.error) setMsg({ type: "error", text: r.error });
      else {
        setMsg({ type: "success", text: ask === "fee" ? "Fee saved. It applies to new payments." : suspended ? "Client resumed." : "Client suspended. Their payments are on hold." });
        setAsk(null);
        setReason("");
        router.refresh();
      }
    });

  return (
    <>
      {msg ? <Toast type={msg.type} message={msg.text} /> : null}
      <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5 md:p-6">
        <h2 className="vx-body-lg-strong text-fg">Votex fee</h2>
        <div role="radiogroup" aria-label="Votex fee" className="flex flex-col gap-3 md:flex-row">
          <ChoiceCard name="fee" value="platform" checked={!own} onChange={() => canFee && setOwn(false)} label="Use the platform fee" detail={`${platformFee / 100}% per payment`} />
          <ChoiceCard name="fee" value="own" checked={own} onChange={() => canFee && setOwn(true)} label="Set a fee for this client" detail="Agreed rate" />
        </div>
        {own ? (
          <TextField label="Votex fee per payment (%)" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d.,]/g, ""))} inputMode="decimal" valueSize="md" disabled={!canFee} className="md:max-w-[240px]" />
        ) : null}
        <p className="vx-caption text-muted">Applies to new payments only. The Paystack fee is paid from the client&apos;s share.</p>
        {canFee ? (
          <div className="flex items-center gap-3">
            <span className="flex-1" />
            <Button size="md" disabled={!dirty || (own && (!Number.isFinite(bps) || bps < 0 || bps > 5000))} onClick={() => setAsk("fee")}>
              Save fee
            </Button>
          </div>
        ) : null}
      </section>
      {canSuspend ? (
        <div className="flex">
          <button type="button" onClick={() => setAsk("suspend")} className={suspended ? "vx-press rounded-sm px-1 py-2 vx-body-md-strong text-fg underline" : "vx-press rounded-sm px-1 py-2 vx-body-md-strong text-danger-fg"}>
            {suspended ? "Resume client" : "Suspend client"}
          </button>
        </div>
      ) : null}
      {ask ? (
        <Modal
          role="alertdialog"
          title={ask === "fee" ? "Change this client's fee?" : suspended ? "Resume this client?" : "Suspend this client?"}
          description={ask === "fee" ? "New payments use the new fee. The change is logged." : suspended ? "Their events take payments again." : "Their events stop taking payments until you resume them. Votes already paid still count."}
          onClose={() => setAsk(null)}
          actions={
            <Button data-primary block busy={pending} disabled={reason.trim().length < 3} className={ask === "suspend" && !suspended ? "bg-danger-fg! text-white!" : undefined} onClick={confirm}>
              {ask === "fee" ? "Save fee" : suspended ? "Resume" : "Suspend"}
            </Button>
          }
        >
          <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} valueSize="md" autoFocus placeholder={ask === "fee" ? "Agreed rate for 2027" : "Chargebacks under review"} />
        </Modal>
      ) : null}
    </>
  );
}

/** SMS add-on for one client: voter codes and ticket links by text. Usage this month beside it. */
export function ClientSms({ tenantId, on, ussd, sent, failed, ready, ussdReady, canChange }: { tenantId: string; on: boolean; ussd: boolean; sent: number; failed: number; ready: boolean; ussdReady: boolean; canChange: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(on);
  const [ussdOn, setUssdOn] = useState(ussd);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  return (
    <section className="flex flex-col rounded-lg border border-border bg-bg px-5 pt-5 pb-2 md:px-6">
      <h2 className="vx-body-lg-strong text-fg">USSD and SMS</h2>
      <Toggle
        label="USSD voting"
        note={`Lets this client turn on USSD for their paid events.${ussdReady ? "" : " No USSD gateway is connected yet."}`}
        checked={ussdOn}
        fixed={!canChange}
        onChange={(v) => {
          setUssdOn(v);
          setError(null);
          start(async () => {
            const r = await setClientUssd(tenantId, v);
            if (r.error) {
              setUssdOn(!v);
              setError(r.error);
            } else router.refresh();
          });
        }}
      />
      <p className="pt-3 vx-caption text-muted">
        SMS: {sent.toLocaleString("en-GB")} sent this month{failed ? ` · ${failed.toLocaleString("en-GB")} failed` : ""}
        {ready ? "" : " · No SMS provider set up yet, so nothing is sent"}
      </p>
      <Toggle
        label="Send texts for this client"
        note="Election codes for voters with no email, and ticket links. Bulk messages stay on email."
        checked={value}
        fixed={!canChange}
        onChange={(v) => {
          setValue(v);
          setError(null);
          start(async () => {
            const r = await setClientSms(tenantId, v);
            if (r.error) {
              setValue(!v);
              setError(r.error);
            } else router.refresh();
          });
        }}
      />
      {error ? <p className="pb-2 vx-caption text-danger-fg">{error}</p> : null}
    </section>
  );
}

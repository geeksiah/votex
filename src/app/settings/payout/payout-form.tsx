"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceCard, Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import type { Bank } from "@/lib/paystack";
import { savePayoutAccount } from "./actions";

export function PayoutForm({
  organisation,
  current,
  canEdit,
  banks,
  unavailable,
  testMode,
  back,
}: {
  organisation: string;
  current: string | null;
  canEdit: boolean;
  banks: Bank[];
  unavailable: boolean;
  testMode: boolean;
  back: string;
}) {
  const router = useRouter();
  const momo = useMemo(() => banks.filter((b) => b.type === "mobile_money"), [banks]);
  const others = useMemo(() => banks.filter((b) => b.type !== "mobile_money"), [banks]);
  const [kind, setKind] = useState<"momo" | "bank">(momo.length ? "momo" : "bank");
  const list = kind === "momo" ? momo : others;
  const [bank, setBank] = useState("");
  const [number, setNumber] = useState("");
  const [editing, setEditing] = useState(!current);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ label: string; name: string | null } | null>(null);

  const ready = !!bank && number.replace(/\D/g, "").length >= 9;

  async function save() {
    setBusy(true);
    setError(null);
    const r = await savePayoutAccount({ bankCode: bank, accountNumber: number });
    setBusy(false);
    setConfirm(false);
    if (r.error) return setError(r.error);
    setSaved({ label: r.label!, name: r.accountName ?? null });
    setEditing(false);
    router.refresh();
  }

  return (
    <div className="vx-anim-rise mx-auto flex w-full max-w-[560px] flex-col px-5 pt-6 pb-16 md:pt-10">
      <Link href={back} className="vx-press -ml-1 mb-4 flex w-fit items-center gap-1 rounded-sm py-1 vx-body-md-medium text-muted hover:text-fg">
        <Icon name="chevron-left" size={18} />
        Back
      </Link>
      <h1 className="vx-heading-xl text-fg">Payout account</h1>
      <p className="mt-2 vx-body-lg text-muted">Where Paystack sends your share of every vote. It arrives the next working day.</p>

      {testMode ? (
        <p className="mt-5 rounded-md bg-info-bg px-4 py-3 vx-body-md text-info-fg">Test mode: no real money moves. Use a Paystack test account number.</p>
      ) : null}

      {(current || saved) && !editing ? (
        <div className="mt-8 flex flex-col gap-4 rounded-md border border-border p-5">
          <div className="flex items-center gap-3">
            <span aria-hidden className={saved ? "vx-anim-pop grid size-10 place-items-center rounded-full bg-success-bg text-success-fg" : "grid size-10 place-items-center rounded-full bg-success-bg text-success-fg"}>
              <Icon name="check" size={20} />
            </span>
            <div className="flex flex-col">
              <span className="vx-body-lg-strong text-fg">{saved?.label ?? current}</span>
              <span className="vx-caption text-muted">{saved?.name ? `Name on the account: ${saved.name}` : `Paid to ${organisation}`}</span>
            </div>
          </div>
          {canEdit ? (
            <Button variant="secondary" size="md" className="self-start" onClick={() => setEditing(true)}>
              Change account
            </Button>
          ) : null}
          {saved ? (
            <Link href={back} className="vx-body-md-strong text-fg underline-offset-4 hover:underline">
              Continue
            </Link>
          ) : null}
        </div>
      ) : unavailable ? (
        <div className="mt-8 flex items-start gap-3 rounded-md bg-subtle p-4">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-muted" />
          <div className="flex flex-col gap-0.5">
            <p className="vx-body-md-strong text-fg">Payments are not set up yet</p>
            <p className="vx-caption text-muted">Votex is connecting to Paystack. Come back soon to add your account.</p>
          </div>
        </div>
      ) : !canEdit ? (
        <p className="mt-8 rounded-md bg-subtle p-4 vx-body-md text-muted">Only the owner can add the payout account.</p>
      ) : (
        <form
          className="mt-8 flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            if (current) setConfirm(true);
            else void save();
          }}
        >
          <div role="radiogroup" aria-label="How to get paid" className="flex flex-col gap-3">
            {momo.length ? (
              <ChoiceCard name="kind" value="momo" checked={kind === "momo"} onChange={() => { setKind("momo"); setBank(""); }} label="Mobile money" detail="MTN MoMo, Telecel Cash, AT Money" />
            ) : null}
            <ChoiceCard name="kind" value="bank" checked={kind === "bank"} onChange={() => { setKind("bank"); setBank(""); }} label="Bank account" detail="Any bank in Ghana" />
          </div>
          <label className="flex flex-col gap-2">
            <span className="vx-body-md-medium text-fg">{kind === "momo" ? "Network" : "Bank"}</span>
            <span className="relative">
              <select
                value={bank}
                onChange={(e) => setBank(e.target.value)}
                className="h-14 w-full appearance-none rounded-md border border-border-strong bg-bg px-4 pr-12 vx-body-lg text-fg outline-none focus:border-2 focus:border-focus"
              >
                <option value="">{kind === "momo" ? "Choose a network" : "Choose a bank"}</option>
                {list.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </select>
              <Icon name="chevron-right" size={20} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 rotate-90 text-muted" />
            </span>
          </label>
          <TextField
            label={kind === "momo" ? "Mobile money number" : "Account number"}
            inputMode="numeric"
            autoComplete="off"
            value={number}
            onChange={(e) => setNumber(e.target.value.replace(/[^\d ]/g, "").slice(0, 24))}
            placeholder={kind === "momo" ? "024 123 4567" : "1441000123456"}
            helper="Paystack checks the number and shows the name on the account."
          />
          {error ? (
            <p role="alert" className="vx-anim-rise rounded-md bg-danger-bg px-4 py-3 vx-body-md-medium text-danger-fg">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col gap-2 md:flex-row-reverse md:justify-start md:gap-3">
            <Button type="submit" busy={busy && !confirm} disabled={!ready} className="max-md:w-full">
              {current ? "Save new account" : "Add account"}
            </Button>
            {current ? (
              <Button variant="quiet" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      )}

      {confirm ? (
        <Modal
          title="Change the payout account?"
          description="Payments from now on go to the new account. The change shows in Activity with your name."
          onClose={() => setConfirm(false)}
          actions={
            <>
              <Button size="md" className="max-lg:h-14" busy={busy} onClick={save} data-primary>
                Change account
              </Button>
              <Button size="md" variant="quiet" className="max-lg:h-12" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
            </>
          }
        />
      ) : null}
    </div>
  );
}

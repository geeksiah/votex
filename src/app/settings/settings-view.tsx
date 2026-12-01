"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { EventLogo } from "@/components/ui/badges";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import { onAccent } from "@/lib/contrast";
import { cx } from "@/lib/cx";
import type { Organiser } from "@/lib/organiser";
import { createClient } from "@/lib/supabase/client";

// Organisation settings. Sections save on their own: Organisation, Brand. Payout account opens its own page
// (owners only). Sign-in shows the email this person signs in with.
// Desktop: section title and line on the left, the card on the right. Tablet and phone: stacked.
// Owners and admins edit; everyone else reads.

const SWATCHES = ["#C2410C", "#0E7C66", "#1D4ED8", "#B4232A", "#7C5A10", "#18181B"];
const HEX = /^#[0-9a-fA-F]{6}$/;
const TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 2 * 1024 * 1024;

type Props = {
  organiser: Organiser;
  countryName: string;
  currencyName: string;
  payoutLabel: string | null;
  email: string;
  canEdit: boolean;
  canPayout: boolean;
  verification?: { status: string; note: string | null };
};

export function SettingsView({ organiser, countryName, currencyName, payoutLabel, email, canEdit, canPayout, verification }: Props) {
  return (
    <div className="vx-anim-rise flex flex-1 flex-col gap-6 px-5 pt-5 pb-16 md:gap-8 md:px-6 md:pt-7 lg:px-7 lg:pt-8 xl:px-10">
      <div className="flex flex-col gap-1">
        <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.015em] text-fg md:vx-heading-xl">Settings</h1>
        <p className="vx-body-md text-muted">{canEdit ? "Your organisation, brand and payouts." : "Only owners and admins can change these."}</p>
      </div>

      <OrganisationSection organiser={organiser} countryName={countryName} currencyName={currencyName} canEdit={canEdit} />
      <BrandSection organiser={organiser} canEdit={canEdit} />

      <Section title="Payout account" line="Where your share of every vote goes.">
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span
              aria-hidden
              className={cx("grid size-10 shrink-0 place-items-center rounded-full", payoutLabel ? "bg-success-bg text-success-fg" : "bg-subtle text-muted")}
            >
              <Icon name={payoutLabel ? "check" : "wallet"} size={20} />
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate vx-body-lg-strong text-fg">{payoutLabel ?? "Not added"}</span>
              <span className="vx-caption text-muted">
                {payoutLabel ? `Paid to ${organiser.name}` : "Add one before you publish a paid event."}
              </span>
            </div>
          </div>
          {canPayout ? (
            <ButtonLink href="/settings/payout" size="md" variant={payoutLabel ? "secondary" : "primary"} className="max-md:h-12 max-md:w-full">
              {payoutLabel ? "Change account" : "Add account"}
            </ButtonLink>
          ) : (
            <p className="vx-caption text-muted md:max-w-[200px] md:text-right">Only owners can change this.</p>
          )}
        </div>
      </Section>

      <Section title="Verification" line="Votex checks who runs each organiser before money moves.">
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="vx-body-lg-strong text-fg">
              {{ verified: "Verified", waiting: "Waiting for Votex to check", more_needed: "Votex needs a little more", rejected: "Not verified" }[verification?.status ?? ""] ?? "Not sent yet"}
            </span>
            <span className="vx-caption text-muted">{verification?.note ?? (verification?.status === "verified" ? "You can publish paid events and receive payouts." : "Your business name, the owner's ID and, if you have one, your business registration.")}</span>
          </div>
          {canPayout && verification?.status !== "verified" && verification?.status !== "waiting" ? (
            <ButtonLink href="/settings/verify" size="md" className="max-md:h-12 max-md:w-full">
              {verification?.status === "more_needed" || verification?.status === "rejected" ? "Update details" : "Verify now"}
            </ButtonLink>
          ) : null}
        </div>
      </Section>

      <Section title="Sign-in" line="How you get into Votex.">
        <ReadOnly label="Email" value={email} />
        <p className="vx-caption text-muted">We send a code to this email each time you sign in.</p>
      </Section>
    </div>
  );
}

function Section({ title, line, children }: { title: string; line: string; children: ReactNode }) {
  const id = title.toLowerCase().replace(/[^a-z]+/g, "-");
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 lg:flex-row lg:gap-10">
      <div className="flex flex-col gap-1 lg:w-[260px] lg:shrink-0 lg:pt-6">
        <h2 id={id} className="vx-heading-md text-fg">
          {title}
        </h2>
        <p className="vx-body-md text-muted">{line}</p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-5 rounded-md border border-border bg-bg p-5 md:p-6 lg:max-w-[640px]">{children}</div>
    </section>
  );
}

function ReadOnly({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="vx-caption text-muted">{label}</span>
      <span className="truncate vx-body-lg-medium text-fg">{value}</span>
      {note ? <span className="vx-caption text-muted">{note}</span> : null}
    </div>
  );
}

/** Save button with busy and a short "Saved" tick afterwards. */
function SaveRow({ busy, saved, disabled, error }: { busy: boolean; saved: boolean; disabled: boolean; error?: string }) {
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-5 md:flex-row-reverse md:items-center md:justify-start">
      <Button type="submit" size="md" busy={busy} disabled={disabled} className="max-md:h-12 max-md:w-full">
        Save
      </Button>
      <span aria-live="polite" className="flex-1 md:text-right">
        {saved ? (
          <span className="vx-anim-pop inline-flex items-center gap-1.5 vx-body-md-medium text-success-fg">
            <Icon name="check" size={18} />
            Saved
          </span>
        ) : error ? (
          <span className="inline-flex items-center gap-1.5 vx-body-md-medium text-danger-fg">
            <Icon name="alert" size={18} />
            {error}
          </span>
        ) : null}
      </span>
    </div>
  );
}

function useSaved() {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2500);
    return () => clearTimeout(t);
  }, [saved]);
  return [saved, setSaved] as const;
}

async function logChange(tenant: string, fields: string[]) {
  const supabase = createClient();
  await supabase?.rpc("log_activity", { p_tenant: tenant, p_action: "organisation.updated", p_target_type: "tenant", p_target_id: tenant, p_data: { fields } });
}

function OrganisationSection({ organiser, countryName, currencyName, canEdit }: { organiser: Organiser; countryName: string; currencyName: string; canEdit: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(organiser.name);
  const [error, setError] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useSaved();
  const changed = name.trim() !== organiser.name;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !changed) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) return setError("Enter your organisation name, like Akoma Events Ltd");
    const supabase = createClient();
    if (!supabase) return;
    setBusy(true);
    setFailed(undefined);
    const { error: e2 } = await supabase.from("tenants").update({ name: trimmed }).eq("id", organiser.id);
    setBusy(false);
    if (e2) return setFailed("Not saved. Try again.");
    await logChange(organiser.id, ["name"]);
    setSaved(true);
    router.refresh();
  }

  return (
    <Section title="Organisation" line="Shows on your events and receipts.">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {canEdit ? (
          <TextField
            label="Organisation name"
            autoComplete="organization"
            maxLength={120}
            valueSize="md"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(undefined);
            }}
            error={error}
          />
        ) : (
          <ReadOnly label="Organisation name" value={organiser.name} />
        )}
        <div className="grid gap-5 md:grid-cols-2">
          <ReadOnly label="Country" value={countryName} />
          <ReadOnly label="Main currency" value={currencyName} />
        </div>
        <p className="flex items-center gap-2 vx-caption text-muted">
          <Icon name="lock" size={16} className="shrink-0" />
          Contact support to change the country or currency.
        </p>
        {canEdit ? <SaveRow busy={busy} saved={saved} disabled={!changed} error={failed} /> : null}
      </form>
    </Section>
  );
}

function BrandSection({ organiser, canEdit }: { organiser: Organiser; canEdit: boolean }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const start = (organiser.accent ?? SWATCHES[0]!).toUpperCase();
  const [code, setCode] = useState(start);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(organiser.logoUrl);
  const [logoError, setLogoError] = useState<string>();
  const [codeError, setCodeError] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useSaved();

  const valid = HEX.test(code);
  const textOn = valid ? onAccent(code) : "#ffffff";
  const changed = !!file || code !== (organiser.accent ?? "").toUpperCase();

  useEffect(() => {
    if (!file || !preview?.startsWith("blob:")) return;
    return () => URL.revokeObjectURL(preview);
  }, [file, preview]);

  function pickFile(f: File | undefined) {
    if (!f) return;
    if (!TYPES.includes(f.type)) return setLogoError("Choose a PNG, JPG or WebP image");
    if (f.size > MAX_BYTES) return setLogoError("Choose an image under 2 MB");
    setLogoError(undefined);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !changed) return;
    if (!valid) return setCodeError("Enter a colour code like #C2410C");
    const supabase = createClient();
    if (!supabase) return;
    setBusy(true);
    setFailed(undefined);
    let logoPath = organiser.logoPath;
    if (file) {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${organiser.id}/logo-${Date.now()}.${ext}`;
      const { error: up } = await supabase.storage.from("tenant-logos").upload(path, file, { contentType: file.type });
      if (up) {
        setBusy(false);
        return setLogoError("Logo not uploaded. Try again.");
      }
      logoPath = path;
    }
    const { error: e2 } = await supabase.from("tenants").update({ accent: code.toLowerCase(), logo_path: logoPath }).eq("id", organiser.id);
    setBusy(false);
    if (e2) return setFailed("Not saved. Try again.");
    await logChange(organiser.id, file ? ["logo", "accent"] : ["accent"]);
    setFile(null);
    setSaved(true);
    router.refresh();
  }

  const chip = (
    <div
      className="flex items-center gap-3 rounded-md bg-subtle p-3"
      style={valid ? ({ "--vx-color-accent": code, "--vx-color-on-accent": textOn } as React.CSSProperties) : undefined}
    >
      <EventLogo name={organiser.name} size={40} src={preview} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate vx-body-md-strong text-fg">{organiser.name}</span>
        <span className="vx-caption text-muted">Preview</span>
      </div>
      <span aria-hidden className="inline-flex h-8 items-center rounded-sm bg-accent px-3 vx-caption-strong text-on-accent">
        {valid ? code : "—"}
      </span>
    </div>
  );

  if (!canEdit) {
    return (
      <Section title="Brand" line="Your logo and colour. Events can use their own.">
        {chip}
      </Section>
    );
  }

  return (
    <Section title="Brand" line="Your logo and colour. Events can use their own.">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {chip}
        <div className="flex flex-col gap-2">
          <span className="vx-body-md-medium text-fg">Logo</span>
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="vx-press flex h-[76px] items-center gap-3.5 rounded-md border border-border-strong bg-bg px-3.5 text-left hover:bg-subtle"
          >
            <EventLogo name={organiser.name} size={48} src={preview} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate vx-body-md-strong text-fg">{file?.name ?? (preview ? "Your logo" : "Upload a logo")}</span>
              <span className="vx-caption text-muted">Square, at least 400 × 400</span>
            </span>
            <span className="vx-body-md-medium text-fg">{preview ? "Change" : "Choose"}</span>
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={TYPES.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-label="Logo file"
            onChange={(e) => pickFile(e.target.files?.[0])}
          />
          {logoError ? <p className="vx-caption-medium text-danger-fg">{logoError}</p> : null}
        </div>

        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-2.5 vx-body-md-medium text-fg">Colour</legend>
          <div className="flex flex-wrap gap-2.5">
            {SWATCHES.map((hex) => (
              <label key={hex} className="cursor-pointer">
                <input
                  type="radio"
                  name="settings-swatch"
                  value={hex}
                  checked={code === hex}
                  onChange={() => {
                    setCode(hex);
                    setCodeError(undefined);
                  }}
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  style={{ backgroundColor: hex }}
                  className="block size-9 rounded-full peer-checked:shadow-[inset_0_0_0_3px_var(--vx-color-fg)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus"
                />
                <span className="sr-only">{hex}</span>
              </label>
            ))}
          </div>
          <TextField
            label="Or enter a colour code"
            value={code}
            maxLength={7}
            valueSize="md"
            spellCheck={false}
            autoCapitalize="characters"
            onChange={(e) => {
              const v = e.target.value.trim();
              setCode((v.startsWith("#") ? v : `#${v}`).toUpperCase());
              setCodeError(undefined);
            }}
            error={codeError}
          />
        </fieldset>
        <SaveRow busy={busy} saved={saved} disabled={!changed} error={failed} />
      </form>
    </Section>
  );
}

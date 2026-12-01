"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { OtpField } from "@/components/ui/otp-field";
import { TextField } from "@/components/ui/text-field";
import { cx } from "@/lib/cx";
import { createClient } from "@/lib/supabase/client";
import type { FormField } from "@/lib/nominations";
import type { NominateState } from "@/app/[slug]/nominate/actions";

// Figma B6 / B6b · Nominate. One form; the fields come from the organiser's form builder (per category
// when a category has its own). Photos and files upload straight to private storage.

type Props = {
  eventId: string;
  categories: { id: string; name: string }[];
  initialCategory: string | null;
  defaultFields: FormField[];
  ownFields: Record<string, FormField[]>;
  allowSelf: boolean;
  feeLabel: string | null;
  invited: boolean;
  action: (prev: NominateState, form: FormData) => Promise<NominateState>;
  card?: boolean;
};

export function NominateForm({ eventId, categories, initialCategory, defaultFields, ownFields, allowSelf, feeLabel, invited, action, card }: Props) {
  const [state, submit, pending] = useActionState(action, null);
  const [category, setCategory] = useState(initialCategory ?? (categories.length === 1 ? categories[0]!.id : ""));
  const [self, setSelf] = useState(false);
  const [uploading, setUploading] = useState(0);
  const fields = useMemo(() => (category && ownFields[category] ? ownFields[category]! : defaultFields), [category, ownFields, defaultFields]);
  const err = (label: string) => (state?.field === label ? state.error : undefined);

  return (
    <form action={submit} className={cx("flex flex-1 flex-col", card && "md:rounded-lg md:border md:border-border md:p-6")}>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="vx-body-md-medium text-fg">Category</span>
          <span className="relative flex">
            <select
              name="category"
              value={category}
              required
              onChange={(e) => setCategory(e.target.value)}
              className={cx("h-14 w-full appearance-none rounded-md border border-border-strong bg-bg pr-11 pl-4 vx-body-lg outline-none focus-visible:border-2 focus-visible:border-focus", category ? "text-fg" : "text-faint")}
            >
              <option value="" disabled>
                Choose a category
              </option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Icon name="chevron-right" size={20} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 rotate-90 text-muted" />
          </span>
        </label>
        <TextField name="nominee" label={self ? "Your name" : "Nominee name"} autoComplete="off" required maxLength={80} valueSize="md" />
        {fields.map((f) => (
          <Field key={f.id} field={f} eventId={eventId} error={err(f.label)} onUploading={(d) => setUploading((n) => n + d)} />
        ))}
        {allowSelf ? (
          <label className="flex cursor-pointer items-center gap-3">
            <input type="checkbox" name="self" checked={self} onChange={(e) => setSelf(e.target.checked)} className="size-5 accent-[var(--vx-color-primary)]" />
            <span className="vx-body-md text-fg">I am nominating myself</span>
          </label>
        ) : null}
        <TextField
          name="email"
          type="email"
          label="Your email"
          autoComplete="email"
          required
          valueSize="md"
          helper={invited ? "Use the email the organiser invited. We send a code to confirm it is you." : "We send a code to confirm it is you."}
        />
      </div>
      {state?.error && !state.field ? (
        <p role="alert" className="mt-4 rounded-md bg-danger-bg px-4 py-3 vx-body-md-medium text-danger-fg">
          {state.error}
        </p>
      ) : null}
      <div className={cx("bottom-0 mt-auto bg-bg pt-6 pb-[max(12px,env(safe-area-inset-bottom))]", card ? "md:mt-6 md:pt-0" : "sticky md:static md:mt-8")}>
        <Button type="submit" block busy={pending} disabled={uploading > 0 || !category}>
          {uploading > 0 ? "Uploading…" : feeLabel ? `Send nomination · ${feeLabel}` : "Send nomination"}
        </Button>
      </div>
    </form>
  );
}

function Field({ field: f, eventId, error, onUploading }: { field: FormField; eventId: string; error?: string; onUploading: (d: number) => void }) {
  const label = f.required ? f.label : `${f.label} (optional)`;
  const name = `f:${f.id}`;
  const common = { name, label, helper: f.help ?? undefined, required: f.required, error, valueSize: "md" as const };
  switch (f.kind) {
    case "long_text":
      return <LongText {...common} />;
    case "number":
      return <TextField {...common} inputMode="decimal" pattern="-?[0-9]+(\.[0-9]+)?" />;
    case "date":
      return <TextField {...common} type="date" />;
    case "phone":
      return <TextField {...common} type="tel" inputMode="tel" />;
    case "email":
      return <TextField {...common} type="email" />;
    case "link":
      return <TextField {...common} type="text" inputMode="url" placeholder="instagram.com/…" />;
    case "choice":
      return (
        <label className="flex flex-col gap-1.5">
          <span className="vx-body-md-medium text-fg">{label}</span>
          <span className="relative flex">
            <select name={name} required={f.required} defaultValue="" className="h-14 w-full appearance-none rounded-md border border-border-strong bg-bg pr-11 pl-4 vx-body-lg text-fg outline-none focus-visible:border-2 focus-visible:border-focus">
              <option value="">{f.required ? "Choose one" : "None"}</option>
              {f.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
            <Icon name="chevron-right" size={20} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 rotate-90 text-muted" />
          </span>
          {f.help ? <span className="vx-caption text-muted">{f.help}</span> : null}
          {error ? <span className="vx-caption-medium text-danger-fg">{error}</span> : null}
        </label>
      );
    case "photo":
    case "file":
      return <Upload field={f} name={name} label={label} eventId={eventId} error={error} onUploading={onUploading} />;
    default:
      return <TextField {...common} maxLength={300} />;
  }
}

function LongText({ name, label, helper, required, error }: { name: string; label: string; helper?: string; required: boolean; error?: string }) {
  const [n, setN] = useState(0);
  return (
    <label className="flex flex-col gap-1.5">
      <span className="vx-body-md-medium text-fg">{label}</span>
      <textarea
        name={name}
        required={required}
        maxLength={2000}
        rows={4}
        onChange={(e) => setN(e.target.value.length)}
        className={cx("rounded-md border bg-bg px-4 py-3 vx-body-lg text-fg outline-none", error ? "border-danger-fg" : "border-border-strong focus:border-2 focus:border-focus")}
      />
      <span className="flex justify-between gap-3 vx-caption text-muted">
        <span>{error ? <span className="text-danger-fg">{error}</span> : helper}</span>
        {n > 1500 ? <span>{2000 - n} left</span> : null}
      </span>
    </label>
  );
}

function Upload({ field, name, label, eventId, error, onUploading }: { field: FormField; name: string; label: string; eventId: string; error?: string; onUploading: (d: number) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState("");
  const [file, setFile] = useState<{ name: string; preview: string | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const pick = (f: File | undefined) => {
    if (!f) return;
    setProblem(null);
    start(async () => {
      onUploading(1);
      try {
        const res = await fetch("/api/nominations/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventId, fieldId: field.id, type: f.type, size: f.size }) });
        const b = (await res.json().catch(() => ({}))) as { path?: string; token?: string; error?: string };
        if (!res.ok || !b.path || !b.token) throw new Error(b.error ?? "Upload failed. Try again.");
        const sb = createClient();
        if (!sb) throw new Error("Upload failed. Try again.");
        const { error: up } = await sb.storage.from("nomination-files").uploadToSignedUrl(b.path, b.token, f, { contentType: f.type });
        if (up) throw new Error("Upload failed. Try again.");
        setPath(b.path);
        setFile({ name: f.name, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null });
      } catch (e) {
        setProblem(e instanceof Error ? e.message : "Upload failed. Try again.");
        setPath("");
        setFile(null);
      } finally {
        onUploading(-1);
      }
    });
  };

  return (
    <div className="flex flex-col gap-1.5">
      <span className="vx-body-md-medium text-fg">{label}</span>
      <input type="hidden" name={name} value={path} />
      <button type="button" onClick={() => input.current?.click()} className={cx("vx-press flex items-center gap-3 rounded-md border bg-bg p-3 text-left", error || problem ? "border-danger-fg" : "border-border-strong hover:bg-subtle")}>
        {file?.preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen photo
          <img src={file.preview} alt="" className="size-12 rounded-sm object-cover" />
        ) : (
          <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-sm bg-subtle text-fg">
            <Icon name={field.kind === "photo" ? "plus" : "download"} size={20} className={field.kind === "photo" ? undefined : "rotate-180"} />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate vx-body-md-strong text-fg">{busy ? "Uploading…" : file ? file.name : field.kind === "photo" ? "Add a photo" : "Add a file"}</span>
          <span className="vx-caption text-muted">{field.kind === "photo" ? "JPG, PNG or WebP, up to 5 MB" : "PDF, Word or a photo, up to 10 MB"}</span>
        </span>
        {file ? <span className="vx-body-md-medium text-fg">Change</span> : null}
      </button>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        accept={field.kind === "photo" ? "image/jpeg,image/png,image/webp" : "application/pdf,.doc,.docx,image/jpeg,image/png,image/webp"}
        onChange={(e) => pick(e.target.files?.[0])}
      />
      {field.help ? <span className="vx-caption text-muted">{field.help}</span> : null}
      {problem || error ? <span className="vx-caption-medium text-danger-fg">{problem ?? error}</span> : null}
    </div>
  );
}

export function ConfirmNomination({ sentTo, confirm, resend }: { sentTo: string; confirm: (code: string) => Promise<NominateState>; resend: () => Promise<NominateState> }) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<NominateState>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [sending, startSend] = useTransition();
  const go = (v: string) =>
    start(async () => {
      setNote(null);
      setState(await confirm(v));
    });
  return (
    <form
      className="vx-anim-rise flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        go(code);
      }}
    >
      <h1 className="vx-heading-xl text-fg">Enter the code</h1>
      <p className="mt-2 vx-body-lg text-muted">We sent a 6-digit code to {sentTo}.</p>
      <div className="mt-8">
        <OtpField
          label="6-digit code"
          value={code}
          autoFocus
          error={state?.error}
          onChange={(v) => {
            setCode(v);
            setState(null);
            if (v.length === 6 && !pending) go(v);
          }}
        />
        {note ? <p className="mt-3 vx-caption-medium text-success-fg">{note}</p> : null}
      </div>
      <div className="sticky bottom-0 mt-auto flex flex-col items-center gap-1 bg-bg pt-6 pb-[max(12px,env(safe-area-inset-bottom))] md:static md:mt-8">
        <Button type="submit" block busy={pending} disabled={code.length !== 6}>
          Confirm
        </Button>
        <button
          type="button"
          disabled={sending}
          onClick={() =>
            startSend(async () => {
              const r = await resend();
              setCode("");
              if (r?.error) setState(r);
              else setNote("New code sent.");
            })
          }
          className="vx-press flex h-11 items-center rounded-sm px-3 vx-body-md-strong text-fg hover:bg-subtle disabled:opacity-40"
        >
          {sending ? "Sending…" : "Send a new code"}
        </button>
      </div>
    </form>
  );
}

/** Desktop and tablet: the three steps from nomination to voting. */
export function NominationSteps({ steps }: { steps: { title: string; line: string }[] }) {
  return (
    <ol className="flex flex-col gap-5 md:max-lg:flex-row md:max-lg:gap-6">
      {steps.map((s, i) => (
        <li key={s.title} className="flex items-start gap-3">
          <span aria-hidden className={cx("grid size-7 shrink-0 place-items-center rounded-full vx-caption-strong", i === 0 ? "bg-primary text-on-primary" : "bg-subtle text-muted")}>
            {i + 1}
          </span>
          <span className="flex flex-col">
            <span className="vx-body-md-strong text-fg">{s.title}</span>
            <span className="vx-caption text-muted">{s.line}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

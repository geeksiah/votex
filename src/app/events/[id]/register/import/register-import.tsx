"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { REGISTER_EXAMPLE, REGISTER_FIELD_LABEL, checkRegister, readRegister, type RegisterField } from "@/lib/register";
import { addVoters, saveRegisterSettings } from "../actions";

// Figma O10 · "Import the voter register": step 1 choose a file, step 2 check and import.
const BATCH = 1000;
const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);

export function RegisterImport({ eventId, emailReady }: { eventId: string; emailReady: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; table: string[][]; headings: string[]; fields: RegisterField[]; hasHeader: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const back = `/events/${eventId}/register`;
  const checked = file ? checkRegister(file.table, file.fields, file.hasHeader) : null;
  const hasId = file?.fields.includes("member_id");

  const pick = async (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return setError("The file is over 20 MB. Split it and import each part.");
    if (!/\.(csv|txt)$/i.test(f.name)) return setError("Choose a CSV file. In Excel or Google Sheets: File → Download → CSV.");
    const r = readRegister(await f.text());
    if (!r.table.length) return setError("The file is empty.");
    setFile({ name: f.name, ...r });
  };

  const run = async () => {
    if (!file || !checked) return;
    setError(null);
    setProgress(0);
    // Use the file's own words on the ballot and the turnout card.
    const idCol = file.fields.indexOf("member_id");
    const groupCol = file.fields.indexOf("group");
    if (file.hasHeader) await saveRegisterSettings(eventId, { label: file.headings[idCol]?.trim() || undefined, groupLabel: groupCol >= 0 ? file.headings[groupCol]?.trim() || null : undefined });
    let added = 0;
    for (let i = 0; i < checked.rows.length; i += BATCH) {
      const r = await addVoters(eventId, checked.rows.slice(i, i + BATCH));
      if (r.error) {
        setProgress(null);
        return setError(`${r.error} ${added ? `${num(added)} were added before this.` : ""}`);
      }
      added += r.added ?? 0;
      setProgress(Math.min(checked.rows.length, i + BATCH));
    }
    router.push(`${back}?added=${added}`);
    router.refresh();
  };

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 px-5 pt-6 pb-10 md:px-8 md:pt-8">
      <div className="flex items-center gap-3">
        <Link href={back} aria-label="Back to the register" className="vx-press -ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle lg:hidden">
          <Icon name="chevron-left" size={22} />
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="vx-heading-xl text-fg">Import the voter register</h1>
          <p className="vx-body-md text-muted">Step {file ? 2 : 1} of 2 · {file ? "Check and import" : "Choose a file"}</p>
        </div>
      </div>

      {!file ? (
        <div className="flex flex-col gap-5">
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pick(e.dataTransfer.files[0]);
            }}
            className="vx-press flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-border-strong bg-bg px-6 py-14 text-center hover:bg-subtle"
          >
            <span aria-hidden className="grid size-14 place-items-center rounded-full bg-subtle text-fg">
              <Icon name="download" size={26} className="rotate-180" />
            </span>
            <span className="vx-heading-md text-fg">Choose a CSV file</span>
            <span className="max-w-[420px] vx-body-md text-muted">One row per voter: an ID, a name and an email. A group column (college, branch) is optional.</span>
          </button>
          <input ref={input} type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(REGISTER_EXAMPLE)}`} download="voter-register-example.csv" className="flex items-center gap-1.5 self-start vx-body-md-strong text-fg underline-offset-4 hover:underline">
            <Icon name="download" size={18} />
            Download an example
          </a>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5">
            <div className="flex items-center gap-3">
              <h2 className="min-w-0 flex-1 truncate vx-body-lg-strong text-fg">{file.name}</h2>
              <button type="button" onClick={() => setFile(null)} className="vx-body-md-medium text-fg underline-offset-4 hover:underline">
                Change
              </button>
            </div>
            <dl className="flex flex-col">
              <Row label="Rows in the file" value={num(checked!.total)} />
              <Row label="Ready to import" value={num(checked!.rows.length)} tone="success" />
              {checked!.duplicates.length ? <Row label="Same ID twice (we keep the first)" value={num(checked!.duplicates.length)} tone="warning" /> : null}
              {checked!.missing.length ? <Row label="No ID (skipped)" value={num(checked!.missing.length)} tone="warning" /> : null}
              {checked!.noContact.length ? <Row label="No email (they cannot get a code)" value={num(checked!.noContact.length)} tone="neutral" /> : null}
            </dl>
            <div className="flex flex-col gap-2">
              <p className="vx-caption-medium text-muted">Columns</p>
              <div className="flex flex-col gap-2">
                {file.headings.map((h, i) => (
                  <label key={i} className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate vx-body-md text-fg">{h || `Column ${i + 1}`}</span>
                    <select
                      value={file.fields[i]}
                      onChange={(e) => setFile({ ...file, fields: file.fields.map((f, j) => (j === i ? (e.target.value as RegisterField) : f === e.target.value && e.target.value !== "skip" ? "skip" : f)) })}
                      className="h-10 w-[170px] rounded-sm border border-border-strong bg-bg px-3 vx-body-md text-fg"
                    >
                      {(Object.keys(REGISTER_FIELD_LABEL) as RegisterField[]).map((f) => (
                        <option key={f} value={f}>
                          {REGISTER_FIELD_LABEL[f]}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              {!hasId ? <p className="vx-caption-medium text-danger-fg">Choose which column is the ID.</p> : null}
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-5 lg:self-start">
            <h2 className="vx-body-lg-strong text-fg">How voters prove who they are</h2>
            <div className="flex items-start gap-3 rounded-md border-2 border-fg p-4">
              <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-fg">
                <span className="size-2 rounded-full bg-bg" />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="vx-body-md-strong text-fg">Their ID, then a code by email</span>
                <span className="vx-caption text-muted">Sent to the email on the register</span>
              </span>
            </div>
            <div className="flex items-start gap-3 rounded-md border border-border p-4 opacity-60">
              <span aria-hidden className="mt-0.5 size-5 shrink-0 rounded-full border-[1.5px] border-border-strong" />
              <span className="flex flex-col gap-0.5">
                <span className="vx-body-md-strong text-fg">Their ID, then a code by SMS</span>
                <span className="vx-caption text-muted">Needs the SMS add-on. Ask Votex to switch it on.</span>
              </span>
            </div>
            <p className="vx-caption text-muted">One person, one vote. A voter who has voted cannot vote again.</p>
            {!emailReady ? <Toast type="error" message="Email codes are not set up yet. Voters cannot get codes until Votex finishes email setup." /> : null}
          </section>

          <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4 lg:col-span-2">
            <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
            <div className="flex flex-col gap-0.5">
              <p className="vx-body-md-strong text-fg">The register locks when voting opens</p>
              <p className="vx-caption text-muted">After that you can only block someone, with a reason. Every change is logged in Activity and the audit report.</p>
            </div>
          </div>
        </div>
      )}

      {error ? <Toast type="error" message={error} /> : null}

      {file ? (
        <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-border bg-bg py-4 md:static md:border-0 md:bg-transparent">
          <button type="button" onClick={() => setFile(null)} className={buttonClass({ variant: "secondary", size: "md" })}>
            Back
          </button>
          <Button size="md" busy={progress !== null} disabled={!hasId || !checked?.rows.length} onClick={run}>
            Import {num(checked?.rows.length ?? 0)} {checked?.rows.length === 1 ? "voter" : "voters"}
          </Button>
        </div>
      ) : null}
      {progress !== null && checked ? (
        <p role="status" className="vx-caption text-muted">
          Importing… {num(progress)} of {num(checked.rows.length)}
        </p>
      ) : null}
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "success" | "warning" | "neutral" }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border py-3 last:border-0">
      <dt className="vx-body-md text-fg">{label}</dt>
      <dd className={cx("inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 vx-caption-medium tabular", tone === "success" ? "bg-success-bg text-success-fg" : tone === "warning" ? "bg-warning-bg text-warning-fg" : tone === "neutral" ? "bg-subtle text-muted" : "text-fg")}>
        {tone ? <span aria-hidden className="size-1.5 rounded-full bg-current" /> : null}
        {value}
      </dd>
    </div>
  );
}

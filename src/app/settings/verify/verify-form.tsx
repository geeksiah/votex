"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { SelectField } from "@/app/events/wizard/wizard-fields";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";

type Init = { businessName: string; registration: string; ownerName: string; town: string; idType: string; idNumber: string };

const ID_TYPES = ["Ghana Card", "Passport", "Voter ID", "NIN", "National ID", "Driver's licence"];

export function VerifyForm({ tenantId, note, initial }: { tenantId: string; country: string; note: string | null; initial: Init }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [idFile, setIdFile] = useState<File | null>(null);
  const [certFile, setCertFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const idRef = useRef<HTMLInputElement>(null);
  const certRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof Init, v: string) => setF((p) => ({ ...p, [k]: v }));

  const upload = async (file: File, kind: string) => {
    const supabase = createClient();
    if (!supabase) throw new Error("Sign in again");
    if (file.size > 10 * 1024 * 1024) throw new Error("Each file must be under 10 MB");
    const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
    const path = `${tenantId}/${kind}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const { error: e } = await supabase.storage.from("verification-docs").upload(path, file, { contentType: file.type || undefined });
    if (e) throw new Error("The file did not upload. Use a photo (JPG, PNG) or a PDF.");
    return path;
  };

  const submit = () =>
    start(async () => {
      setError(null);
      if (f.businessName.trim().length < 2) return setError("Enter the business name");
      if (f.idNumber.trim().length < 4) return setError("Enter the owner's ID number");
      if (!idFile) return setError("Add a photo of the owner's ID");
      try {
        const idPath = await upload(idFile, "id");
        const certPath = certFile ? await upload(certFile, "certificate") : null;
        const supabase = createClient()!;
        const { error: e } = await supabase.rpc("submit_verification", {
          p_tenant: tenantId,
          p_data: { business_name: f.businessName, registration_number: f.registration, owner_name: f.ownerName, town: f.town, id_type: f.idType, id_number: f.idNumber, id_path: idPath, certificate_path: certPath ?? "" },
        });
        if (e) return setError(e.message.length < 100 ? e.message : "Not sent. Try again.");
        router.replace("/settings");
        router.refresh();
      } catch (x) {
        setError((x as Error).message);
      }
    });

  const FileRow = ({ label, line, file, onPick }: { label: string; line: string; file: File | null; onPick: () => void }) => (
    <button type="button" onClick={onPick} className="vx-press flex items-center gap-3 rounded-md border border-border-strong bg-bg p-3 text-left hover:bg-subtle">
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-md bg-subtle text-fg">
        <Icon name={file ? "check" : "plus"} size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate vx-body-md-strong text-fg">{file ? file.name : label}</span>
        <span className="vx-caption text-muted">{line}</span>
      </span>
      {file ? <span className="vx-body-md-strong text-fg">Change</span> : null}
    </button>
  );

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-5 px-5 pt-6 pb-28 md:px-8 md:pt-10">
      <div className="flex flex-col gap-1">
        <h1 className="vx-heading-xl text-fg">Verify your organisation</h1>
        <p className="vx-body-md text-muted">Votex checks who runs each organiser before money moves. We usually check within one working day.</p>
      </div>
      {note ? (
        <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
          <p className="vx-body-md text-fg">
            <span className="vx-body-md-strong">From Votex: </span>
            {note}
          </p>
        </div>
      ) : null}
      <TextField label="Business or organisation name" value={f.businessName} onChange={(e) => set("businessName", e.target.value)} valueSize="md" maxLength={120} />
      <TextField label="Business registration number (if you have one)" value={f.registration} onChange={(e) => set("registration", e.target.value)} valueSize="md" maxLength={40} placeholder="CS123456789" />
      <div className="grid gap-4 md:grid-cols-2">
        <TextField label="Owner's full name" value={f.ownerName} onChange={(e) => set("ownerName", e.target.value)} valueSize="md" maxLength={80} />
        <TextField label="Town or city" value={f.town} onChange={(e) => set("town", e.target.value)} valueSize="md" maxLength={60} placeholder="Accra" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <SelectField label="Owner's ID" value={f.idType} options={ID_TYPES.map((x) => ({ value: x, label: x }))} onChange={(v) => set("idType", v)} />
        <TextField label="ID number" value={f.idNumber} onChange={(e) => set("idNumber", e.target.value)} valueSize="md" maxLength={40} placeholder="GHA-724418093-5" />
      </div>
      <input ref={idRef} type="file" accept="image/png,image/jpeg,image/webp,image/heic,application/pdf" className="hidden" onChange={(e) => setIdFile(e.target.files?.[0] ?? null)} />
      <input ref={certRef} type="file" accept="image/png,image/jpeg,image/webp,image/heic,application/pdf" className="hidden" onChange={(e) => setCertFile(e.target.files?.[0] ?? null)} />
      <FileRow label="Add a photo of the ID" line="Front side, all corners showing" file={idFile} onPick={() => idRef.current?.click()} />
      <FileRow label="Add the business certificate (optional)" line="Photo or PDF" file={certFile} onPick={() => certRef.current?.click()} />
      <p className="vx-caption text-muted">Only Votex staff who check organisers can see these files.</p>
      {error ? <Toast type="error" message={error} /> : null}
      <Button busy={pending} onClick={submit} className="self-start max-md:w-full">
        Send for checking
      </Button>
    </div>
  );
}

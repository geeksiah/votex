"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { SelectField } from "@/app/events/wizard/wizard-fields";
import { SearchField } from "@/components/ui/search-field";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import { addOfflineVotes, decideOfflineVotes, votePrice } from "./actions";

export type OfflineEntry = {
  id: string;
  date: string;
  contestant: string;
  code: string;
  category: string;
  votes: number;
  amountMinor: number;
  method: string;
  methodDetail: string | null;
  proofName: string;
  proofUrl: string | null;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  by: string;
  addedAt: string;
  mine: boolean;
  decidedBy: string;
  decidedAt: string | null;
  reason: string | null;
};
type Option = { categoryId: string; category: string; contestantId: string; name: string; code: string };
type Props = {
  event: { id: string; tenantId: string; currency: string; status: string; free: boolean };
  entries: OfflineEntry[];
  options: Option[];
  approvers: string[];
  canManage: boolean;
  openId: string | null;
};

const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "mobile_money", label: "Mobile money (outside Votex)" },
  { value: "sponsor", label: "Sponsor" },
  { value: "paper_ballot", label: "Paper ballots" },
  { value: "other", label: "Other" },
];
const methodLabel = (m: string, d: string | null) => {
  const base = METHODS.find((x) => x.value === m)?.label.replace(/ \(.*\)$/, "") ?? m;
  return d ? `${base}: ${d}` : base;
};
const num = (n: number) => n.toLocaleString("en-GB");

export function OfflineView({ event, entries, options, approvers, canManage, openId }: Props) {
  const router = useRouter();
  const money = (m: number) => formatMoney({ minor: m, currency: event.currency });
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<OfflineEntry | null>(() => entries.find((e) => e.id === openId) ?? null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [oq, setOq] = useState("");
  const [of, setOf] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const shownEntries = entries.filter((e) => (of === "all" || e.status === of) && (!oq.trim() || `${e.contestant} ${e.code} ${e.by}`.toLowerCase().includes(oq.trim().toLowerCase())));
  const approved = entries.filter((e) => e.status === "approved");
  const totalVotes = approved.reduce((s, e) => s + e.votes, 0);
  const totalMoney = approved.reduce((s, e) => s + e.amountMinor, 0);
  const waiting = entries.filter((e) => e.status === "pending" && !e.mine).length;
  const canAdd = canManage && (event.status === "live" || event.status === "paused" || event.status === "scheduled");

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const done = (text: string, type: "success" | "error" = "success") => {
    setAdding(false);
    setOpen(null);
    setToast({ type, text });
    router.refresh();
  };

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-28 md:gap-6 md:px-8 md:pt-8 lg:pb-12">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="vx-heading-xl text-fg">Offline votes</h1>
          <p className="vx-body-md text-muted">
            {event.free ? "Paper ballots and votes collected in person." : "Votes paid in cash, by bank transfer or by a sponsor."} {num(totalVotes)} votes
            {event.free ? "" : ` · ${money(totalMoney)}`}
          </p>
        </div>
        {canAdd ? (
          <Button size="md" onClick={() => setAdding(true)} disabled={!options.length}>
            Add entry
          </Button>
        ) : null}
      </div>

      {toast ? <Toast type={toast.type} message={toast.text} /> : null}

      <div className="flex items-start gap-3 rounded-md bg-info-bg p-4">
        <Icon name="alert" size={20} className="mt-px shrink-0 text-info-fg" />
        <div className="flex flex-col gap-0.5">
          <p className="vx-body-md-strong text-fg">Offline votes are always marked</p>
          <p className="vx-caption text-fg">
            They show as &ldquo;Offline&rdquo; in the audit report and can be shown separately on results. Each entry needs proof and a second admin to approve.
          </p>
        </div>
      </div>

      {canManage && !approvers.length ? (
        <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4">
          <Icon name="users" size={20} className="mt-px shrink-0 text-warning-fg" />
          <p className="vx-body-md text-fg">
            <span className="vx-body-md-strong">You are the only owner or admin.</span> Invite another admin in Team so entries can be approved.
          </p>
        </div>
      ) : null}
      {waiting ? (
        <p className="vx-body-md-strong text-fg">
          {waiting} {waiting === 1 ? "entry is" : "entries are"} waiting for your approval.
        </p>
      ) : null}

      <section className="flex flex-col rounded-lg border border-border bg-bg p-2">
        {entries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span aria-hidden className="grid size-14 place-items-center rounded-full bg-subtle text-fg">
              <Icon name="wallet" size={26} />
            </span>
            <p className="mt-1 vx-heading-md text-fg">No offline votes</p>
            <p className="max-w-[420px] vx-body-md text-muted">
              {event.status === "draft"
                ? "Publish the event first. Then record cash, transfers or sponsor votes here with proof."
                : "Record cash, bank transfers, sponsor votes or paper ballots here. Add a photo of the receipt; another admin approves before they count."}
            </p>
            {canAdd && options.length ? (
              <Button size="md" className="mt-4" onClick={() => setAdding(true)}>
                Add entry
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2 p-2 md:flex-row md:items-center">
              <SearchField value={oq} onValueChange={setOq} label="Search contestant, code or who entered it" className="md:h-11 md:w-[320px]" />
              <div role="radiogroup" aria-label="Filter entries" className="flex gap-2 overflow-x-auto [scrollbar-width:none] md:ml-auto">
                {(["all", "pending", "approved", "rejected"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={of === k}
                    onClick={() => setOf(k)}
                    className={cx("vx-press shrink-0 rounded-sm px-3.5 py-2 vx-body-md-medium", of === k ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-subtle")}
                  >
                    {{ all: "All", pending: "Waiting", approved: "Approved", rejected: "Rejected" }[k]} {k === "all" ? entries.length : entries.filter((e) => e.status === k).length}
                  </button>
                ))}
              </div>
            </div>
            {shownEntries.length === 0 ? <p className="px-3 py-10 text-center vx-body-md text-muted">No entries match.</p> : null}
            <table className="hidden w-full border-collapse text-left md:table">
              <thead>
                <tr className="border-b border-border">
                  {["Date", "Contestant", "Votes", event.free ? "" : "Received", "How", "By", "Status"].map((h, i) => (
                    <th key={i} scope="col" className={cx("px-3 py-3 vx-caption-medium font-medium text-muted", (h === "Votes" || h === "Received") && "text-right")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownEntries.map((e) => (
                  <tr key={e.id} onClick={() => setOpen(e)} className="cursor-pointer border-b border-border last:border-0 hover:bg-subtle/60">
                    <td className="px-3 py-3.5 vx-body-md-strong text-fg">{e.date}</td>
                    <td className="px-3 py-3.5">
                      <p className="vx-body-md-strong text-fg">{e.contestant}</p>
                      <p className="vx-caption text-muted">{e.code}</p>
                    </td>
                    <td className="px-3 py-3.5 text-right vx-body-md text-fg tabular">{num(e.votes)}</td>
                    <td className="px-3 py-3.5 text-right vx-body-md text-fg tabular">{event.free ? "" : money(e.amountMinor)}</td>
                    <td className="px-3 py-3.5 vx-body-md text-fg">{methodLabel(e.method, e.methodDetail)}</td>
                    <td className="px-3 py-3.5 vx-body-md text-fg">{e.by}</td>
                    <td className="px-3 py-3.5">
                      <State e={e} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="flex flex-col md:hidden">
              {shownEntries.map((e) => (
                <li key={e.id} className="border-b border-border last:border-0">
                  <button type="button" onClick={() => setOpen(e)} className="flex w-full flex-col gap-1.5 px-3 py-3.5 text-left">
                    <span className="flex items-center gap-3">
                      <span className="min-w-0 flex-1 truncate vx-body-md-strong text-fg">{e.contestant}</span>
                      <span className="vx-body-md-strong text-fg tabular">{num(e.votes)}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="min-w-0 flex-1 truncate vx-caption text-muted">
                        {e.date} · {methodLabel(e.method, e.methodDetail)} · {e.by}
                      </span>
                      <State e={e} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {adding ? <AddEntry event={event} options={options} approvers={approvers} onClose={() => setAdding(false)} onDone={done} /> : null}
      {open ? <EntryDetail eventId={event.id} entry={open} free={event.free} money={money} canManage={canManage} onClose={() => setOpen(null)} onDone={done} /> : null}
    </div>
  );
}

function State({ e }: { e: OfflineEntry }) {
  const [cls, label] =
    e.status === "approved" ? ["bg-success-bg text-success-fg", "Approved"] : e.status === "rejected" ? ["bg-subtle text-muted", "Rejected"] : ["bg-warning-bg text-warning-fg", e.mine ? "Waiting for 2nd approval" : "Needs your approval"];
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-caption-medium whitespace-nowrap", cls)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function AddEntry({
  event,
  options,
  approvers,
  onClose,
  onDone,
}: {
  event: Props["event"];
  options: Option[];
  approvers: string[];
  onClose: () => void;
  onDone: (t: string, type?: "success" | "error") => void;
}) {
  const money = (m: number) => formatMoney({ minor: m, currency: event.currency });
  const [pick, setPick] = useState(options[0] ? `${options[0].categoryId}|${options[0].contestantId}` : "");
  const [votes, setVotes] = useState("");
  const [method, setMethod] = useState(event.free ? "paper_ballot" : "cash");
  const [detail, setDetail] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const [categoryId, contestantId] = pick.split("|") as [string, string];
  const n = Number(votes.replace(/\D/g, "")) || 0;
  const amount = event.free ? 0 : (price ?? 0) * n;

  useEffect(() => {
    if (event.free || !categoryId) return;
    let live = true;
    votePrice(categoryId).then((p) => live && setPrice(p));
    return () => {
      live = false;
    };
  }, [categoryId, event.free]);

  const label = useMemo(() => new Map(options.map((o) => [`${o.categoryId}|${o.contestantId}`, `${o.name} · ${o.code} · ${o.category}`])), [options]);

  const submit = () =>
    start(async () => {
      setError(null);
      if (n < 1) return setError("Enter how many votes");
      if (!file) return setError("Add the proof: a photo or PDF of the receipt or slip");
      if (file.size > 10 * 1024 * 1024) return setError("The proof must be under 10 MB");
      const supabase = createClient();
      if (!supabase) return setError("Sign in again");
      const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
      const safe = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9-]+/g, "-").slice(0, 40) || "proof";
      const path = `${event.tenantId}/${event.id}/${crypto.randomUUID().slice(0, 8)}-${safe}.${ext}`;
      const { error: up } = await supabase.storage.from("offline-proofs").upload(path, file, { contentType: file.type || undefined });
      if (up) return setError("The proof did not upload. Use a photo (JPG, PNG) or a PDF.");
      const r = await addOfflineVotes(event.id, { categoryId, contestantId, votes: n, amountMinor: amount, method, methodDetail: detail, proofPath: path, note });
      if (r.error) return setError(r.error);
      onDone(r.notified ? `Sent for approval. ${r.notified === 1 ? "1 admin was" : `${r.notified} admins were`} emailed.` : "Sent for approval. Ask another admin to approve it here.");
    });

  return (
    <Modal
      title="Add offline votes"
      onClose={onClose}
      wide
      actions={
        <div className="flex w-full items-center gap-3">
          <button type="button" onClick={onClose} className="vx-press h-11 rounded-sm px-2 vx-body-md-strong text-fg hover:bg-subtle max-md:hidden">
            Cancel
          </button>
          <span className="flex-1 max-md:hidden" />
          <Button data-primary busy={pending} onClick={submit} className="max-md:w-full">
            Send for approval
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <SelectField label="Contestant" value={pick} options={[...label].map(([value, l]) => ({ value, label: l }))} onChange={setPick} />
        <TextField label="Votes" value={votes} onChange={(e) => setVotes(e.target.value.replace(/[^\d,]/g, ""))} inputMode="numeric" placeholder="1,000" valueSize="md" autoFocus />
        {event.free ? null : (
          <TextField
            label="Money received"
            value={n ? money(amount) : ""}
            readOnly
            valueSize="md"
            placeholder={money(0)}
            helper={price !== null ? `Must match votes × price (${money(price)}).` : "Must match votes × price."}
          />
        )}
        <SelectField label="How it was paid" value={method} options={event.free ? METHODS.filter((m) => m.value === "paper_ballot" || m.value === "other") : METHODS.filter((m) => m.value !== "paper_ballot")} onChange={setMethod} />
        {method === "sponsor" || method === "bank_transfer" || method === "other" ? (
          <TextField label={method === "sponsor" ? "Sponsor" : method === "bank_transfer" ? "Bank and reference" : "Details"} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder={method === "sponsor" ? "GoldStar FM" : ""} valueSize="md" maxLength={80} />
        ) : null}
        <div className="flex flex-col gap-2">
          <span className="vx-body-md-medium text-fg">Proof</span>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/heic,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="button" onClick={() => fileRef.current?.click()} className="vx-press flex items-center gap-3 rounded-md border border-border-strong bg-bg p-3 text-left hover:bg-subtle">
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-md bg-subtle text-fg">
              <Icon name={file ? "check" : "plus"} size={20} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate vx-body-md-strong text-fg">{file ? file.name : "Add a photo or PDF"}</span>
              <span className="vx-caption text-muted">Photo or PDF of the receipt or slip</span>
            </span>
            {file ? <span className="vx-body-md-strong text-fg">Change</span> : null}
          </button>
        </div>
        <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sponsor bought 1,000 votes at the launch" valueSize="md" maxLength={300} />
        <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
          <div className="flex flex-col gap-0.5">
            <p className="vx-body-md-strong text-fg">Another admin must approve</p>
            <p className="vx-caption text-fg">
              {approvers.length ? `${approvers.slice(0, 2).join(" and ")}${approvers.length > 2 ? " and others" : ""} will get a request.` : "Invite another owner or admin in Team first."} The votes count only after approval.
            </p>
          </div>
        </div>
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

function EntryDetail({
  eventId,
  entry: e,
  free,
  money,
  canManage,
  onClose,
  onDone,
}: {
  eventId: string;
  entry: OfflineEntry;
  free: boolean;
  money: (m: number) => string;
  canManage: boolean;
  onClose: () => void;
  onDone: (t: string, type?: "success" | "error") => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const decide = (approve: boolean) =>
    start(async () => {
      const r = await decideOfflineVotes(eventId, e.id, approve, reason);
      if (r.error) setError(r.error);
      else onDone(approve ? `Approved. ${num(e.votes)} votes added for ${e.contestant}.` : "Rejected. No votes were added.");
    });
  const canDecide = canManage && e.status === "pending" && !e.mine;
  const rows: [string, React.ReactNode][] = [
    ["Contestant", `${e.contestant} · ${e.code}`],
    ["Category", e.category],
    ["Votes", num(e.votes)],
    ...(free ? [] : ([["Money received", money(e.amountMinor)]] as [string, string][])),
    ["How", methodLabel(e.method, e.methodDetail)],
    [
      "Proof",
      e.proofUrl ? (
        <a href={e.proofUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
          {e.proofName}
          <Icon name="external" size={14} />
        </a>
      ) : (
        e.proofName
      ),
    ],
    ["Added by", `${e.by} · ${e.addedAt}`],
    ...(e.note ? ([["Note", e.note]] as [string, string][]) : []),
    ...(e.decidedAt ? ([[e.status === "approved" ? "Approved by" : "Rejected by", `${e.decidedBy} · ${e.decidedAt}`]] as [string, string][]) : []),
    ...(e.reason ? ([["Reason", e.reason]] as [string, string][]) : []),
  ];
  return (
    <Modal
      title={canDecide ? "Approve offline votes" : "Offline votes"}
      onClose={onClose}
      actions={
        canDecide ? (
          rejecting ? (
            <div className="flex w-full flex-col gap-2">
              <Button data-primary block busy={pending} disabled={reason.trim().length < 3} className="bg-danger-fg! text-white!" onClick={() => decide(false)}>
                Reject entry
              </Button>
              <Button variant="secondary" block onClick={() => setRejecting(false)}>
                Back
              </Button>
            </div>
          ) : (
            <div className="flex w-full flex-col gap-1">
              <Button data-primary block busy={pending} onClick={() => decide(true)}>
                Approve {num(e.votes)} votes
              </Button>
              <button type="button" onClick={() => setRejecting(true)} className="vx-press h-11 rounded-sm vx-body-md-strong text-fg hover:bg-subtle">
                Reject
              </button>
            </div>
          )
        ) : undefined
      }
    >
      <div className="flex flex-col">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start gap-4 border-b border-border py-3 last:border-0">
            <span className="w-32 shrink-0 vx-body-md-strong text-fg">{k}</span>
            <span className="min-w-0 flex-1 text-right vx-body-md text-fg">{v}</span>
          </div>
        ))}
        {rejecting ? <TextField label="Reason" value={reason} onChange={(x) => setReason(x.target.value)} placeholder="Receipt does not match" valueSize="md" autoFocus className="mt-3" /> : null}
        <p className="mt-3 vx-caption text-muted">
          {canDecide ? "Check the proof before you approve. Your name is saved with this approval." : e.status === "pending" ? (e.mine ? "Another owner or admin must approve this entry." : "Only owners and admins can approve.") : ""}
        </p>
        {error ? <Toast type="error" message={error} className="mt-2" /> : null}
      </div>
    </Modal>
  );
}

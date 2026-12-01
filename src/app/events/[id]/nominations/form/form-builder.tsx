"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { DateField } from "@/app/events/wizard/wizard-fields";
import { Button, ButtonLink } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { formatMoney, parseMoney } from "@/lib/money";
import type { FieldKind } from "@/lib/nominations";
import { isoToZoned, zonedToIso } from "@/lib/zoned-time";
import { saveForm, saveWho, type WhoInput } from "../actions";

// Figma O8 · Nomination form builder. Questions on the left (move up and down), the chosen one in the
// editor, and what nominators see. The form applies to every category unless a category has its own.

type Field = { id: string | null; categoryId: string | null; kind: FieldKind; label: string; help: string | null; required: boolean; options: string[]; key?: string };
type Who = WhoInput & { votingOpensAt: string | null };

const KINDS: { kind: FieldKind; label: string; line: string }[] = [
  { kind: "short_text", label: "Short text", line: "Name, title" },
  { kind: "long_text", label: "Long text", line: "Reasons, bio" },
  { kind: "choice", label: "Choice list", line: "Region, level" },
  { kind: "number", label: "Number", line: "Age, year" },
  { kind: "date", label: "Date", line: "Date of birth" },
  { kind: "phone", label: "Phone", line: "Contact number" },
  { kind: "email", label: "Email", line: "Contact email" },
  { kind: "link", label: "Link", line: "Social, website" },
  { kind: "photo", label: "Photo", line: "Face, logo" },
  { kind: "file", label: "File", line: "CV, certificate" },
];
const kindLabel = (k: FieldKind) => KINDS.find((x) => x.kind === k)!.label;
let seq = 0;
const key = () => `new-${++seq}`;

export function FormBuilder({
  eventId,
  currency,
  tz,
  tab,
  categories,
  initialScope,
  fields,
  who,
  canEdit,
}: {
  eventId: string;
  currency: string;
  tz: string;
  tab: "form" | "who";
  categories: { id: string; name: string }[];
  initialScope: string | null;
  fields: Field[];
  who: Who;
  canEdit: boolean;
}) {
  const base = `/events/${eventId}/nominations`;
  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-5 pt-6 pb-24 md:px-8 md:pt-8">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Link href={base} className="flex items-center gap-1 vx-caption-medium text-muted hover:text-fg">
            <Icon name="chevron-left" size={14} />
            Nominations
          </Link>
          <h1 className="vx-heading-xl text-fg">Nomination form</h1>
        </div>
      </div>
      <div role="tablist" className="flex gap-6 border-b border-border">
        {(
          [
            ["form", "Questions"],
            ["who", "Who and when"],
          ] as const
        ).map(([t, label]) => (
          <Link key={t} role="tab" aria-selected={tab === t} href={`${base}/form${t === "who" ? "?tab=who" : ""}`} scroll={false} className={cx("-mb-px border-b-2 pb-3 vx-body-md-strong", tab === t ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg")}>
            {label}
          </Link>
        ))}
      </div>
      {tab === "form" ? (
        <Questions eventId={eventId} categories={categories} initialScope={initialScope} fields={fields} canEdit={canEdit} />
      ) : (
        <WhoForm eventId={eventId} currency={currency} tz={tz} who={who} canEdit={canEdit} />
      )}
    </div>
  );
}

function Questions({ eventId, categories, initialScope, fields: all, canEdit }: { eventId: string; categories: { id: string; name: string }[]; initialScope: string | null; fields: Field[]; canEdit: boolean }) {
  const router = useRouter();
  const [scope, setScope] = useState<string | null>(initialScope);
  const own = useMemo(() => new Set(all.filter((f) => f.categoryId).map((f) => f.categoryId!)), [all]);
  const start = (s: string | null) => all.filter((f) => (s && own.has(s) ? f.categoryId === s : !f.categoryId)).map((f) => ({ ...f, key: f.id ?? key() }));
  const [list, setList] = useState<Field[]>(() => start(initialScope));
  const [selected, setSelected] = useState<string | null>(list[0]?.key ?? null);
  const [adding, setAdding] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, startT] = useTransition();
  const usesEventForm = scope !== null && !own.has(scope) && !dirty;
  const cur = list.find((f) => f.key === selected) ?? null;

  const update = (k: string, patch: Partial<Field>) => {
    setList((l) => l.map((f) => (f.key === k ? { ...f, ...patch } : f)));
    setDirty(true);
  };
  const move = (k: string, d: -1 | 1) => {
    setList((l) => {
      const i = l.findIndex((f) => f.key === k);
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const x = [...l];
      [x[i], x[j]] = [x[j]!, x[i]!];
      return x;
    });
    setDirty(true);
  };
  const changeScope = (s: string | null) => {
    if (dirty && !window.confirm("Leave without saving these changes?")) return;
    setScope(s);
    const l = start(s);
    setList(s && !own.has(s) ? [] : l);
    setSelected(l[0]?.key ?? null);
    setDirty(false);
  };
  const save = () =>
    startT(async () => {
      const r = await saveForm(
        eventId,
        scope,
        list.map((f) => ({ id: f.id, kind: f.kind, label: f.label, help: f.help, required: f.required, options: f.options })),
      );
      if (r.error) setMsg({ type: "error", text: r.error });
      else {
        setMsg({ type: "success", text: "Form saved. Nominators see it now." });
        setDirty(false);
        router.refresh();
      }
    });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 vx-body-md text-muted">
          Form for
          <select value={scope ?? ""} onChange={(e) => changeScope(e.target.value || null)} className="h-10 rounded-sm border border-border-strong bg-bg px-3 vx-body-md text-fg">
            <option value="">Every category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {own.has(c.id) ? " (own form)" : ""}
              </option>
            ))}
          </select>
        </label>
        <span className="flex-1" />
        {canEdit ? (
          <Button size="md" busy={pending} disabled={!dirty && !(scope && !own.has(scope) && list.length)} onClick={save}>
            Save form
          </Button>
        ) : null}
      </div>
      {msg ? <Toast type={msg.type} message={msg.text} /> : null}
      {usesEventForm ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-bg p-5">
          <p className="vx-body-md text-fg">This category uses the form for every category.</p>
          {canEdit ? (
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                const copy = all.filter((f) => !f.categoryId).map((f) => ({ ...f, id: null, categoryId: scope, key: key() }));
                setList(copy);
                setSelected(copy[0]?.key ?? null);
                setDirty(true);
              }}
            >
              Give it its own form
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,320px)]">
          {/* Questions */}
          <section className="flex flex-col gap-1">
            <p className="mb-1 vx-caption-medium text-muted">Questions</p>
            <Fixed label="Category" line="Choice list · from your categories" />
            <Fixed label="Nominee name" line="Short text" />
            {list.map((f, i) => (
              <div key={f.key} className={cx("flex items-center gap-2 rounded-md border px-3 py-2.5", f.key === selected ? "border-2 border-fg px-[11px] py-[9px]" : "border-border bg-bg")}>
                <button type="button" onClick={() => setSelected(f.key!)} className="flex min-w-0 flex-1 flex-col text-left">
                  <span className="truncate vx-body-md-strong text-fg">{f.label || "Untitled question"}</span>
                  <span className="truncate vx-caption text-muted">
                    {kindLabel(f.kind)}
                    {f.kind === "choice" ? ` · ${f.options.filter(Boolean).length} options` : ""}
                    {f.required ? " · Required" : ""}
                  </span>
                </button>
                {canEdit ? (
                  <span className="flex">
                    <button type="button" aria-label={`Move ${f.label} up`} disabled={i === 0} onClick={() => move(f.key!, -1)} className="grid size-8 place-items-center rounded-sm text-muted hover:bg-subtle disabled:opacity-30">
                      <Icon name="arrow-up" size={16} />
                    </button>
                    <button type="button" aria-label={`Move ${f.label} down`} disabled={i === list.length - 1} onClick={() => move(f.key!, 1)} className="grid size-8 place-items-center rounded-sm text-muted hover:bg-subtle disabled:opacity-30">
                      <Icon name="arrow-down" size={16} />
                    </button>
                  </span>
                ) : null}
              </div>
            ))}
            {canEdit ? (
              <button type="button" onClick={() => setAdding(true)} className="vx-press mt-1 flex h-11 items-center gap-2 rounded-sm px-2 vx-body-md-strong text-fg hover:bg-subtle">
                <Icon name="plus" size={18} />
                Add a question
              </button>
            ) : null}
          </section>

          {/* Editor */}
          <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5">
            {cur ? (
              <>
                <TextField label="Question" value={cur.label} onChange={(e) => update(cur.key!, { label: e.target.value.slice(0, 80) })} valueSize="md" disabled={!canEdit} />
                <label className="flex flex-col gap-1.5">
                  <span className="vx-body-md-medium text-fg">Answer type</span>
                  <select value={cur.kind} disabled={!canEdit} onChange={(e) => update(cur.key!, { kind: e.target.value as FieldKind, options: e.target.value === "choice" && !cur.options.length ? [""] : cur.options })} className="h-12 rounded-md border border-border-strong bg-bg px-3 vx-body-md text-fg">
                    {KINDS.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </label>
                <TextField label="Help text (optional)" value={cur.help ?? ""} onChange={(e) => update(cur.key!, { help: e.target.value.slice(0, 160) || null })} valueSize="md" disabled={!canEdit} />
                {cur.kind === "choice" ? (
                  <div className="flex flex-col gap-2">
                    <span className="vx-body-md-medium text-fg">Choices</span>
                    {cur.options.map((o, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <input
                          value={o}
                          disabled={!canEdit}
                          onChange={(e) => update(cur.key!, { options: cur.options.map((x, j) => (j === i ? e.target.value.slice(0, 80) : x)) })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              update(cur.key!, { options: [...cur.options, ""] });
                            }
                          }}
                          placeholder={`Choice ${i + 1}`}
                          className="h-11 min-w-0 flex-1 rounded-sm border border-border-strong bg-bg px-3 vx-body-md text-fg"
                        />
                        {canEdit ? (
                          <button type="button" aria-label="Remove choice" onClick={() => update(cur.key!, { options: cur.options.filter((_, j) => j !== i) })} className="grid size-9 place-items-center rounded-sm text-muted hover:bg-subtle">
                            <Icon name="close" size={16} />
                          </button>
                        ) : null}
                      </div>
                    ))}
                    {canEdit ? (
                      <div className="flex flex-wrap gap-3">
                        <button type="button" onClick={() => update(cur.key!, { options: [...cur.options, ""] })} className="flex items-center gap-1.5 vx-body-md-strong text-fg">
                          <Icon name="plus" size={16} />
                          Add a choice
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const t = window.prompt("Paste choices, one per line");
                            if (t) update(cur.key!, { options: [...cur.options.filter(Boolean), ...t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)].slice(0, 200) });
                          }}
                          className="vx-body-md-medium text-muted underline underline-offset-4"
                        >
                          Paste a list
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <label className="flex cursor-pointer items-center gap-3">
                  <span className="flex flex-1 flex-col">
                    <span className="vx-body-md-strong text-fg">Required</span>
                    <span className="vx-caption text-muted">They cannot send the form without it</span>
                  </span>
                  <input type="checkbox" checked={cur.required} disabled={!canEdit} onChange={(e) => update(cur.key!, { required: e.target.checked })} className="size-5 accent-[var(--vx-color-primary)]" />
                </label>
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => {
                      setList((l) => l.filter((f) => f.key !== cur.key));
                      setSelected(null);
                      setDirty(true);
                    }}
                    className="self-start vx-body-md-strong text-danger-fg"
                  >
                    Remove this question
                  </button>
                ) : null}
              </>
            ) : (
              <p className="py-10 text-center vx-body-md text-muted">{list.length ? "Choose a question to change it." : "Add the questions nominators answer, like their region or why the nominee deserves it."}</p>
            )}
          </section>

          {/* Preview */}
          <section className="flex flex-col gap-2">
            <p className="vx-caption-medium text-muted">What nominators see</p>
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-5">
              <p className="vx-body-lg-strong text-fg">Nominate someone</p>
              <PreviewBox label="Category" value={scope ? categories.find((c) => c.id === scope)?.name ?? "" : "Choose a category"} chevron />
              <PreviewBox label="Nominee name" value="" />
              {list.map((f) => (
                <PreviewBox key={f.key} label={`${f.label || "Untitled question"}${f.required ? "" : " (optional)"}`} value={f.kind === "choice" ? (f.options[0] ? "Choose one" : "") : f.kind === "photo" ? "Add a photo" : f.kind === "file" ? "Add a file" : ""} chevron={f.kind === "choice"} tall={f.kind === "long_text"} />
              ))}
              <span className="mt-1 grid h-11 place-items-center rounded-md bg-primary vx-body-md-strong text-on-primary">Send nomination</span>
            </div>
          </section>
        </div>
      )}

      {adding ? (
        <Modal title="Add a question" onClose={() => setAdding(false)}>
          <div className="grid grid-cols-2 gap-2">
            {KINDS.map((k) => (
              <button
                key={k.kind}
                type="button"
                onClick={() => {
                  const f: Field = { id: null, categoryId: scope, kind: k.kind, label: k.label === "Short text" ? "" : k.label, help: null, required: false, options: k.kind === "choice" ? [""] : [], key: key() };
                  setList((l) => [...l, f]);
                  setSelected(f.key!);
                  setDirty(true);
                  setAdding(false);
                }}
                className="vx-press flex flex-col items-start gap-0.5 rounded-md border border-border p-3 text-left hover:bg-subtle"
              >
                <span className="vx-body-md-strong text-fg">{k.label}</span>
                <span className="vx-caption text-muted">{k.line}</span>
              </button>
            ))}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function Fixed({ label, line }: { label: string; line: string }) {
  return (
    <div className="flex items-center gap-2 rounded-md bg-subtle px-3 py-2.5">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="vx-body-md-strong text-fg">{label}</span>
        <span className="vx-caption text-muted">{line} · Always asked</span>
      </span>
      <Icon name="lock" size={14} className="text-muted" />
    </div>
  );
}

function PreviewBox({ label, value, chevron, tall }: { label: string; value: string; chevron?: boolean; tall?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="vx-caption-medium text-fg">{label}</span>
      <span className={cx("flex items-center rounded-sm border border-border-strong px-3 vx-caption text-muted", tall ? "h-16 items-start pt-2" : "h-10")}>
        <span className="flex-1 truncate">{value}</span>
        {chevron ? <Icon name="chevron-right" size={14} className="rotate-90" /> : null}
      </span>
    </div>
  );
}

function WhoForm({ eventId, currency, tz, who, canEdit }: { eventId: string; currency: string; tz: string; who: Who; canEdit: boolean }) {
  const router = useRouter();
  const [nominators, setNominators] = useState(who.nominators);
  const [allow, setAllow] = useState(who.allowlist.join("\n"));
  const [self, setSelf] = useState(who.allowSelf);
  const [feeOn, setFeeOn] = useState(who.feeMinor !== null);
  const [fee, setFee] = useState(who.feeMinor ? (who.feeMinor / 100).toFixed(2) : "");
  const [opens, setOpens] = useState(who.opensAt ? isoToZoned(who.opensAt, tz) : "");
  const [closes, setCloses] = useState(who.closesAt ? isoToZoned(who.closesAt, tz) : "");
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [confirmOff, setConfirmOff] = useState(false);

  const save = (off = false) =>
    start(async () => {
      const feeMinor = feeOn ? parseMoney(fee, currency) : null;
      if (feeOn && !feeMinor) return setMsg({ type: "error", text: `Enter a fee, like ${formatMoney({ minor: 500, currency })}` });
      const r = await saveWho(eventId, {
        nominators,
        allowlist: allow.split(/[\s,;]+/),
        allowSelf: self,
        feeMinor,
        opensAt: off ? null : opens ? zonedToIso(opens, tz) : null,
        closesAt: off ? null : closes ? zonedToIso(closes, tz) : null,
        ownWindow: who.ownWindow,
      });
      if (r.error) setMsg({ type: "error", text: r.error });
      else {
        setMsg({ type: "success", text: off ? "Nominations are off for this event" : "Saved" });
        if (off) {
          setOpens("");
          setCloses("");
        }
        router.refresh();
      }
    });

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5">
        <h2 className="vx-body-lg-strong text-fg">When</h2>
        {who.ownWindow ? (
          <>
            <p className="vx-body-md text-muted">Run a nomination round before voting. Shortlisted nominees become contestants.</p>
            <div className="grid gap-3 md:grid-cols-2">
              <DateField label="Nominations open" value={opens} onChange={setOpens} tz={tz} short />
              <DateField label="Nominations close" value={closes} onChange={setCloses} tz={tz} short />
            </div>
            {who.votingOpensAt ? <p className="vx-caption text-muted">Voting opens {new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).format(new Date(who.votingOpensAt))}. Close nominations before that to leave time to shortlist.</p> : null}
            {who.opensAt && canEdit ? (
              <button type="button" onClick={() => setConfirmOff(true)} className="self-start vx-body-md-strong text-danger-fg">
                Turn nominations off
              </button>
            ) : null}
          </>
        ) : (
          <p className="vx-body-md text-fg">
            Nominations follow the event dates.{" "}
            <Link href={`/events/${eventId}/settings`} className="vx-body-md-strong underline underline-offset-4">
              Change them in Event settings
            </Link>
          </p>
        )}
      </section>

      <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5">
        <h2 className="vx-body-lg-strong text-fg">Who can nominate</h2>
        {(
          [
            ["anyone_code", "Anyone", "They confirm their email with a code"],
            ["invited", "Only people you invite", "Emails or a whole domain, like @ridgeview.edu.gh"],
          ] as const
        ).map(([v, label, line]) => (
          <label key={v} className={cx("flex cursor-pointer items-start gap-3 rounded-md p-4", nominators === v ? "border-2 border-fg p-[15px]" : "border border-border")}>
            <input type="radio" name="nominators" className="sr-only" checked={nominators === v} disabled={!canEdit} onChange={() => setNominators(v)} />
            <span aria-hidden className={cx("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full", nominators === v ? "bg-fg" : "border-[1.5px] border-border-strong")}>
              {nominators === v ? <span className="size-2 rounded-full bg-bg" /> : null}
            </span>
            <span className="flex flex-col">
              <span className="vx-body-md-strong text-fg">{label}</span>
              <span className="vx-caption text-muted">{line}</span>
            </span>
          </label>
        ))}
        {nominators === "invited" ? (
          <label className="flex flex-col gap-1.5">
            <span className="vx-body-md-medium text-fg">Emails and domains</span>
            <textarea value={allow} onChange={(e) => setAllow(e.target.value)} rows={5} disabled={!canEdit} placeholder={"@ridgeview.edu.gh\nkofi@gmail.com"} className="rounded-md border border-border-strong bg-bg px-4 py-3 vx-body-md text-fg" />
            <span className="vx-caption text-muted">One per line. A line starting with @ lets everyone with that email domain nominate.</span>
          </label>
        ) : null}
        <label className="flex cursor-pointer items-center gap-3">
          <span className="flex flex-1 flex-col">
            <span className="vx-body-md-strong text-fg">Allow self-nomination</span>
            <span className="vx-caption text-muted">People can put their own name forward</span>
          </span>
          <input type="checkbox" checked={self} disabled={!canEdit} onChange={(e) => setSelf(e.target.checked)} className="size-5 accent-[var(--vx-color-primary)]" />
        </label>
        <label className="flex cursor-pointer items-center gap-3">
          <span className="flex flex-1 flex-col">
            <span className="vx-body-md-strong text-fg">Charge a nomination fee</span>
            <span className="vx-caption text-muted">Paid by the person who nominates, with mobile money or card</span>
          </span>
          <input type="checkbox" checked={feeOn} disabled={!canEdit} onChange={(e) => setFeeOn(e.target.checked)} className="size-5 accent-[var(--vx-color-primary)]" />
        </label>
        {feeOn ? <TextField label={`Fee per nomination (${currency})`} value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.,]/g, ""))} inputMode="decimal" valueSize="md" placeholder="5.00" /> : null}
      </section>

      {msg ? <Toast type={msg.type} message={msg.text} className="lg:col-span-2" /> : null}
      {canEdit ? (
        <div className="flex justify-end lg:col-span-2">
          <Button size="md" busy={pending} onClick={() => save()}>
            Save
          </Button>
        </div>
      ) : null}
      {confirmOff ? (
        <Modal
          role="alertdialog"
          title="Turn nominations off?"
          description="The nomination page closes. Nominations you already have stay in the list."
          onClose={() => setConfirmOff(false)}
          actions={
            <Button
              block
              data-primary
              onClick={() => {
                setConfirmOff(false);
                save(true);
              }}
            >
              Turn off
            </Button>
          }
        />
      ) : null}
      <ButtonLink href={`/events/${eventId}/nominations`} variant="quiet" size="md" className="self-start lg:col-span-2">
        Back to nominations
      </ButtonLink>
    </div>
  );
}

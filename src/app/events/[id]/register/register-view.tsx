"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { SearchField } from "@/components/ui/search-field";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { normalisePhone } from "@/lib/register";
import { addVoter, removeVoters, saveRegisterSettings, setBlocked, updateVoter } from "./actions";

// Figma O10 · Election voter register. Desktop: four numbers, turnout by group beside the list.
// Tablet: numbers and list. Phone: turnout card, search, list. Ballots are secret: who voted, never how.

export type RegisterVoter = {
  id: string;
  memberId: string;
  name: string;
  group: string | null;
  email: string | null;
  phone: string | null;
  blocked: boolean;
  blockedReason: string | null;
  voted: string | null;
};

type Props = {
  event: { id: string; status: string; statusLine: string };
  settings: { label: string; groupLabel: string | null; allowSkip: boolean };
  totals: { registered: number; voted: number; blocked: number };
  groups: { name: string; registered: number; voted: number; blocked: number }[];
  voters: RegisterVoter[];
  count: number;
  page: number;
  pageSize: number;
  query: string;
  canEdit: boolean;
  locked: boolean;
  added?: number;
};

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
/** "Student ID" → "student ID" for use inside a sentence. */
const inline = (label: string) => label.replace(/^(\p{Lu})(\p{Ll})/u, (_, a: string, b: string) => a.toLowerCase() + b);
const plural = (word: string) => (/s$/i.test(word) ? word : `${word}s`);

export function RegisterView({ event, settings, totals, groups, voters, count, page, pageSize, query, canEdit, locked, added }: Props) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(query);
  const [dialog, setDialog] = useState<{ kind: "add" } | { kind: "edit"; v: RegisterVoter } | { kind: "block"; v: RegisterVoter } | { kind: "delete"; v: RegisterVoter } | { kind: "settings" } | null>(null);
  const [toast, setToast] = useState<string | null>(added ? `${num(added)} ${added === 1 ? "voter" : "voters"} added` : null);
  const closed = event.status === "closed";
  const notYet = Math.max(0, totals.registered - totals.voted - totals.blocked);
  const turnout = pct(totals.voted, totals.registered - totals.blocked);
  const importHref = `/events/${event.id}/register/import`;
  const exportHref = `/events/${event.id}/register/export${query ? `?q=${encodeURIComponent(query)}` : ""}`;

  // Search as you type (debounced), kept in the address so refresh and back work.
  useEffect(() => {
    if (q === query) return;
    const t = setTimeout(() => {
      const next = new URLSearchParams(sp.toString());
      if (q.trim()) next.set("q", q.trim());
      else next.delete("q");
      next.delete("page");
      next.delete("added");
      router.replace(`${path}${next.size ? `?${next}` : ""}`, { scroll: false });
    }, 250);
    return () => clearTimeout(t);
  }, [q, query, path, router, sp]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const pageHref = (p: number) => {
    const next = new URLSearchParams(sp.toString());
    if (p) next.set("page", String(p));
    else next.delete("page");
    return `${path}?${next}`;
  };

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-28 md:gap-6 md:px-8 md:pt-8 lg:pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="vx-heading-xl text-fg">Voter register</h1>
          <p className="vx-body-md text-muted">
            <span className="md:hidden">
              {num(totals.voted)} of {num(totals.registered)} voted · {turnout}%
            </span>
            <span className="max-md:hidden">{event.statusLine}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit ? (
            <button type="button" onClick={() => setDialog({ kind: "settings" })} aria-label="Register settings" className="vx-press grid size-11 place-items-center rounded-md border border-border-strong text-fg hover:bg-subtle">
              <Icon name="settings" size={20} />
            </button>
          ) : null}
          <a href={exportHref} className={cx(buttonClass({ variant: "secondary", size: "md" }), "max-md:hidden")}>
            Export
          </a>
          {canEdit && !locked ? (
            <ButtonLink href={importHref} size="md">
              Import register
            </ButtonLink>
          ) : null}
        </div>
      </div>

      {toast ? <Toast type="success" message={toast} /> : null}
      {locked && !closed && canEdit ? (
        <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4">
          <Icon name="lock" size={20} className="mt-px shrink-0 text-warning-fg" />
          <p className="vx-body-md text-fg">
            <span className="vx-body-md-strong">The register is locked while voting is open.</span> You can still block someone, with a reason. It is logged.
          </p>
        </div>
      ) : null}

      {/* Numbers */}
      <div className="hidden grid-cols-4 gap-4 md:grid">
        <Tile label="On the register" value={num(totals.registered)} note={groups.length > 1 ? `${groups.length} ${plural(inline(settings.groupLabel ?? "group"))}` : "People who can vote"} />
        <Tile label="Voted" value={num(totals.voted)} note={`${turnout}% turnout`} />
        <Tile label="Not yet" value={num(notYet)} note={closed ? "Did not vote" : "Can still vote"} />
        <Tile label="Blocked" value={num(totals.blocked)} note="Cannot vote" />
      </div>
      <div className="flex flex-col gap-1 rounded-lg border border-border bg-bg p-5 md:hidden">
        <p className="flex items-baseline gap-2">
          <span className="text-[40px] leading-none font-semibold tracking-[-0.02em] text-fg tabular">{turnout}%</span>
          <span className="vx-body-md text-muted">turnout</span>
        </p>
        <p className="mt-2 vx-body-md text-fg">
          {num(totals.voted)} of {num(totals.registered)} have voted
        </p>
      </div>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* Turnout by group */}
        {groups.length > 1 ? (
          <section className="hidden flex-col gap-4 rounded-lg border border-border bg-bg p-5 lg:flex lg:w-[300px] lg:shrink-0">
            <h2 className="vx-body-lg-strong text-fg">Turnout by {inline(settings.groupLabel ?? "group")}</h2>
            <ul className="flex flex-col gap-4">
              {[...groups]
                .sort((a, b) => pct(b.voted, b.registered) - pct(a.voted, a.registered))
                .map((g) => (
                  <li key={g.name} className="flex flex-col gap-1.5">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate vx-body-md text-fg">{g.name}</span>
                      <span className="vx-body-md-medium text-fg tabular">{pct(g.voted, g.registered)}%</span>
                    </span>
                    <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-subtle">
                      <span className="block h-full rounded-full bg-fg" style={{ width: `${pct(g.voted, g.registered)}%` }} />
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        ) : null}

        {/* List */}
        <section className="flex min-w-0 flex-1 flex-col gap-3 md:rounded-lg md:border md:border-border md:bg-bg md:p-3">
          <div className="flex items-center gap-2">
            <SearchField value={q} onValueChange={setQ} label={`Search by ${inline(settings.label)} or name`} placeholder={`Search by ${inline(settings.label)} or name`} className="flex-1" />
            {canEdit && !locked ? (
              <Button variant="secondary" size="md" className="max-md:size-[52px] max-md:px-0" onClick={() => setDialog({ kind: "add" })} aria-label="Add a voter">
                <Icon name="plus" size={20} />
                <span className="max-md:hidden">Add voter</span>
              </Button>
            ) : null}
          </div>

          {voters.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <span aria-hidden className="grid size-14 place-items-center rounded-full bg-subtle text-fg">
                <Icon name="users" size={26} />
              </span>
              <p className="mt-1 vx-heading-md text-fg">{query ? "Nobody matches" : "No voters yet"}</p>
              <p className="max-w-[360px] vx-body-md text-muted">{query ? `Check the ${inline(settings.label)} or the name.` : "Import a spreadsheet of everyone who can vote, or add people one by one."}</p>
              {!query && canEdit && !locked ? (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <ButtonLink href={importHref} size="md">
                    Import register
                  </ButtonLink>
                  <Button variant="secondary" size="md" onClick={() => setDialog({ kind: "add" })}>
                    Add one voter
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              {/* Table (tablet and desktop) */}
              <table className="hidden w-full border-collapse text-left md:table">
                <thead>
                  <tr className="border-b border-border">
                    {[settings.label, "Name", settings.groupLabel, "Status", ""].map((h, i) =>
                      h === null ? null : (
                        <th key={i} scope="col" className={cx("px-3 py-2.5 vx-caption-medium font-medium text-muted", i === 2 && "max-lg:hidden")}>
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {voters.map((v) => (
                    <tr key={v.id} className="border-b border-border last:border-0">
                      <td className="px-3 py-3 vx-body-md-medium text-fg tabular">{v.memberId}</td>
                      <td className="px-3 py-3 vx-body-md text-fg">
                        <span className="flex flex-col">
                          {v.name}
                          {!v.email ? <span className="vx-caption text-warning-fg">No email: cannot get a code</span> : null}
                        </span>
                      </td>
                      {settings.groupLabel !== null ? <td className="px-3 py-3 vx-body-md text-fg max-lg:hidden">{v.group ?? "—"}</td> : null}
                      <td className="px-3 py-3">
                        <VoterStatus v={v} />
                      </td>
                      <td className="w-px px-1 py-2">{canEdit && !closed ? <RowMenu v={v} locked={locked} onPick={(kind) => setDialog({ kind, v } as never)} /> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* List (phones) */}
              <ul className="flex flex-col md:hidden">
                {voters.map((v) => (
                  <li key={v.id} className="flex items-center gap-3 border-b border-border py-3.5">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate vx-body-md-strong text-fg">{v.name}</span>
                      <span className="truncate vx-caption text-muted">
                        {v.memberId}
                        {v.group ? ` · ${v.group}` : ""}
                      </span>
                    </div>
                    <VoterStatus v={v} />
                    {canEdit && !closed ? <RowMenu v={v} locked={locked} onPick={(kind) => setDialog({ kind, v } as never)} /> : null}
                  </li>
                ))}
              </ul>

              {count > pageSize ? (
                <div className="flex items-center justify-between gap-3 px-1 pt-1">
                  <span className="vx-caption text-muted">
                    {num(page * pageSize + 1)}–{num(Math.min(count, (page + 1) * pageSize))} of {num(count)}
                  </span>
                  <span className="flex gap-2">
                    {page > 0 ? (
                      <Link href={pageHref(page - 1)} className={buttonClass({ variant: "secondary", size: "md" })}>
                        Previous
                      </Link>
                    ) : null}
                    {(page + 1) * pageSize < count ? (
                      <Link href={pageHref(page + 1)} className={buttonClass({ variant: "secondary", size: "md" })}>
                        Next
                      </Link>
                    ) : null}
                  </span>
                </div>
              ) : null}
            </>
          )}

          <div className="flex items-start gap-3 rounded-md bg-info-bg p-4">
            <Icon name="lock" size={20} className="mt-px shrink-0 text-info-fg" />
            <div className="flex flex-col gap-0.5">
              <p className="vx-body-md-strong text-fg">Ballots are secret</p>
              <p className="vx-caption text-muted">This list shows who voted, never how they voted.</p>
            </div>
          </div>
        </section>
      </div>

      {/* Dialogs */}
      {dialog?.kind === "add" || dialog?.kind === "edit" ? (
        <VoterDialog
          eventId={event.id}
          labels={settings}
          voter={dialog.kind === "edit" ? dialog.v : null}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            setDialog(null);
            setToast(msg);
            router.refresh();
          }}
        />
      ) : null}
      {dialog?.kind === "block" ? (
        <BlockDialog
          eventId={event.id}
          voter={dialog.v}
          needReason={locked}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            setDialog(null);
            setToast(msg);
            router.refresh();
          }}
        />
      ) : null}
      {dialog?.kind === "delete" ? (
        <DeleteDialog
          eventId={event.id}
          voter={dialog.v}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setToast("Removed from the register");
            router.refresh();
          }}
        />
      ) : null}
      {dialog?.kind === "settings" ? (
        <SettingsDialog
          eventId={event.id}
          settings={settings}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setToast("Settings saved");
            router.refresh();
          }}
        />
      ) : null}

      {/* Phone: one primary action, pinned */}
      {canEdit && !locked ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-bg/95 px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
          <ButtonLink href={importHref} block>
            Import register
          </ButtonLink>
        </div>
      ) : null}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-bg p-5">
      <p className="vx-caption-medium text-muted">{label}</p>
      <p className="truncate vx-heading-lg text-fg tabular">{value}</p>
      <p className="truncate vx-caption text-muted">{note}</p>
    </div>
  );
}

function VoterStatus({ v }: { v: RegisterVoter }) {
  const [cls, dot, text] = v.voted
    ? ["bg-success-bg text-success-fg", "bg-success-fg", `Voted ${v.voted}`]
    : v.blocked
      ? ["bg-subtle text-muted", "bg-faint", "Blocked"]
      : ["bg-info-bg text-info-fg", "bg-info-fg", "Not yet"];
  return (
    <span title={v.blocked && v.blockedReason ? v.blockedReason : undefined} className={cx("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-caption-medium whitespace-nowrap", cls)}>
      <span aria-hidden className={cx("size-1.5 rounded-full", dot)} />
      {text}
    </span>
  );
}

function RowMenu({ v, locked, onPick }: { v: RegisterVoter; locked: boolean; onPick: (kind: "edit" | "block" | "delete") => void }) {
  const [open, setOpen] = useState(false);
  const items: { kind: "edit" | "block" | "delete"; label: string; danger?: boolean }[] = [
    ...(!locked ? [{ kind: "edit" as const, label: "Edit" }] : []),
    ...(!v.voted ? [{ kind: "block" as const, label: v.blocked ? "Unblock" : "Block" }] : []),
    ...(!locked ? [{ kind: "delete" as const, label: "Remove", danger: true }] : []),
  ];
  if (!items.length) return <span className="inline-block size-10" />;
  return (
    <div className="relative">
      <button type="button" aria-label={`Actions for ${v.name}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} className="vx-press grid size-10 place-items-center rounded-sm text-muted hover:bg-subtle hover:text-fg">
        <Icon name="more" size={20} />
      </button>
      {open ? (
        <>
          <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-30 cursor-default" onClick={() => setOpen(false)} />
          <div role="menu" className="vx-anim-pop absolute top-11 right-0 z-40 flex min-w-[160px] flex-col rounded-md border border-border bg-bg p-1 shadow-[0_8px_24px_rgb(0_0_0/0.12)]">
            {items.map((it) => (
              <button
                key={it.kind}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onPick(it.kind);
                }}
                className={cx("flex h-10 items-center rounded-sm px-3 text-left vx-body-md-medium hover:bg-subtle", it.danger ? "text-danger-fg" : "text-fg")}
              >
                {it.label}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function VoterDialog({
  eventId,
  labels,
  voter,
  onClose,
  onDone,
}: {
  eventId: string;
  labels: Props["settings"];
  voter: RegisterVoter | null;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [f, setF] = useState({ memberId: voter?.memberId ?? "", name: voter?.name ?? "", group: voter?.group ?? "", email: voter?.email ?? "", phone: voter?.phone ?? "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const emailBad = f.email.trim() !== "" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim());
  const phone = f.phone.trim() ? normalisePhone(f.phone) : null;

  return (
    <Modal
      title={voter ? "Edit voter" : "Add a voter"}
      description="They get their code by email, so add an email address."
      onClose={onClose}
      actions={
        <Button
          block
          data-primary
          busy={pending}
          disabled={!f.memberId.trim() || emailBad || (f.phone.trim() !== "" && !phone)}
          onClick={() =>
            start(async () => {
              const row = { member_id: f.memberId, name: f.name, group_name: f.group || null, email: f.email.trim() || null, phone };
              const r = voter ? await updateVoter(eventId, voter.id, row) : await addVoter(eventId, row);
              if (r.error) setError(r.error);
              else onDone(voter ? "Voter saved" : "Voter added");
            })
          }
        >
          {voter ? "Save" : "Add voter"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField label={labels.label} value={f.memberId} onChange={set("memberId")} valueSize="md" autoFocus maxLength={40} required />
        <TextField label="Name" value={f.name} onChange={set("name")} valueSize="md" maxLength={80} />
        <TextField label={labels.groupLabel ?? "Group (optional)"} value={f.group} onChange={set("group")} valueSize="md" maxLength={60} />
        <TextField label="Email" type="email" value={f.email} onChange={set("email")} valueSize="md" error={emailBad ? "Enter a full email address" : undefined} />
        <TextField label="Phone (optional)" type="tel" value={f.phone} onChange={set("phone")} valueSize="md" error={f.phone.trim() && !phone ? "Enter a full phone number" : undefined} />
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

function BlockDialog({ eventId, voter, needReason, onClose, onDone }: { eventId: string; voter: RegisterVoter; needReason: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const blocking = !voter.blocked;
  return (
    <Modal
      role="alertdialog"
      title={blocking ? `Block ${voter.name}?` : `Unblock ${voter.name}?`}
      description={blocking ? "They will not be able to get a code or vote. You can unblock them later." : "They will be able to get a code and vote."}
      onClose={onClose}
      actions={
        <Button
          block
          data-primary
          busy={pending}
          disabled={needReason && reason.trim().length < 3}
          onClick={() =>
            start(async () => {
              const r = await setBlocked(eventId, voter.id, blocking, reason);
              if (r.error) setError(r.error);
              else onDone(blocking ? `${voter.name} is blocked` : `${voter.name} can vote`);
            })
          }
        >
          {blocking ? "Block" : "Unblock"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField label={needReason ? "Reason" : "Reason (optional)"} value={reason} onChange={(e) => setReason(e.target.value)} valueSize="md" maxLength={200} helper={needReason ? "Voting is open, so the reason is logged in Activity and the audit report." : undefined} autoFocus />
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

function DeleteDialog({ eventId, voter, onClose, onDone }: { eventId: string; voter: RegisterVoter; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Modal
      role="alertdialog"
      title={`Remove ${voter.name}?`}
      description={`${voter.memberId} will not be able to vote. You can add them again before voting opens.`}
      onClose={onClose}
      actions={
        <Button
          block
          data-primary
          busy={pending}
          onClick={() =>
            start(async () => {
              const r = await removeVoters(eventId, [voter.id]);
              if (r.error) setError(r.error);
              else onDone();
            })
          }
        >
          Remove
        </Button>
      }
    >
      {error ? <Toast type="error" message={error} /> : null}
    </Modal>
  );
}

function SettingsDialog({ eventId, settings, onClose, onDone }: { eventId: string; settings: Props["settings"]; onClose: () => void; onDone: () => void }) {
  const [label, setLabel] = useState(settings.label);
  const [group, setGroup] = useState(settings.groupLabel ?? "");
  const [skip, setSkip] = useState(settings.allowSkip);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Modal
      title="Register and ballot"
      onClose={onClose}
      actions={
        <Button
          block
          data-primary
          busy={pending}
          onClick={() =>
            start(async () => {
              const r = await saveRegisterSettings(eventId, { label, groupLabel: group || null, allowSkip: skip });
              if (r.error) setError(r.error);
              else onDone();
            })
          }
        >
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField label="What voters enter" value={label} onChange={(e) => setLabel(e.target.value)} valueSize="md" maxLength={30} helper='Shown on the ballot, e.g. "Student ID" or "Member number".' />
        <TextField label="Group column (optional)" value={group} onChange={(e) => setGroup(e.target.value)} valueSize="md" maxLength={30} helper='For turnout by group, e.g. "College".' />
        <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-4">
          <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} className="mt-0.5 size-5 accent-[var(--vx-color-primary)]" />
          <span className="flex flex-col gap-0.5">
            <span className="vx-body-md-strong text-fg">Voters can skip a position</span>
            <span className="vx-caption text-muted">Skipped positions count as no choice.</span>
          </span>
        </label>
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

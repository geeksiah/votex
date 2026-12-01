"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Checkbox } from "@/app/events/[id]/categories/categories-view";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";
import type { MemberRole } from "@/lib/organiser";
import { createClient } from "@/lib/supabase/client";
import { CopyLinkButton, InviteDialog, InvitedDialog, RemoveDialog, ROLE_LABEL, RoleDialog } from "./team-dialogs";

// O18 · Team & roles, with "Pattern · Bulk select".
// Desktop: one table (people, then invites) with checkboxes; the toolbar turns into a dark action bar.
// Tablet: the same table without checkboxes; each row has its own actions.
// Phone: a list; tap a row for its actions, press and hold (or tap Select) to select, act from the bottom bar.
// Owners and admins change the team. Admins never touch owners. Nobody acts on themselves here.

export type TeamMember = { userId: string; email: string; role: MemberRole; joined: string };
export type TeamInvite = { id: string; email: string; role: MemberRole; invited: string };

type Row = ({ kind: "member" } & TeamMember) | ({ kind: "invite" } & TeamInvite);
const keyOf = (r: Row) => (r.kind === "member" ? `m:${r.userId}` : `i:${r.id}`);

type Dialog =
  | { kind: "invite" }
  | { kind: "invited"; email: string; role: MemberRole }
  | { kind: "role"; rows: Row[] }
  | { kind: "remove"; rows: Row[] }
  | { kind: "row"; row: Row };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function problem(e: { code?: string; message?: string } | null): string {
  if (!e) return "That did not work. Try again.";
  if (e.message?.includes("Already on your team")) return "This person is already on your team";
  if (e.code === "23505") return "This email already has an invite";
  if (e.message?.includes("at least one owner")) return "Your team needs at least one owner";
  if (e.code === "42501") return "You cannot do that. Ask an owner.";
  return "That did not work. Try again.";
}

export function TeamView({
  tenantId,
  me,
  members,
  invites,
  signInUrl,
}: {
  tenantId: string;
  me: { id: string; role: MemberRole };
  members: TeamMember[];
  invites: TeamInvite[];
  signInUrl: string;
}) {
  const router = useRouter();
  const canManage = me.role === "owner" || me.role === "admin";
  const isOwner = me.role === "owner";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressed = useRef(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const rows: Row[] = [...members.map((m) => ({ kind: "member" as const, ...m })), ...invites.map((i) => ({ kind: "invite" as const, ...i }))];
  // Who this person may act on: never themselves, and admins never on owners.
  const actionable = (r: Row) => canManage && !(r.kind === "member" && r.userId === me.id) && (isOwner || r.role !== "owner");
  const selectable = rows.filter(actionable);
  const picked = rows.filter((r) => selected.has(keyOf(r)));
  const selecting = selected.size > 0 || selectMode;
  const allOn = selectable.length > 0 && selectable.every((r) => selected.has(keyOf(r)));

  const toggle = (k: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const clear = () => {
    setSelected(new Set());
    setSelectMode(false);
  };

  async function invite(email: string, role: MemberRole) {
    const supabase = createClient();
    if (!supabase) return "That did not work. Try again.";
    const { error } = await supabase.from("tenant_invites").insert({ tenant_id: tenantId, email, role });
    if (error) return problem(error);
    setDialog({ kind: "invited", email, role });
    router.refresh();
    return undefined;
  }

  async function changeRole(target: Row[], role: MemberRole) {
    const supabase = createClient();
    const ids = target.filter((r) => r.kind === "member").map((r) => (r as TeamMember).userId);
    if (!supabase || ids.length === 0) return;
    const { data, error } = await supabase.from("tenant_members").update({ role }).eq("tenant_id", tenantId).in("user_id", ids).select("user_id");
    setDialog(null);
    if (error || !data?.length) return setToast({ text: problem(error), error: true });
    setToast({ text: ids.length === 1 ? `Role changed to ${ROLE_LABEL[role]}` : `${plural(data.length, "person", "people")} changed to ${ROLE_LABEL[role]}` });
    clear();
    router.refresh();
  }

  async function remove(target: Row[]) {
    const supabase = createClient();
    if (!supabase) return;
    const people = target.filter((r) => r.kind === "member").map((r) => (r as TeamMember).userId);
    const inviteIds = target.filter((r) => r.kind === "invite").map((r) => (r as TeamInvite).id);
    let removed = 0;
    let revoked = 0;
    let failure: { code?: string; message?: string } | null = null;
    if (people.length) {
      const { data, error } = await supabase.from("tenant_members").delete().eq("tenant_id", tenantId).in("user_id", people).select("user_id");
      if (error) failure = error;
      removed = data?.length ?? 0;
    }
    if (inviteIds.length) {
      const { data, error } = await supabase.from("tenant_invites").update({ revoked_at: new Date().toISOString() }).in("id", inviteIds).select("id");
      if (error) failure = error;
      revoked = data?.length ?? 0;
    }
    setDialog(null);
    if (failure || removed + revoked === 0) setToast({ text: problem(failure), error: true });
    else
      setToast({
        text: [removed ? `Removed ${plural(removed, "person", "people")}` : "", revoked ? `Revoked ${plural(revoked, "invite", "invites")}` : ""].filter(Boolean).join(" · "),
      });
    clear();
    router.refresh();
  }

  function startPress(r: Row) {
    pressed.current = false;
    if (!actionable(r)) return;
    press.current = setTimeout(() => {
      pressed.current = true;
      setSelectMode(true);
      toggle(keyOf(r));
      press.current = null;
    }, 500);
  }
  const endPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };

  const removeTitle = (target: Row[]) => {
    const people = target.filter((r) => r.kind === "member");
    const inv = target.filter((r) => r.kind === "invite");
    if (target.length === 1) return people.length ? `Remove ${target[0]!.email}?` : `Revoke invite for ${target[0]!.email}?`;
    if (!inv.length) return `Remove ${plural(people.length, "person", "people")}?`;
    if (!people.length) return `Revoke ${plural(inv.length, "invite", "invites")}?`;
    return `Remove ${plural(people.length, "person", "people")} and ${plural(inv.length, "invite", "invites")}?`;
  };
  const pickedMembers = picked.filter((r) => r.kind === "member");

  const bulk = [
    { key: "role", label: "Change role", icon: "users" as const, disabled: pickedMembers.length === 0, run: () => setDialog({ kind: "role", rows: picked }) },
    { key: "remove", label: "Remove", icon: "trash" as const, disabled: picked.length === 0, run: () => setDialog({ kind: "remove", rows: picked }) },
  ];

  const summary = [plural(members.length, "person", "people"), invites.length ? plural(invites.length, "invite", "invites") : ""].filter(Boolean).join(" · ");

  return (
    <div className="vx-anim-rise flex flex-1 flex-col gap-4 px-5 pt-5 pb-[120px] md:gap-5 md:px-6 md:pt-7 md:pb-10 lg:gap-6 lg:px-7 lg:pt-8 xl:px-10">
      {/* Phone select bar replaces the header while selecting */}
      {selecting ? (
        <div className="-mx-5 -mt-5 flex h-14 items-center gap-3.5 bg-bg px-5 lg:hidden">
          <button type="button" aria-label="Stop selecting" onClick={clear} className="-ml-2 grid size-10 place-items-center rounded-sm text-fg hover:bg-subtle">
            <Icon name="close" />
          </button>
          <span className="flex-1 vx-body-lg-strong text-fg">{selected.size} selected</span>
          <button type="button" onClick={() => setSelected(new Set(selectable.map(keyOf)))} className="vx-body-md-medium text-fg underline-offset-4 hover:underline">
            Select all
          </button>
        </div>
      ) : null}

      <div className={cx("flex items-center gap-3", selecting && "max-lg:hidden")}>
        <div className="flex flex-1 flex-col gap-1">
          <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.015em] text-fg md:vx-heading-xl">Team</h1>
          <p className="vx-body-md text-muted">{summary}</p>
        </div>
        {canManage && selectable.length > 0 ? (
          <button type="button" onClick={() => setSelectMode(true)} className="vx-body-md-medium text-fg underline-offset-4 hover:underline lg:hidden">
            Select
          </button>
        ) : null}
        {canManage ? (
          <>
            <Button size="md" onClick={() => setDialog({ kind: "invite" })} className="max-md:hidden">
              Invite
            </Button>
            <button type="button" aria-label="Invite" onClick={() => setDialog({ kind: "invite" })} className="grid size-10 place-items-center rounded-full bg-primary text-on-primary md:hidden">
              <Icon name="plus" size={20} />
            </button>
          </>
        ) : null}
      </div>

      {!canManage ? (
        <p className="flex items-center gap-2.5 rounded-md bg-bg px-4 py-3 vx-body-md text-muted">
          <Icon name="lock" size={18} className="shrink-0" />
          Only owners and admins can change the team.
        </p>
      ) : null}

      {/* Desktop action bar while rows are selected */}
      {selected.size > 0 ? (
        <div className="hidden h-[58px] items-center gap-2 rounded-md bg-primary py-2.5 pr-3 pl-4 text-on-primary lg:flex">
          <span className="vx-body-md-strong">{selected.size} selected</span>
          {selected.size < selectable.length ? (
            <button type="button" onClick={() => setSelected(new Set(selectable.map(keyOf)))} className="ml-2 vx-body-md-medium underline-offset-4 hover:underline">
              Select all {selectable.length}
            </button>
          ) : null}
          <span className="flex-1" />
          <button type="button" disabled={bulk[0]!.disabled} onClick={bulk[0]!.run} className="h-[38px] rounded-sm bg-white/12 px-3 vx-body-md-medium hover:bg-white/20 disabled:opacity-40">
            Change role
          </button>
          <button type="button" onClick={bulk[1]!.run} className="h-[38px] rounded-sm bg-danger-bg px-3 vx-body-md-medium text-danger-fg">
            Remove
          </button>
          <button type="button" aria-label="Clear selection" onClick={clear} className="grid size-9 place-items-center rounded-sm hover:bg-white/12">
            <Icon name="close" size={20} />
          </button>
        </div>
      ) : null}

      {/* Tablet and desktop table */}
      <div className="hidden rounded-md border border-border bg-bg p-2 md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Team members and invites</caption>
          <thead>
            <tr className="border-b border-border">
              {canManage ? (
                <th className="hidden w-11 py-2.5 pl-3 lg:table-cell">
                  {selectable.length > 0 ? (
                    <Checkbox
                      label="Select everyone you can change"
                      checked={allOn}
                      mixed={!allOn && selected.size > 0}
                      onChange={() => setSelected(allOn ? new Set() : new Set(selectable.map(keyOf)))}
                    />
                  ) : null}
                </th>
              ) : null}
              <Th className="pl-3">Person</Th>
              <Th>Role</Th>
              <Th className="hidden lg:table-cell">Status</Th>
              {canManage ? (
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const k = keyOf(r);
              const on = selected.has(k);
              const can = actionable(r);
              const firstInvite = r.kind === "invite" && (i === 0 || rows[i - 1]!.kind === "member");
              return (
                <FragmentRow key={k} heading={firstInvite ? `Waiting to sign in · ${invites.length}` : null} cols={canManage ? 5 : 3}>
                  <tr className={cx("border-b border-border last:border-0", on && "bg-subtle")}>
                    {canManage ? (
                      <td className="hidden py-3 pl-3 lg:table-cell">{can ? <Checkbox label={`Select ${r.email}`} checked={on} onChange={() => toggle(k)} /> : null}</td>
                    ) : null}
                    <td className="py-3 pr-4 pl-3">
                      <Person row={r} you={r.kind === "member" && r.userId === me.id} />
                    </td>
                    <td className="py-3 pr-4 vx-body-md text-fg">{ROLE_LABEL[r.role]}</td>
                    <td className="hidden py-3 pr-4 lg:table-cell">
                      <StatusCell row={r} />
                    </td>
                    {canManage ? (
                      <td className="py-3 pr-2 text-right whitespace-nowrap">
                        {can ? (
                          r.kind === "member" ? (
                            <>
                              <RowAction onClick={() => setDialog({ kind: "role", rows: [r] })}>Change role</RowAction>
                              <RowAction danger onClick={() => setDialog({ kind: "remove", rows: [r] })}>
                                Remove
                              </RowAction>
                            </>
                          ) : (
                            <>
                              <CopyLinkInline url={signInUrl} />
                              <RowAction danger onClick={() => setDialog({ kind: "remove", rows: [r] })}>
                                Revoke
                              </RowAction>
                            </>
                          )
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                </FragmentRow>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Phone list */}
      <div className="-mx-5 flex flex-col bg-bg md:hidden">
        {rows.map((r, i) => {
          const k = keyOf(r);
          const on = selected.has(k);
          const can = actionable(r);
          const firstInvite = r.kind === "invite" && (i === 0 || rows[i - 1]!.kind === "member");
          return (
            <div key={k} className="flex flex-col">
              {firstInvite ? <p className="bg-subtle px-5 pt-6 pb-2 vx-caption-strong text-muted">Waiting to sign in · {invites.length}</p> : null}
              <button
                type="button"
                aria-pressed={selecting && can ? on : undefined}
                onPointerDown={() => startPress(r)}
                onPointerUp={endPress}
                onPointerLeave={endPress}
                onContextMenu={(e) => can && e.preventDefault()}
                onClick={() => {
                  if (pressed.current) return void (pressed.current = false);
                  if (!can) return;
                  if (selecting) return toggle(k);
                  setDialog({ kind: "row", row: r });
                }}
                className={cx("flex min-h-[76px] items-center gap-3 border-b border-border px-5 py-3 text-left select-none", on && "bg-subtle", !can && "cursor-default")}
              >
                {selecting && can ? <SelectDot on={on} /> : null}
                <Person row={r} you={r.kind === "member" && r.userId === me.id} detail={`${ROLE_LABEL[r.role]} · ${r.kind === "member" ? r.joined : r.invited}`} />
                {!selecting && can ? <Icon name="chevron-right" size={20} className="shrink-0 text-faint" /> : null}
              </button>
            </div>
          );
        })}
      </div>

      {/* Phone bottom actions while selecting */}
      {selecting ? (
        <div className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-bg px-3 pt-2.5 pb-[max(30px,env(safe-area-inset-bottom))] lg:hidden">
          <button type="button" disabled={bulk[0]!.disabled} onClick={bulk[0]!.run} className="flex flex-1 flex-col items-center gap-1 py-1.5 vx-caption-medium text-fg disabled:opacity-40">
            <Icon name="users" size={22} />
            Change role
          </button>
          <button type="button" disabled={bulk[1]!.disabled} onClick={bulk[1]!.run} className="flex flex-1 flex-col items-center gap-1 py-1.5 vx-caption-medium text-danger-fg disabled:opacity-40">
            <Icon name="trash" size={22} />
            Remove
          </button>
        </div>
      ) : null}

      {toast ? (
        <div
          role={toast.error ? "alert" : "status"}
          className="fixed inset-x-5 bottom-28 z-40 flex items-center gap-3 rounded-md bg-primary px-4 py-3 text-on-primary shadow-[0_8px_24px_rgba(0,0,0,0.1)] md:inset-x-auto md:right-8 md:bottom-8 md:min-w-[360px]"
        >
          {toast.error ? <Icon name="alert" size={20} className="shrink-0" /> : <Icon name="check" size={20} className="shrink-0" />}
          <span className="flex-1 vx-body-md-medium">{toast.text}</span>
          <button type="button" aria-label="Close" onClick={() => setToast(null)} className="grid size-8 place-items-center rounded-sm hover:bg-white/12">
            <Icon name="close" size={18} />
          </button>
        </div>
      ) : null}

      {dialog?.kind === "invite" ? <InviteDialog canGrantOwner={isOwner} onCancel={() => setDialog(null)} onInvite={invite} /> : null}
      {dialog?.kind === "invited" ? <InvitedDialog email={dialog.email} role={dialog.role} signInUrl={signInUrl} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "role" ? (
        <RoleDialog
          who={dialog.rows.length === 1 ? dialog.rows[0]!.email : `For ${plural(dialog.rows.filter((r) => r.kind === "member").length, "person", "people")}`}
          current={new Set(dialog.rows.filter((r) => r.kind === "member").map((r) => r.role)).size === 1 ? dialog.rows.find((r) => r.kind === "member")!.role : null}
          canGrantOwner={isOwner}
          note={dialog.rows.some((r) => r.kind === "invite") ? "Invites keep their role." : undefined}
          onCancel={() => setDialog(null)}
          onSave={(role) => changeRole(dialog.rows, role)}
        />
      ) : null}
      {dialog?.kind === "remove" ? (
        <RemoveDialog
          title={removeTitle(dialog.rows)}
          people={dialog.rows.filter((r) => r.kind === "member").map((r) => r.email)}
          invites={dialog.rows.filter((r) => r.kind === "invite").map((r) => r.email)}
          onCancel={() => setDialog(null)}
          onConfirm={() => remove(dialog.rows)}
        />
      ) : null}
      {dialog?.kind === "row" ? <RowSheet row={dialog.row} signInUrl={signInUrl} onClose={() => setDialog(null)} onPick={setDialog} /> : null}
    </div>
  );
}

// Phone: what you can do with one person or invite.
function RowSheet({ row, signInUrl, onClose, onPick }: { row: Row; signInUrl: string; onClose: () => void; onPick: (d: Dialog) => void }) {
  return (
    <Modal
      title={row.email}
      description={`${ROLE_LABEL[row.role]} · ${row.kind === "member" ? row.joined : row.invited}`}
      onClose={onClose}
      actions={
        row.kind === "member" ? (
          <>
            <Button block data-primary onClick={() => onPick({ kind: "role", rows: [row] })}>
              Change role
            </Button>
            <Button variant="quiet" block className="text-danger-fg" onClick={() => onPick({ kind: "remove", rows: [row] })}>
              Remove from team
            </Button>
          </>
        ) : (
          <>
            <CopyLinkButton url={signInUrl} primary />
            <Button variant="quiet" block className="text-danger-fg" onClick={() => onPick({ kind: "remove", rows: [row] })}>
              Revoke invite
            </Button>
          </>
        )
      }
    />
  );
}

function Person({ row, you, detail }: { row: Row; you: boolean; detail?: string }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <span
        aria-hidden
        className={cx(
          "grid size-10 shrink-0 place-items-center rounded-full vx-body-md-strong",
          row.kind === "invite" ? "border border-dashed border-border-strong text-muted" : "bg-subtle text-fg",
        )}
      >
        {row.kind === "invite" ? <Icon name="mail" size={18} /> : (row.email[0] ?? "").toUpperCase()}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate vx-body-md-strong text-fg">{row.email}</span>
          {you ? <span className="shrink-0 rounded-[6px] bg-subtle px-2 py-0.5 vx-caption-medium text-fg">You</span> : null}
        </span>
        {detail ? <span className="truncate vx-caption text-muted">{detail}</span> : null}
      </span>
    </span>
  );
}

function StatusCell({ row }: { row: Row }) {
  if (row.kind === "member") return <span className="vx-body-md text-muted">{row.joined}</span>;
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-sm bg-warning-bg px-2 vx-caption-medium text-warning-fg">
      <span aria-hidden className="size-1.5 rounded-full bg-warning-fg" />
      {row.invited}
    </span>
  );
}

function RowAction({ children, onClick, danger = false }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cx("h-9 rounded-sm px-3 vx-body-md-medium hover:bg-subtle", danger ? "text-danger-fg" : "text-fg")}>
      {children}
    </button>
  );
}

function CopyLinkInline({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
      className="h-9 rounded-sm px-3 vx-body-md-medium text-fg hover:bg-subtle"
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
    </button>
  );
}

function FragmentRow({ heading, cols, children }: { heading: string | null; cols: number; children: React.ReactNode }) {
  return (
    <>
      {heading ? (
        <tr>
          <th colSpan={cols} scope="colgroup" className="px-3 pt-5 pb-2 vx-caption-strong text-muted">
            {heading}
          </th>
        </tr>
      ) : null}
      {children}
    </>
  );
}

function Th({ children, className }: { children: React.ReactNode; className?: string }) {
  return <th className={cx("py-2.5 pr-4 vx-caption-medium font-medium text-muted", className)}>{children}</th>;
}

function SelectDot({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cx("grid size-6 shrink-0 place-items-center rounded-full", on ? "bg-primary text-on-primary" : "border border-border-strong")}>
      {on ? <Icon name="check" size={14} /> : null}
    </span>
  );
}

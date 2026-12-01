"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceCard, Modal } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/text-field";
import type { MemberRole } from "@/lib/organiser";

// O18 · Team dialogs: invite, invite added, change role, remove.

// Same words as roleLabel in lib/organiser (server-only there).
export const ROLE_LABEL: Record<MemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  finance: "Finance",
  viewer: "Viewer",
  judge_coordinator: "Judge coordinator",
};

export const ROLE_DETAIL: Record<MemberRole, string> = {
  owner: "Everything, including money and the team",
  admin: "Events, contestants, voting and the team. Not money settings",
  finance: "Payments, payouts and reports",
  viewer: "Sees everything, changes nothing",
  judge_coordinator: "Manages judges",
};

const ORDER: MemberRole[] = ["owner", "admin", "finance", "viewer", "judge_coordinator"];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function RoleChoices({ value, onChange, canGrantOwner }: { value: MemberRole; onChange: (r: MemberRole) => void; canGrantOwner: boolean }) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2.5 vx-body-md-medium text-fg">Role</legend>
      {ORDER.filter((r) => r !== "owner" || canGrantOwner).map((r) => (
        <ChoiceCard key={r} name="role" value={r} checked={value === r} onChange={(v) => onChange(v as MemberRole)} label={ROLE_LABEL[r]} detail={ROLE_DETAIL[r]} />
      ))}
    </fieldset>
  );
}

export function InviteDialog({
  canGrantOwner,
  onCancel,
  onInvite,
}: {
  canGrantOwner: boolean;
  onCancel: () => void;
  onInvite: (email: string, role: MemberRole) => Promise<string | undefined>;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("viewer");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const clean = email.trim().toLowerCase();
    if (!EMAIL.test(clean)) return setError("Enter an email, like ama@akomaevents.com");
    setBusy(true);
    const problem = await onInvite(clean, role);
    setBusy(false);
    if (problem) setError(problem);
  }

  return (
    <Modal
      title="Invite to your team"
      description="They sign in with this email to join."
      onClose={onCancel}
      wide
      actions={
        <>
          <Button type="submit" form="invite-form" busy={busy} block className="lg:w-auto" data-primary>
            Invite
          </Button>
          <Button variant="quiet" onClick={onCancel} block className="lg:w-auto">
            Cancel
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
        <TextField
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoFocus
          maxLength={254}
          placeholder="ama@akomaevents.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(undefined);
          }}
          error={error}
        />
        <RoleChoices value={role} onChange={setRole} canGrantOwner={canGrantOwner} />
      </form>
    </Modal>
  );
}

export function InvitedDialog({ email, role, signInUrl, onClose }: { email: string; role: MemberRole; signInUrl: string; onClose: () => void }) {
  return (
    <Modal
      title="Invite added"
      description={
        <>
          Ask them to sign in at <span className="vx-body-md-strong text-fg">{signInUrl.replace(/^https?:\/\//, "")}</span> with{" "}
          <span className="vx-body-md-strong text-fg">{email}</span>. They join as {ROLE_LABEL[role]}.
        </>
      }
      onClose={onClose}
      actions={
        <>
          <CopyLinkButton url={signInUrl} primary />
          <Button variant="quiet" onClick={onClose} block className="lg:w-auto">
            Done
          </Button>
        </>
      }
    />
  );
}

export function CopyLinkButton({ url, primary = false }: { url: string; primary?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant={primary ? "primary" : "secondary"}
      block
      className="lg:w-auto"
      data-primary={primary || undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
    </Button>
  );
}

export function RoleDialog({
  who,
  current,
  canGrantOwner,
  note,
  onCancel,
  onSave,
}: {
  who: string;
  current: MemberRole | null;
  canGrantOwner: boolean;
  note?: string;
  onCancel: () => void;
  onSave: (role: MemberRole) => Promise<void>;
}) {
  const [role, setRole] = useState<MemberRole>(current ?? "viewer");
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Change role"
      description={note ? `${who}. ${note}` : who}
      onClose={onCancel}
      wide
      actions={
        <>
          <Button
            busy={busy}
            disabled={role === current}
            block
            className="lg:w-auto"
            data-primary
            onClick={async () => {
              setBusy(true);
              await onSave(role);
              setBusy(false);
            }}
          >
            Save role
          </Button>
          <Button variant="quiet" onClick={onCancel} block className="lg:w-auto">
            Cancel
          </Button>
        </>
      }
    >
      <RoleChoices value={role} onChange={setRole} canGrantOwner={canGrantOwner} />
    </Modal>
  );
}

export function RemoveDialog({
  title,
  people,
  invites,
  onCancel,
  onConfirm,
}: {
  title: string;
  people: string[];
  invites: string[];
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const names = [...people, ...invites];
  const shown = names.slice(0, 5);
  const line = [
    people.length ? "They lose access to your events straight away." : "",
    invites.length ? `${invites.length === 1 ? "The invite stops" : "The invites stop"} working.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Modal
      role="alertdialog"
      title={title}
      description={line}
      onClose={onCancel}
      actions={
        <>
          <Button
            data-primary
            busy={busy}
            block
            className="bg-danger-fg lg:w-auto"
            onClick={async () => {
              setBusy(true);
              await onConfirm();
              setBusy(false);
            }}
          >
            {people.length ? "Remove" : invites.length === 1 ? "Revoke invite" : "Revoke invites"}
          </Button>
          <Button variant="quiet" onClick={onCancel} block className="lg:w-auto">
            Cancel
          </Button>
        </>
      }
    >
      {names.length > 1 ? (
        <ul className="flex flex-col gap-1.5 rounded-md bg-subtle px-4 py-3">
          {shown.map((n) => (
            <li key={n} className="truncate vx-body-md text-fg">
              {n}
            </li>
          ))}
          {names.length > shown.length ? <li className="vx-body-md text-muted">and {names.length - shown.length} more</li> : null}
        </ul>
      ) : null}
    </Modal>
  );
}

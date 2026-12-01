"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SelectField } from "@/app/events/wizard/wizard-fields";
import { PageHeadClient } from "@/components/platform/page-head";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import type { StaffRole } from "@/lib/platform";
import { inviteStaff, removeStaff } from "../actions";

type Person = { userId: string; email: string; role: string; scope: string; seen: string; me: boolean };
const ROLES: { value: StaffRole; label: string; line: string }[] = [
  { value: "support", label: "Support", line: "Help clients: see clients and payments" },
  { value: "finance", label: "Finance", line: "Payments and client fees" },
  { value: "compliance", label: "Compliance", line: "Verification, fraud review and suspending clients" },
  { value: "operations", label: "Operations", line: "Clients and events" },
  { value: "owner", label: "Owner", line: "Everything, including settings and staff" },
];

export function StaffView({ people, invites }: { people: Person[]; invites: { email: string; role: string; scope: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("support");
  const [scope, setScope] = useState("All countries");
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const remove = (t: { userId?: string; email?: string }) =>
    start(async () => {
      const r = await removeStaff(t);
      if (r.error) setMsg({ type: "error", text: r.error });
      else router.refresh();
    });

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-16 md:gap-6 md:px-10 md:pt-10">
      <PageHeadClient
        title="Staff"
        line={`${people.length} ${people.length === 1 ? "person" : "people"} · everyone signs in with an email code`}
        action={
          <Button size="md" onClick={() => setOpen(true)}>
            Invite staff
          </Button>
        }
      />
      {msg ? <Toast type={msg.type} message={msg.text} /> : null}
      <section className="flex flex-col overflow-x-auto rounded-lg border border-border bg-bg p-2">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-border">
              {["Person", "Role", "Scope", "Last seen", ""].map((h, i) => (
                <th key={i} scope="col" className="px-3 py-3 vx-caption-medium font-medium text-muted">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.userId} className="border-b border-border last:border-0">
                <td className="px-3 py-3 vx-body-md-strong text-fg">
                  {p.email}
                  {p.me ? <span className="vx-caption text-muted"> · you</span> : null}
                </td>
                <td className="px-3 py-3">
                  <span className="rounded-sm bg-subtle px-2 py-1 vx-caption-medium text-fg">{p.role}</span>
                </td>
                <td className="px-3 py-3 vx-body-md text-fg">{p.scope}</td>
                <td className="px-3 py-3 vx-body-md text-muted">{p.seen}</td>
                <td className="px-3 py-3 text-right">
                  {!p.me ? (
                    <button type="button" disabled={pending} onClick={() => remove({ userId: p.userId })} className="vx-caption-medium text-danger-fg hover:underline">
                      Remove
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
            {invites.map((i) => (
              <tr key={i.email} className="border-b border-border last:border-0">
                <td className="px-3 py-3 vx-body-md text-fg">{i.email}</td>
                <td className="px-3 py-3">
                  <span className="rounded-sm bg-subtle px-2 py-1 vx-caption-medium text-fg">{i.role}</span>
                </td>
                <td className="px-3 py-3 vx-body-md text-fg">{i.scope}</td>
                <td className="px-3 py-3 vx-body-md text-muted">Invited</td>
                <td className="px-3 py-3 text-right">
                  <button type="button" disabled={pending} onClick={() => remove({ email: i.email })} className="vx-caption-medium text-danger-fg hover:underline">
                    Cancel
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="flex flex-col rounded-lg border border-border bg-bg px-5 pt-5 pb-2 md:px-6">
        <h2 className="pb-2 vx-body-lg-strong text-fg">Roles</h2>
        {ROLES.map((r) => (
          <div key={r.value} className="flex flex-col gap-0.5 border-b border-border py-3 last:border-0">
            <span className="vx-body-md-strong text-fg">{r.label}</span>
            <span className="vx-caption text-muted">{r.line}</span>
          </div>
        ))}
      </section>
      {open ? (
        <Modal
          title="Invite staff"
          description="They get an email and join when they sign in with that address."
          onClose={() => setOpen(false)}
          actions={
            <Button
              data-primary
              block
              busy={pending}
              onClick={() =>
                start(async () => {
                  const r = await inviteStaff(email, role, scope);
                  if (r.error) setMsg({ type: "error", text: r.error });
                  else {
                    setOpen(false);
                    setEmail("");
                    setMsg({ type: "success", text: "Invite sent" });
                    router.refresh();
                  }
                })
              }
            >
              Send invite
            </Button>
          }
        >
          <div className="flex flex-col gap-4">
            <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} valueSize="md" autoFocus autoCapitalize="none" />
            <SelectField label="Role" value={role} options={ROLES.map((r) => ({ value: r.value, label: `${r.label} · ${r.line}` }))} onChange={(v) => setRole(v as StaffRole)} />
            <TextField label="Scope" value={scope} onChange={(e) => setScope(e.target.value)} valueSize="md" helper="For your records, like Ghana or All countries" />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

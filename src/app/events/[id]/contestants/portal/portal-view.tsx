"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Toggle } from "@/app/events/wizard/wizard-fields";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { inviteContestants, savePortalSetting, type PortalKey } from "./actions";

type Props = {
  eventId: string;
  status: string;
  settings: Record<PortalKey, boolean>;
  counts: { total: number; withEmail: number; invited: number };
  previewSrc: string | null;
  canEdit: boolean;
};

const ROWS: { key: PortalKey; label: string; on: string; off: string }[] = [
  { key: "portal_show_votes", label: "Their own vote count", on: "Only their own, never other contestants'", off: "Off: no counts shown" },
  { key: "portal_show_rank", label: "Their place in the category", on: 'Shown as "2nd of 8"', off: "Off: no rank shown" },
  { key: "portal_share_cards", label: "Share cards", on: "Ready-made images for WhatsApp, Instagram and X", off: "Off: link and code only" },
  { key: "portal_show_ussd", label: "Their USSD shortcut", on: "Shown once USSD voting is switched on", off: "Off: not shown" },
];

export function PortalView({ eventId, status, settings, counts, previewSrc, canEdit }: Props) {
  const router = useRouter();
  const [s, setS] = useState(settings);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const missing = counts.total - counts.withEmail;
  const notYet = counts.withEmail - counts.invited;

  const toggle = (key: PortalKey, on: boolean) => {
    setS((p) => ({ ...p, [key]: on }));
    start(async () => {
      const r = await savePortalSetting(eventId, key, on);
      if (r.error) {
        setS((p) => ({ ...p, [key]: !on }));
        setToast({ type: "error", text: r.error });
      }
    });
  };
  const invite = (onlyNew: boolean) =>
    start(async () => {
      const r = await inviteContestants(eventId, onlyNew);
      if (r.error) setToast({ type: "error", text: r.error });
      else {
        setToast({ type: r.failed ? "error" : "success", text: `${r.sent} ${r.sent === 1 ? "invite" : "invites"} sent${r.failed ? `, ${r.failed} could not be sent` : ""}.` });
        router.refresh();
      }
    });

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-28 md:gap-6 md:px-8 md:pt-8 lg:pb-12">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Link href={`/events/${eventId}/contestants`} className="mb-1 inline-flex items-center gap-1 vx-caption-medium text-muted hover:text-fg">
            <Icon name="chevron-left" size={16} />
            Contestants
          </Link>
          <h1 className="vx-heading-xl text-fg">Contestant portal</h1>
          <p className="vx-body-md text-muted">Contestants sign in with their email to get their link, code and share cards.</p>
        </div>
        {canEdit ? (
          <Button size="md" busy={pending} disabled={!counts.withEmail || status === "draft"} onClick={() => invite(notYet > 0)}>
            {notYet > 0 && counts.invited > 0 ? `Email ${notYet} new` : "Email all contestants"}
          </Button>
        ) : null}
      </div>

      {toast ? <Toast type={toast.type} message={toast.text} /> : null}

      <div className="grid gap-5 lg:grid-cols-[1fr_260px] lg:gap-12">
        <div className="flex flex-col gap-5">
          <section className="flex flex-col rounded-lg border border-border bg-bg px-5 pt-5 pb-3 md:px-6">
            <h2 className="pb-2 vx-body-lg-strong text-fg">What contestants can see</h2>
            {ROWS.map((r) => (
              <Toggle key={r.key} label={r.label} note={s[r.key] ? r.on : r.off} checked={s[r.key]} onChange={canEdit ? (v) => toggle(r.key, v) : undefined} />
            ))}
            <div className="mt-4 mb-2 flex items-start gap-3 rounded-md bg-info-bg p-4">
              <Icon name="alert" size={20} className="mt-px shrink-0 text-info-fg" />
              <div className="flex flex-col gap-0.5">
                <p className="vx-body-md-strong text-fg">Contestants never see money</p>
                <p className="vx-caption text-fg">They see votes only. Payments and settlements stay with you.</p>
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-5 md:p-6">
            <h2 className="vx-body-lg-strong text-fg">Invites</h2>
            <dl className="grid grid-cols-3 gap-4">
              {[
                [counts.total, "contestants"],
                [counts.withEmail, "have an email"],
                [counts.invited, "invited"],
              ].map(([v, l]) => (
                <div key={l} className="flex flex-col">
                  <dd className="vx-heading-md text-fg tabular">{v}</dd>
                  <dt className="vx-caption text-muted">{l}</dt>
                </div>
              ))}
            </dl>
            <p className="vx-body-md text-muted">
              {status === "draft"
                ? "Invites go out once the event is published."
                : missing > 0
                  ? `${missing} ${missing === 1 ? "contestant has" : "contestants have"} no email yet. Add it on their entry in Contestants.`
                  : "Each invite has a button that signs them in to their page. They can also sign in any time at /me with the same email."}
            </p>
          </section>
        </div>

        <aside className="flex flex-col items-center gap-3">
          <p className="vx-caption-medium text-muted">Share card preview</p>
          {previewSrc ? (
            // eslint-disable-next-line @next/next/no-img-element -- generated share card
            <img src={previewSrc} alt="Share card preview" width={1080} height={1920} className="h-auto w-[220px] rounded-xl shadow-lg" />
          ) : (
            <div className="grid h-[390px] w-[220px] place-items-center rounded-xl bg-subtle px-6 text-center vx-caption text-muted">Add a contestant to see their card</div>
          )}
        </aside>
      </div>
    </div>
  );
}

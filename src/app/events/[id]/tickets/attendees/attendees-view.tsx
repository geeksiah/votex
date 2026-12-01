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
import { refundTicketOrder } from "../actions";

// Figma O11 · Attendees: turnout bar, search by name, phone or code, who is in.

export type Attendee = { id: string; name: string; type: string; code: string; number: number; of: number; phone: string | null; email: string | null; reference: string; refunded: boolean; checkedIn: string | null };

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);

export function AttendeesView({ eventId, attendees, count, page, pageSize, query, totals, isOwner }: { eventId: string; attendees: Attendee[]; count: number; page: number; pageSize: number; query: string; totals: { paid: number; checkedIn: number }; isOwner: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(query);
  const [refund, setRefund] = useState<Attendee | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const pct = totals.paid ? Math.round((totals.checkedIn / totals.paid) * 100) : 0;

  useEffect(() => {
    if (q === query) return;
    const t = setTimeout(() => {
      const next = new URLSearchParams(sp.toString());
      if (q.trim()) next.set("q", q.trim());
      else next.delete("q");
      next.delete("page");
      router.replace(`${path}${next.size ? `?${next}` : ""}`, { scroll: false });
    }, 250);
    return () => clearTimeout(t);
  }, [q, query, path, router, sp]);

  const pageHref = (p: number) => {
    const next = new URLSearchParams(sp.toString());
    if (p) next.set("page", String(p));
    else next.delete("page");
    return `${path}?${next}`;
  };

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-28 md:px-8 md:pt-8 lg:pb-12">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Link href={`/events/${eventId}/tickets`} className="flex items-center gap-1 vx-caption-medium text-muted hover:text-fg">
            <Icon name="chevron-left" size={14} />
            Tickets
          </Link>
          <h1 className="vx-heading-xl text-fg">Attendees</h1>
          <p className="vx-body-md text-muted">
            {num(totals.checkedIn)} of {num(totals.paid)} checked in
          </p>
        </div>
        <ButtonLink href={`/events/${eventId}/check-in`} size="md" className="max-md:hidden">
          Open scanner
        </ButtonLink>
      </div>
      <span aria-hidden className="h-1.5 w-full max-w-[320px] overflow-hidden rounded-full bg-subtle">
        <span className="block h-full rounded-full bg-fg" style={{ width: `${pct}%` }} />
      </span>
      {toast ? <Toast type="success" message={toast} /> : null}

      <section className="flex flex-col gap-3 md:rounded-lg md:border md:border-border md:bg-bg md:p-3">
        <SearchField value={q} onValueChange={setQ} label="Search name, phone or ticket code" placeholder="Search name, phone or ticket code" />
        {attendees.length === 0 ? (
          <p className="px-4 py-14 text-center vx-body-md text-muted">{query ? "Nobody matches. Check the name, phone or code." : "No tickets sold yet."}</p>
        ) : (
          <>
            <table className="hidden w-full border-collapse text-left md:table">
              <thead>
                <tr className="border-b border-border">
                  {["Name", "Ticket", "Code", "Checked in", ""].map((h) => (
                    <th key={h} scope="col" className="px-3 py-2.5 vx-caption-medium font-medium text-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {attendees.map((a) => (
                  <tr key={a.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-3 vx-body-md-strong text-fg">
                      <span className="flex flex-col">
                        {a.name}
                        <span className="vx-caption font-normal text-muted">{a.phone ?? a.email}</span>
                      </span>
                    </td>
                    <td className="px-3 py-3 vx-body-md text-fg">
                      {a.type}
                      {a.of > 1 ? <span className="text-muted"> · {a.number} of {a.of}</span> : null}
                    </td>
                    <td className="px-3 py-3 vx-body-md text-fg tabular">{a.code}</td>
                    <td className="px-3 py-3">
                      <Status a={a} />
                    </td>
                    <td className="w-px px-2 py-2">
                      {isOwner && !a.refunded && !a.checkedIn ? (
                        <button type="button" onClick={() => setRefund(a)} className="vx-press rounded-sm px-2 py-1.5 vx-caption-medium text-muted hover:bg-subtle hover:text-fg">
                          Refund
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="flex flex-col md:hidden">
              {attendees.map((a) => (
                <li key={a.id} className="flex items-center gap-3 border-b border-border py-3.5">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate vx-body-md-strong text-fg">{a.name}</span>
                    <span className="truncate vx-caption text-muted">
                      {a.type} · {a.code}
                    </span>
                  </span>
                  <Status a={a} />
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
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-bg/95 px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        <ButtonLink href={`/events/${eventId}/check-in`} block>
          Open scanner
        </ButtonLink>
      </div>

      {refund ? (
        <RefundDialog
          eventId={eventId}
          a={refund}
          onClose={() => setRefund(null)}
          onDone={() => {
            setRefund(null);
            setToast(`Order ${refund.reference} refunded. Its tickets no longer work.`);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function Status({ a }: { a: Attendee }) {
  if (a.refunded) return <span className="inline-flex h-6 items-center rounded-sm bg-danger-bg px-2 vx-caption-medium text-danger-fg">Refunded</span>;
  if (!a.checkedIn) return <span className="vx-body-md text-muted">Not yet</span>;
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-sm bg-success-bg px-2 vx-caption-medium whitespace-nowrap text-success-fg">
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {a.checkedIn}
    </span>
  );
}

function RefundDialog({ eventId, a, onClose, onDone }: { eventId: string; a: Attendee; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Modal
      role="alertdialog"
      title={`Refund ${a.name}'s order?`}
      description={`Every ticket on order ${a.reference} stops working and goes back on sale. Paystack returns the money; it comes out of your next settlement.`}
      onClose={onClose}
      actions={
        <Button
          block
          data-primary
          busy={pending}
          disabled={reason.trim().length < 3}
          onClick={() =>
            start(async () => {
              const r = await refundTicketOrder(eventId, a.reference, reason);
              if (r.error) setError(r.error);
              else onDone();
            })
          }
        >
          Refund order
        </Button>
      }
    >
      <div className={cx("flex flex-col gap-4")}>
        <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} valueSize="md" maxLength={200} autoFocus helper="Logged in Activity and the audit report." />
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

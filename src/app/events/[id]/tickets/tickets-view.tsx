"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { DateField } from "@/app/events/wizard/wizard-fields";
import { Button, ButtonLink } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { formatMoney, parseMoney } from "@/lib/money";
import { isoToZoned, zonedToIso } from "@/lib/zoned-time";
import { deleteTicketType, saveShow, saveTicketType } from "./actions";

// Figma O11 · Tickets. Four numbers, ticket types with sold bars and status, add/edit in a panel.
// The show night (name, time, venue) sits under the list: every ticket and the event page use it.

export type TicketTypeRow = {
  id: string;
  name: string;
  description: string | null;
  priceMinor: number;
  quantity: number;
  sold: number;
  paid: number;
  maxPerOrder: number;
  salesOpenAt: string | null;
  salesCloseAt: string | null;
  votesIncluded: number;
  showRemaining: boolean;
  visible: boolean;
  state: "on_sale" | "sold_out" | "not_yet" | "ended" | "hidden";
  opensLabel: string | null;
};

type Show = { name: string | null; startsAt: string | null; endsAt: string | null; doorsAt: string | null; venue: string | null; address: string | null; usesEventStart: boolean };

type Props = {
  event: { id: string; type: string; currency: string; status: string; subtitle: string; payoutReady: boolean; tz: string };
  show: Show;
  types: TicketTypeRow[];
  totals: { paid: number; revenue: number; checkedIn: number; votes: number; capacity: number };
  canEdit: boolean;
};

const num = (n: number) => new Intl.NumberFormat("en-GH").format(n);

export function TicketsView({ event, show, types, totals, canEdit }: Props) {
  const router = useRouter();
  const money = (m: number) => formatMoney({ minor: m, currency: event.currency });
  const [edit, setEdit] = useState<TicketTypeRow | "new" | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const base = `/events/${event.id}`;
  const paidTypes = types.some((t) => t.priceMinor > 0);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const done = (msg: string) => {
    setEdit(null);
    setShowEdit(false);
    setToast(msg);
    router.refresh();
  };

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-28 md:gap-6 md:px-8 md:pt-8 lg:pb-12">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="vx-heading-xl text-fg">Tickets</h1>
          <p className="vx-body-md text-muted">{event.subtitle || "Set the date and venue below"}</p>
        </div>
        <div className="flex items-center gap-2">
          <ButtonLink href={`${base}/tickets/attendees`} variant="secondary" size="md">
            Attendees
          </ButtonLink>
          {canEdit ? (
            <Button size="md" onClick={() => setEdit("new")} className="max-md:hidden">
              Add ticket type
            </Button>
          ) : null}
        </div>
      </div>

      {toast ? <Toast type="success" message={toast} /> : null}
      {paidTypes && !event.payoutReady ? (
        <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
          <p className="flex-1 vx-body-md text-fg">
            <span className="vx-body-md-strong">Add your payout account to sell paid tickets.</span> Free tickets work without it.
          </p>
          <ButtonLink href={`/settings/payout?next=${encodeURIComponent(`${base}/tickets`)}`} size="md" variant="secondary">
            Add account
          </ButtonLink>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Tile label="Tickets sold" value={num(totals.paid)} note={`of ${num(totals.capacity)}`} />
        <Tile label="Ticket sales" value={money(totals.revenue).replace(/\.00$/, "")} note="Before fees" />
        <Tile label="Free votes given" value={num(totals.votes)} note="From tickets" />
        <Tile label="Checked in" value={num(totals.checkedIn)} note={show.doorsAt ? `Doors open ${new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: false, timeZone: event.tz }).format(new Date(show.doorsAt))}` : `of ${num(totals.paid)}`} />
      </div>

      <section className="flex flex-col rounded-lg border border-border bg-bg p-3 md:p-4">
        {types.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span aria-hidden className="grid size-14 place-items-center rounded-full bg-subtle text-fg">
              <Icon name="ticket" size={26} />
            </span>
            <p className="mt-1 vx-heading-md text-fg">No ticket types yet</p>
            <p className="max-w-[360px] vx-body-md text-muted">Add Regular, VIP or a table. Set how many, the price and if they include free votes.</p>
            {canEdit ? (
              <Button size="md" className="mt-4" onClick={() => setEdit("new")}>
                Add ticket type
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            <table className="hidden w-full border-collapse text-left md:table">
              <thead>
                <tr className="border-b border-border">
                  {["Ticket", "Price", "Sold", "Free votes", "Status", ""].map((h) => (
                    <th key={h} scope="col" className={cx("px-3 py-2.5 vx-caption-medium font-medium text-muted", (h === "Price" || h === "Free votes") && "text-right")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {types.map((t) => (
                  <tr key={t.id} onClick={() => canEdit && setEdit(t)} className={cx("border-b border-border last:border-0", canEdit && "cursor-pointer hover:bg-subtle")}>
                    <td className="px-3 py-3.5 vx-body-md-strong text-fg">{t.name}</td>
                    <td className="px-3 py-3.5 text-right vx-body-md text-fg tabular">{t.priceMinor ? money(t.priceMinor) : "Free"}</td>
                    <td className="px-3 py-3.5">
                      <span className="flex items-center gap-3">
                        <span aria-hidden className="h-1.5 w-24 overflow-hidden rounded-full bg-subtle">
                          <span className="block h-full rounded-full bg-fg" style={{ width: `${Math.min(100, (t.paid / t.quantity) * 100)}%` }} />
                        </span>
                        <span className="vx-body-md text-fg tabular">
                          {num(t.paid)} of {num(t.quantity)}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-right vx-body-md text-fg tabular">{t.votesIncluded ? num(t.votesIncluded) : "—"}</td>
                    <td className="px-3 py-3.5">
                      <State t={t} />
                    </td>
                    <td className="w-px px-2 py-3.5">{canEdit ? <Icon name="chevron-right" size={18} className="text-muted" /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="flex flex-col md:hidden">
              {types.map((t) => (
                <li key={t.id}>
                  <button type="button" disabled={!canEdit} onClick={() => setEdit(t)} className="flex w-full items-center gap-3 border-b border-border px-1 py-3.5 text-left">
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="vx-body-md-strong text-fg">
                        {t.name} · {t.priceMinor ? money(t.priceMinor) : "Free"}
                      </span>
                      <span className="vx-caption text-muted">
                        {num(t.paid)} of {num(t.quantity)} sold{t.votesIncluded ? ` · ${num(t.votesIncluded)} votes each` : ""}
                      </span>
                    </span>
                    <State t={t} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* Show night */}
      <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 className="vx-body-lg-strong text-fg">{event.type === "tickets" ? "Where it happens" : "Show night"}</h2>
            <p className="vx-caption text-muted">On the event page and every ticket.</p>
          </div>
          {canEdit ? (
            <button type="button" onClick={() => setShowEdit(true)} className="vx-body-md-strong text-fg underline-offset-4 hover:underline">
              Edit
            </button>
          ) : null}
        </div>
        <dl className="grid gap-3 md:grid-cols-3">
          <Fact label="Name" value={show.name ?? (event.type === "tickets" ? "The event name" : "Not set")} />
          <Fact label="Starts" value={show.startsAt ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: false, timeZone: event.tz }).format(new Date(show.startsAt)) : show.usesEventStart ? "The event start" : "Not set"} />
          <Fact label="Venue" value={[show.venue, show.address].filter(Boolean).join(", ") || "Not set"} />
        </dl>
      </section>

      <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-5 md:flex-row md:items-center">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-sm bg-subtle text-fg">
          <Icon name="qr" size={20} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="vx-body-md-strong text-fg">Check guests in with any phone</p>
          <p className="vx-caption text-muted">Team members sign in and scan tickets at the gate. No app needed.</p>
        </div>
        <ButtonLink href={`${base}/check-in`} variant="secondary" size="md">
          Open scanner
        </ButtonLink>
      </div>

      {canEdit ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-bg/95 px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
          <Button block onClick={() => setEdit("new")}>
            Add ticket type
          </Button>
        </div>
      ) : null}

      {edit ? <TypeEditor eventId={event.id} currency={event.currency} tz={event.tz} type={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={done} /> : null}
      {showEdit ? <ShowEditor eventId={event.id} tz={event.tz} show={show} ticketsOnly={event.type === "tickets"} onClose={() => setShowEdit(false)} onDone={() => done("Saved")} /> : null}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-bg p-4 md:p-5">
      <p className="vx-caption-medium text-muted">{label}</p>
      <p className="truncate vx-heading-lg text-fg tabular">{value}</p>
      <p className="truncate vx-caption text-muted">{note}</p>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="vx-caption text-muted">{label}</dt>
      <dd className="truncate vx-body-md-medium text-fg">{value}</dd>
    </div>
  );
}

function State({ t }: { t: TicketTypeRow }) {
  const [cls, label] =
    t.state === "on_sale"
      ? ["bg-success-bg text-success-fg", "On sale"]
      : t.state === "sold_out"
        ? ["bg-subtle text-muted", "Sold out"]
        : t.state === "not_yet"
          ? ["bg-info-bg text-info-fg", `From ${t.opensLabel?.replace(/, .*$/, "") ?? "later"}`]
          : t.state === "ended"
            ? ["bg-subtle text-muted", "Sales closed"]
            : ["bg-subtle text-muted", "Hidden"];
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 vx-caption-medium whitespace-nowrap", cls)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function Toggle({ label, line, on, onChange }: { label: string; line: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="vx-body-md-strong text-fg">{label}</span>
        <span className="vx-caption text-muted">{line}</span>
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className={cx("relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-focus", on ? "bg-primary" : "bg-border-strong")}>
        <span className={cx("absolute top-0.5 size-6 rounded-full bg-bg shadow transition-[left]", on ? "left-[22px]" : "left-0.5")} />
      </span>
    </label>
  );
}

function TypeEditor({ eventId, currency, tz, type, onClose, onDone }: { eventId: string; currency: string; tz: string; type: TicketTypeRow | null; onClose: () => void; onDone: (msg: string) => void }) {
  const minorToText = (m: number) => (m / 100).toFixed(2);
  const [name, setName] = useState(type?.name ?? "");
  const [description, setDescription] = useState(type?.description ?? "");
  const [price, setPrice] = useState(type ? minorToText(type.priceMinor) : "");
  const [qty, setQty] = useState(type ? String(type.quantity) : "");
  const [max, setMax] = useState(String(type?.maxPerOrder ?? 10));
  const [opens, setOpens] = useState(type?.salesOpenAt ? isoToZoned(type.salesOpenAt, tz) : "");
  const [closes, setCloses] = useState(type?.salesCloseAt ? isoToZoned(type.salesCloseAt, tz) : "");
  const [votesOn, setVotesOn] = useState((type?.votesIncluded ?? 0) > 0);
  const [votes, setVotes] = useState(type?.votesIncluded ? String(type.votesIncluded) : "");
  const [remaining, setRemaining] = useState(type?.showRemaining ?? false);
  const [visible, setVisible] = useState(type?.visible ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const priceMinor = price.trim() === "" ? null : parseMoney(price, currency);

  return (
    <Modal
      title={type ? `Edit ${type.name}` : "Add ticket type"}
      onClose={onClose}
      wide
      actions={
        <div className="flex w-full items-center gap-3">
          {type && type.sold === 0 ? (
            <button
              type="button"
              className="vx-body-md-strong text-danger-fg"
              onClick={() =>
                start(async () => {
                  const r = await deleteTicketType(eventId, type.id);
                  if (r.error) setError(r.error);
                  else onDone(`${type.name} deleted`);
                })
              }
            >
              Delete
            </button>
          ) : null}
          <span className="flex-1" />
          <Button
            data-primary
            busy={pending}
            onClick={() =>
              start(async () => {
                if (priceMinor === null) return setError("Enter a price (0 for free)");
                const r = await saveTicketType(eventId, type?.id ?? null, {
                  name,
                  description: description || null,
                  priceMinor,
                  quantity: Number(qty),
                  maxPerOrder: Number(max),
                  salesOpenAt: opens ? zonedToIso(opens, tz) : null,
                  salesCloseAt: closes ? zonedToIso(closes, tz) : null,
                  votesIncluded: votesOn ? Number(votes) || 0 : 0,
                  showRemaining: remaining,
                  visible,
                });
                if (r.error) setError(r.error);
                else onDone(type ? "Ticket type saved" : `${name.trim()} added`);
              })
            }
          >
            {type ? "Save" : "Add ticket type"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="VIP" valueSize="md" maxLength={60} autoFocus />
        <TextField label="Short line (optional)" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Front seats" valueSize="md" maxLength={120} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label={`Price (${currency})`} value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.,]/g, ""))} inputMode="decimal" placeholder="500.00" valueSize="md" helper="0 for free" />
          <TextField label="How many" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="150" valueSize="md" helper={type?.sold ? `${type.sold} sold or held` : undefined} />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <DateField label="Sales open (optional)" value={opens} onChange={setOpens} tz={tz} short />
          <DateField label="Sales close (optional)" value={closes} onChange={setCloses} tz={tz} short />
        </div>
        <TextField label="Most per order" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} inputMode="numeric" valueSize="md" />
        <Toggle label="Add free votes" line="Buyers spend them with the code on their ticket" on={votesOn} onChange={setVotesOn} />
        {votesOn ? <TextField label="Votes with each ticket" value={votes} onChange={(e) => setVotes(e.target.value.replace(/\D/g, ""))} inputMode="numeric" valueSize="md" placeholder="50" /> : null}
        <Toggle label="Show how many are left" line='Shows "12 left" when stock is low' on={remaining} onChange={setRemaining} />
        <Toggle label="On the event page" line="Turn off to stop selling this type without deleting it" on={visible} onChange={setVisible} />
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

function ShowEditor({ eventId, tz, show, ticketsOnly, onClose, onDone }: { eventId: string; tz: string; show: Show; ticketsOnly: boolean; onClose: () => void; onDone: () => void }) {
  const z = (v: string | null) => (v ? isoToZoned(v, tz) : "");
  const [name, setName] = useState(show.name ?? "");
  const [starts, setStarts] = useState(z(show.startsAt));
  const [ends, setEnds] = useState(z(show.endsAt));
  const [doors, setDoors] = useState(z(show.doorsAt));
  const [venue, setVenue] = useState(show.venue ?? "");
  const [address, setAddress] = useState(show.address ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Modal
      title={ticketsOnly ? "Where it happens" : "Show night"}
      onClose={onClose}
      wide
      actions={
        <Button
          block
          data-primary
          busy={pending}
          onClick={() =>
            start(async () => {
              const r = await saveShow(eventId, {
                name: name || null,
                startsAt: starts ? zonedToIso(starts, tz) : null,
                endsAt: ends ? zonedToIso(ends, tz) : null,
                doorsAt: doors ? zonedToIso(doors, tz) : null,
                venue: venue || null,
                address: address || null,
              });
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
        <TextField label="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} placeholder="Awards night" valueSize="md" maxLength={60} />
        {!ticketsOnly || starts ? <DateField label="Starts" value={starts} onChange={setStarts} tz={tz} short /> : <p className="vx-caption text-muted">Starts at the event start. Set another time only if it differs.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          <DateField label="Doors open (optional)" value={doors} onChange={setDoors} tz={tz} short />
          <DateField label="Ends (optional)" value={ends} onChange={setEnds} tz={tz} short />
        </div>
        <TextField label="Venue" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Akoma Arena" valueSize="md" maxLength={120} />
        <TextField label="Address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Liberation Road, Accra" valueSize="md" maxLength={160} />
        {error ? <Toast type="error" message={error} /> : null}
      </div>
    </Modal>
  );
}

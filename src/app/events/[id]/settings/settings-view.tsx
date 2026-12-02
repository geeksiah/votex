"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { QuickPick } from "@/components/ui/quick-pick";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { SLUG_PATTERN } from "@/lib/event-setup";
import { formatMoney, parseMoney } from "@/lib/money";
import { dayYearTime } from "@/lib/when";
import { isoToZoned, zonedToIso } from "@/lib/zoned-time";
import { DateField, SelectField, Toggle } from "../../wizard/wizard-fields";
import { dialString } from "@/lib/ussd";
import { closeVoting, deleteEvent, saveFreeVotes, saveSettings, setFlagUnusual, setUssd, type ActionResult, type SettingsChanges } from "./actions";

// Event settings. Cards: Details · Dates · Price and vote amounts · Results · Limits · Danger zone.
// Each card saves on its own. After voting opens, price, quick picks, dates, results and limits need a
// reason (asked in a dialog) and are logged in Activity; the database enforces the same rule.
// Phone: cards stacked full width, Save fills the width. Desktop 1280: cards beside a short section list.

export type SettingsData = {
  id: string;
  type: string;
  status: "draft" | "scheduled" | "live" | "paused" | "closed";
  name: string;
  description: string;
  slug: string;
  host: string;
  currency: string;
  published: boolean;
  unfinishedSetup: boolean;
  opensAt: string | null;
  closesAt: string | null;
  tz: string;
  tzLabel: string;
  priceMinor: number | null;
  quickPicks: number[];
  defaultPick: number;
  showLiveResults: boolean;
  hideLastHours: number | null;
  maxVotesPerPhone: number | null;
  pollLimit?: number;
  flagUnusual?: boolean;
  pollPeriod?: "event" | "day";
  ussdEnabled?: boolean;
  ussdCode?: string | null;
  ussdBase?: string;
  ussdReady?: boolean;
  ussdAllowed?: boolean;
  tenantId?: string;
  coverUrl?: string | null;
  logoUrl?: string | null;
  canEdit: boolean;
  canDelete: boolean;
};

type Ask = { title: string; description: string; placeholder: string };
type AskReason = (ask: Ask) => Promise<string | null>;
type MarkDirty = (key: string, dirty: boolean) => void;

const HOURS = [1, 2, 3, 6, 12, 24, 48, 72];
const MAX_PICKS = 6;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function SettingsView({ data }: { data: SettingsData }) {
  const router = useRouter();
  const opened = data.published && (data.status === "live" || data.status === "paused" || data.status === "closed");
  const paid = data.type === "paid_voting";
  const voting = data.type === "paid_voting" || data.type === "free_poll";

  // Unsaved changes: warn before leaving the page (reload, close tab, or a link inside the app).
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const markDirty = useCallback<MarkDirty>((key, d) => setDirty((p) => (p[key] === d ? p : { ...p, [key]: d })), []);
  const anyDirty = Object.values(dirty).some(Boolean);
  useEffect(() => {
    if (!anyDirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey || e.shiftKey || a.getAttribute("href")?.startsWith("#")) return;
      if (!window.confirm("Leave without saving? Your changes will be lost.")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [anyDirty]);

  // The reason dialog, shared by every card. Resolves with the reason, or null when cancelled.
  const [ask, setAsk] = useState<(Ask & { resolve: (r: string | null) => void }) | null>(null);
  const askReason = useCallback<AskReason>((a) => new Promise((resolve) => setAsk({ ...a, resolve })), []);
  const answer = useCallback(
    (r: string | null) =>
      setAsk((current) => {
        current?.resolve(r);
        return null;
      }),
    [],
  );
  const cancelAsk = useCallback(() => answer(null), [answer]);

  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const statusLine =
    data.status === "draft"
      ? "Not published yet. You can change anything."
      : data.status === "scheduled"
        ? "Published. The event link is now fixed."
        : data.status === "closed"
          ? "Voting has closed. Results are final."
          : "Voting is open. Changes to price, dates, results and limits are logged.";

  const sections = [
    { id: "details", label: "Details" },
    { id: "images", label: "Images" },
    { id: "dates", label: "Dates" },
    ...(paid ? [{ id: "price", label: "Price" }] : []),
    ...(voting || data.type === "election" ? [{ id: "results", label: "Results" }] : []),
    ...(voting ? [{ id: "limits", label: "Limits" }] : []),
    ...(paid ? [{ id: "ussd", label: "USSD" }] : []),
    ...((data.canEdit && (data.status === "live" || data.status === "paused")) || data.canDelete ? [{ id: "danger", label: "Danger zone" }] : []),
  ];

  const common = { data, opened, askReason, markDirty };

  return (
    <div className="vx-anim-rise flex flex-1 flex-col gap-4 px-5 pt-5 pb-28 max-md:bg-subtle md:gap-5 md:px-6 md:pt-7 md:pb-10 lg:px-7 lg:pt-8 xl:px-10">
      <div className="flex flex-col gap-1">
        <h1 className="vx-heading-lg text-fg md:vx-heading-xl">Event settings</h1>
        <p className="vx-body-md text-muted">{statusLine}</p>
      </div>

      <div className="flex gap-10">
        <div className="flex w-full max-w-[760px] min-w-0 flex-col gap-4 md:gap-5">
          {data.unfinishedSetup && data.canEdit ? (
            <div className="flex flex-col gap-3 rounded-md bg-info-bg p-4 md:flex-row md:items-center">
              <div className="flex flex-1 items-start gap-3">
                <Icon name="alert" size={20} className="mt-px shrink-0 text-info-fg" />
                <p className="vx-body-md text-fg">This draft is not finished. Finish setup to add rounds and rules.</p>
              </div>
              <Link href={`/events/${data.id}/setup`} className="vx-press self-start rounded-sm px-1 py-2 vx-body-md-strong text-fg underline-offset-4 hover:underline md:self-auto">
                Finish setup
              </Link>
            </div>
          ) : null}
          {!data.canEdit ? (
            <div className="flex items-start gap-3 rounded-md bg-bg p-4 md:bg-subtle">
              <Icon name="lock" size={20} className="mt-px shrink-0 text-muted" />
              <p className="vx-body-md text-fg">Only owners and admins can change settings.</p>
            </div>
          ) : null}

          <DetailsCard {...common} />
          <ImagesCard data={data} />
          <DatesCard {...common} />
          {paid ? <PriceCard {...common} /> : null}
          {data.type === "free_poll" ? <FreeVotesCard {...common} /> : null}
          {voting ? <ResultsCard {...common} /> : null}
          {data.type === "election" ? (
            <Card id="results" title="Results" note="Fixed for elections.">
              <Toggle label="Results after voting closes" note="Nobody sees counts before the end" checked fixed />
            </Card>
          ) : null}
          {voting ? <LimitsCard {...common} /> : null}
          {paid ? <UssdCard data={data} /> : null}
          <DangerZone
            data={data}
            onClosed={() => {
              setToast({ type: "success", message: "Voting is closed" });
              router.refresh();
            }}
            onDeleted={() => router.replace("/events")}
          />
        </div>

        {/* Desktop: jump to a section */}
        <nav aria-label="Settings sections" className="sticky top-8 hidden h-fit w-[180px] shrink-0 flex-col gap-0.5 xl:flex">
          {sections.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="flex h-9 items-center rounded-sm px-3 vx-body-md-medium text-muted transition-colors hover:bg-bg hover:text-fg">
              {s.label}
            </a>
          ))}
        </nav>
      </div>

      {ask ? <ReasonDialog ask={ask} onAnswer={answer} onCancel={cancelAsk} /> : null}
      {toast ? (
        <div className="pointer-events-none fixed inset-x-4 bottom-24 z-[60] flex justify-center md:bottom-8">
          <Toast type={toast.type} message={toast.message} className="vx-anim-rise pointer-events-auto shadow-sheet" />
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

type CardProps = { data: SettingsData; opened: boolean; askReason: AskReason; markDirty: MarkDirty };

function Card({ id, title, note, children, footer, tone }: { id: string; title: string; note?: ReactNode; children: ReactNode; footer?: ReactNode; tone?: "danger" }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cx("flex scroll-mt-24 flex-col rounded-md border bg-bg p-5 md:p-6", tone === "danger" ? "border-danger-fg/30" : "border-border")}>
      <h2 id={`${id}-title`} className="vx-body-lg-strong text-fg">
        {title}
      </h2>
      {note ? <p className="mt-1 vx-body-md text-muted">{note}</p> : null}
      <div className="mt-5 flex flex-col gap-5">{children}</div>
      {footer}
    </section>
  );
}

/** One card's form state: saved values, edited values, and Save feedback. */
function useCard<T extends Record<string, unknown>>(key: string, initial: T, markDirty: MarkDirty) {
  const [base, setBase] = useState(initial);
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const dirty = !same(base, value);

  useEffect(() => markDirty(key, dirty), [key, dirty, markDirty]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 3000);
    return () => clearTimeout(t);
  }, [saved]);

  const set = <K extends keyof T>(k: K, v: T[K]) => {
    setValue((p) => ({ ...p, [k]: v }));
    setSaved(false);
    setError(null);
  };
  const changed = (k: keyof T) => !same(base[k], value[k]);
  const commit = (run: () => Promise<ActionResult>, onFieldError?: (field: string, message: string) => void) => {
    const snapshot = value;
    start(async () => {
      const r = await run();
      if (r.error) {
        if (r.field && onFieldError) onFieldError(r.field, r.error);
        else setError(r.error);
      } else {
        setBase(snapshot);
        setSaved(true);
      }
    });
  };
  return { value, set, dirty, changed, busy, saved, error, setError, commit };
}

function SaveBar({ dirty, busy, saved, error, hint, onSave }: { dirty: boolean; busy: boolean; saved: boolean; error: string | null; hint?: string; onSave: () => void }) {
  return (
    <div className="mt-6 flex flex-col-reverse gap-3 border-t border-border pt-5 md:flex-row md:items-center md:justify-end">
      <div className="min-h-5 md:mr-auto" aria-live="polite">
        {error ? (
          <p role="alert" className="flex items-center gap-1.5 vx-caption-medium text-danger-fg">
            <Icon name="alert" size={16} className="shrink-0" />
            {error}
          </p>
        ) : dirty && hint ? (
          <p className="vx-caption text-muted">{hint}</p>
        ) : null}
      </div>
      <Button size="md" className="max-md:h-12 max-md:w-full" busy={busy} disabled={!dirty} onClick={onSave}>
        {saved && !dirty ? (
          <>
            <Icon name="check" size={18} />
            Saved
          </>
        ) : (
          "Save"
        )}
      </Button>
    </div>
  );
}

const LOGGED_HINT = "Voting has opened. You will be asked why, and the change is logged.";

// ---------------------------------------------------------------------------
// Details
// ---------------------------------------------------------------------------

function DetailsCard({ data, markDirty }: CardProps) {
  const card = useCard("details", { name: data.name, description: data.description, slug: data.slug }, markDirty);
  const [errors, setErrors] = useState<{ name?: string; description?: string; slug?: string }>({});
  const descId = useId();
  const slugId = useId();
  const [copied, setCopied] = useState(false);
  const url = `https://${data.host}/${data.slug}`;

  const save = () => {
    const name = card.value.name.trim();
    const description = card.value.description.trim();
    const slug = card.value.slug.trim();
    const e: typeof errors = {};
    if (name.length < 2 || name.length > 120) e.name = "Enter the event name (2 to 120 letters)";
    if (description.length > 200) e.description = "Keep it to 200 letters";
    if (!data.published && (!SLUG_PATTERN.test(slug) || slug.length < 3 || slug.length > 60)) e.slug = "Use 3 to 60 small letters, numbers and dashes";
    setErrors(e);
    if (Object.keys(e).length) return;
    const changes: SettingsChanges = {};
    if (card.changed("name")) changes.name = name;
    if (card.changed("description")) changes.description = description || null;
    if (!data.published && card.changed("slug")) changes.slug = slug;
    card.commit(
      () => saveSettings(data.id, changes),
      (field, message) => setErrors({ [field]: message }),
    );
  };

  const copy = () => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <Card id="details" title="Details" footer={data.canEdit ? <SaveBar dirty={card.dirty} busy={card.busy} saved={card.saved} error={card.error} onSave={save} /> : null}>
      <fieldset disabled={!data.canEdit} className="flex min-w-0 flex-col gap-5">
        <TextField
          label="Event name"
          valueSize="md"
          value={card.value.name}
          maxLength={120}
          onChange={(e) => card.set("name", e.target.value)}
          error={errors.name}
        />
        <div className="flex flex-col gap-2">
          <label htmlFor={descId} className="vx-body-md-medium text-fg">
            Short description
          </label>
          <textarea
            id={descId}
            rows={3}
            maxLength={200}
            value={card.value.description}
            onChange={(e) => card.set("description", e.target.value)}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={`${descId}-note`}
            placeholder="Vote for your favourite artistes of the year."
            className={cx(
              "min-h-[104px] w-full resize-y rounded-md border bg-bg px-4 py-3.5 vx-body-lg text-fg outline-none placeholder:text-faint",
              errors.description
                ? "border-danger-fg shadow-[inset_0_0_0_1px_var(--vx-color-danger-fg)]"
                : "border-border-strong focus:border-focus focus:shadow-[inset_0_0_0_1px_var(--vx-color-focus)]",
            )}
          />
          <p id={`${descId}-note`} className={cx("flex justify-between gap-3", errors.description ? "vx-caption-medium text-danger-fg" : "vx-caption text-muted")}>
            <span>{errors.description ?? "Shows on the event page and when the link is shared."}</span>
            <span className="shrink-0 tabular">{card.value.description.length} of 200</span>
          </p>
        </div>
        {!data.published ? (
          <div className="flex flex-col gap-2">
            <label htmlFor={slugId} className="vx-body-md-medium text-fg">
              Event link
            </label>
            <div
              className={cx(
                "flex h-14 items-center rounded-md border bg-bg px-4",
                errors.slug
                  ? "border-danger-fg shadow-[inset_0_0_0_1px_var(--vx-color-danger-fg)]"
                  : "border-border-strong focus-within:border-focus focus-within:shadow-[inset_0_0_0_1px_var(--vx-color-focus)]",
              )}
            >
              <span className="max-w-[55%] shrink-0 truncate vx-body-lg text-muted">{data.host}/</span>
              <input
                id={slugId}
                value={card.value.slug}
                maxLength={60}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => card.set("slug", e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, ""))}
                aria-invalid={errors.slug ? true : undefined}
                aria-describedby={`${slugId}-note`}
                className="h-full min-w-0 flex-1 bg-transparent vx-body-lg text-fg outline-none"
              />
            </div>
            <p id={`${slugId}-note`} className={cx("flex items-center gap-1.5", errors.slug ? "vx-caption-medium text-danger-fg" : "vx-caption text-muted")}>
              {errors.slug ? <Icon name="alert" size={16} className="shrink-0" /> : null}
              <span>{errors.slug ?? "You cannot change the link after you publish."}</span>
            </p>
          </div>
        ) : null}
      </fieldset>
      {data.published ? (
        <div className="flex flex-col gap-2">
          <span className="vx-body-md-medium text-fg">Event link</span>
          <div className="flex h-14 items-center gap-2 rounded-md bg-subtle pr-1.5 pl-4">
            <Icon name="lock" size={16} className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1 truncate vx-body-lg text-fg">
              {data.host}/{data.slug}
            </span>
            <button type="button" onClick={copy} className="vx-press inline-flex h-11 shrink-0 items-center gap-1.5 rounded-sm px-3 vx-body-md-strong text-fg hover:bg-bg">
              <Icon name={copied ? "check" : "copy"} size={18} />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="vx-caption text-muted">Fixed after publishing, because it may already be on posters.</p>
        </div>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

function DatesCard({ data, opened, askReason, markDirty }: CardProps) {
  const local = (iso: string | null) => (iso ? isoToZoned(iso, data.tz) : "");
  const card = useCard("dates", { opens: local(data.opensAt), closes: local(data.closesAt) }, markDirty);
  const [errors, setErrors] = useState<{ opens?: string; closes?: string }>({});
  const word = data.type === "nominations" ? "Nominations" : data.type === "tickets" ? "Sales" : null;
  const opensLabel = word ? `${word} open` : "Voting opens";
  const closesLabel = word ? `${word} close` : "Voting closes";
  const openNow = data.status === "live" || data.status === "paused";
  const note = `Times are in ${data.tzLabel}.`;

  if (data.status === "closed") {
    return (
      <Card id="dates" title="Dates" note="Voting has closed, so the dates cannot change.">
        <dl className="flex flex-col">
          <ReadRow label={`${word ?? "Voting"} opened`} value={data.opensAt ? dayYearTime(data.opensAt, data.tz) : "Not set"} />
          <ReadRow label={`${word ?? "Voting"} closed`} value={data.closesAt ? dayYearTime(data.closesAt, data.tz) : "Not set"} />
        </dl>
      </Card>
    );
  }

  const save = async () => {
    const e: typeof errors = {};
    const opensIso = card.value.opens ? zonedToIso(card.value.opens, data.tz) : null;
    const closesIso = card.value.closes ? zonedToIso(card.value.closes, data.tz) : null;
    if (data.published && !opensIso) e.opens = "Choose when it opens";
    if (data.published && !closesIso) e.closes = "Choose when it closes";
    if (opensIso && closesIso && new Date(closesIso) <= new Date(opensIso)) e.closes = "Choose a time after the opening";
    else if (data.published && closesIso && card.changed("closes") && new Date(closesIso) <= new Date()) e.closes = "Choose a time in the future";
    setErrors(e);
    if (Object.keys(e).length) return;

    const changes: SettingsChanges = {};
    if (!openNow && card.changed("opens")) changes.opens_at = opensIso;
    if (card.changed("closes")) changes.closes_at = closesIso;
    let reason: string | undefined;
    if (opened && Object.keys(changes).length) {
      const r = await askReason({
        title: "Why change the dates?",
        description: "Voting has opened, so voters may notice. The change is logged in Activity with your name.",
        placeholder: "Extended by one week for the sponsors",
      });
      if (r === null) return;
      reason = r;
    }
    card.commit(() => saveSettings(data.id, changes, reason));
  };

  return (
    <Card
      id="dates"
      title="Dates"
      note={note}
      footer={data.canEdit ? <SaveBar dirty={card.dirty} busy={card.busy} saved={card.saved} error={card.error} hint={opened ? LOGGED_HINT : undefined} onSave={save} /> : null}
    >
      <fieldset disabled={!data.canEdit} className="flex min-w-0 flex-col gap-4 md:flex-row">
        {openNow ? (
          <div className="flex flex-1 flex-col gap-2">
            <div className="flex h-14 items-center gap-2 rounded-md bg-subtle px-4">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="vx-caption text-muted">Voting opened</span>
                <span className="truncate vx-body-md-strong text-fg">{data.opensAt ? dayYearTime(data.opensAt, data.tz) : "Not set"}</span>
              </span>
              <Icon name="lock" size={16} className="shrink-0 text-muted" />
            </div>
          </div>
        ) : (
          <DateField label={opensLabel} value={card.value.opens} onChange={(v) => card.set("opens", v)} tz={data.tz} error={errors.opens} />
        )}
        <DateField label={closesLabel} value={card.value.closes} onChange={(v) => card.set("closes", v)} tz={data.tz} error={errors.closes} />
      </fieldset>
      {openNow ? <p className="-mt-2 vx-caption text-muted">To end voting early, use Close voting now below.</p> : null}
    </Card>
  );
}

function ReadRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-4 border-b border-border py-3 last:border-b-0">
      <dt className="flex-1 vx-body-md text-muted">{label}</dt>
      <dd className="text-right vx-body-md-medium text-fg">{value}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Price and vote amounts (paid voting)
// ---------------------------------------------------------------------------

function FreeVotesCard({ data, opened, askReason, markDirty }: CardProps) {
  const card = useCard("free", { limit: data.pollLimit ?? 1, period: data.pollPeriod ?? "event" }, markDirty);
  const save = async () => {
    let reason: string | undefined;
    if (opened) {
      const r = await askReason({ title: "Change the free votes?", description: "Voting has opened. Why change them? The change is logged in Activity.", placeholder: "Fans asked to vote every day" });
      if (r === null) return;
      reason = r;
    }
    card.commit(() => saveFreeVotes(data.id, card.value.limit, card.value.period as "event" | "day", reason));
  };
  return (
    <Card
      id="price"
      title="Free votes"
      note="Voters confirm their email with a code before their first vote."
      footer={data.canEdit ? <SaveBar dirty={card.dirty} busy={card.busy} saved={card.saved} error={card.error} onSave={save} /> : null}
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2.5">
          <span className="vx-body-md-medium text-fg">Free votes per person in each category</span>
          <QuickPick
            label="Free votes per person in each category"
            options={[1, 3, 5, 10].map((n) => ({ value: String(n), label: String(n) }))}
            value={String(card.value.limit)}
            onChange={(v) => data.canEdit && card.set("limit", Number(v))}
          />
        </div>
        <div className="flex flex-col gap-2.5">
          <span className="vx-body-md-medium text-fg">How often</span>
          <QuickPick
            label="How often"
            options={[
              { value: "event", label: "Once" },
              { value: "day", label: "Every day" },
            ]}
            value={card.value.period}
            onChange={(v) => data.canEdit && card.set("period", v === "day" ? "day" : "event")}
          />
        </div>
      </div>
    </Card>
  );
}

function PriceCard({ data, opened, askReason, markDirty }: CardProps) {
  const money = (m: number) => formatMoney({ minor: m, currency: data.currency });
  const card = useCard("price", { price: data.priceMinor, picks: data.quickPicks, pick: data.defaultPick }, markDirty);
  const [priceText, setPriceText] = useState(data.priceMinor !== null ? money(data.priceMinor) : "");
  const [addText, setAddText] = useState("");
  const [errors, setErrors] = useState<{ price?: string; add?: string; picks?: string }>({});
  const addId = useId();

  const addPick = () => {
    const n = Number(addText.replace(/[^\d]/g, ""));
    if (!addText.trim() || !Number.isSafeInteger(n) || n < 1 || n > 100000) return setErrors((p) => ({ ...p, add: "Enter a number from 1 to 100,000" }));
    if (card.value.picks.includes(n)) return setErrors((p) => ({ ...p, add: `${n} is already there` }));
    card.set("picks", [...card.value.picks, n].sort((a, b) => a - b));
    setAddText("");
    setErrors((p) => ({ ...p, add: undefined, picks: undefined }));
  };
  const removePick = (n: number) => {
    const picks = card.value.picks.filter((x) => x !== n);
    card.set("picks", picks);
    if (card.value.pick === n && picks.length) card.set("pick", picks.includes(10) ? 10 : picks[0]!);
  };

  const save = async () => {
    const e: typeof errors = {};
    if (card.value.price === null || card.value.price <= 0) e.price = `Enter a price, like ${money(100)}`;
    if (!card.value.picks.length) e.picks = "Add at least one amount";
    setErrors(e);
    if (Object.keys(e).length) return;

    const changes: SettingsChanges = {};
    if (card.changed("price")) changes.price_minor = card.value.price!;
    if (card.changed("picks")) changes.quick_picks = card.value.picks;
    if (card.changed("pick") || card.changed("picks")) changes.default_pick = card.value.pick;
    let reason: string | undefined;
    if (opened && (changes.price_minor !== undefined || changes.quick_picks)) {
      const r = await askReason(
        changes.price_minor !== undefined
          ? {
              title: "Change the price?",
              description: "Voters already paid at the old price. Why change it? New votes use the new price, and the change is logged in Activity.",
              placeholder: "Finals cost more",
            }
          : {
              title: "Change the vote amounts?",
              description: "Voting has opened. Why change them? The change is logged in Activity.",
              placeholder: "Fans asked for a 20 votes option",
            },
      );
      if (r === null) return;
      reason = r;
    }
    card.commit(() => saveSettings(data.id, changes, reason));
  };

  return (
    <Card
      id="price"
      title="Price and vote amounts"
      note="Categories and rounds can set their own price."
      footer={data.canEdit ? <SaveBar dirty={card.dirty} busy={card.busy} saved={card.saved} error={card.error} hint={opened ? LOGGED_HINT : undefined} onSave={save} /> : null}
    >
      <fieldset disabled={!data.canEdit} className="flex min-w-0 flex-col gap-6">
        <TextField
          label="Price per vote"
          valueSize="md"
          inputMode="decimal"
          value={priceText}
          onChange={(e) => {
            setPriceText(e.target.value);
            card.set("price", parseMoney(e.target.value, data.currency));
          }}
          onBlur={() => card.value.price !== null && setPriceText(money(card.value.price))}
          helper={`Voters pay in ${data.currency}.`}
          error={errors.price}
          className="md:max-w-[320px]"
        />

        <div className="flex flex-col gap-2.5">
          <span id={`${addId}-label`} className="vx-body-md-medium text-fg">
            Quick picks voters see
          </span>
          <ul aria-labelledby={`${addId}-label`} className="flex flex-wrap gap-2">
            {card.value.picks.map((n) => (
              <li key={n} className="flex h-11 items-center gap-0.5 rounded-md border border-border-strong pr-1 pl-3.5 vx-body-md-medium text-fg tabular">
                {n}
                <button type="button" aria-label={`Remove ${n}`} onClick={() => removePick(n)} className="vx-press grid size-9 place-items-center rounded-sm text-muted hover:bg-subtle hover:text-fg">
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
            {card.value.picks.length < MAX_PICKS ? (
              <li className="flex h-11 items-center gap-1 rounded-md border border-dashed border-border-strong pr-1 pl-3 focus-within:border-focus">
                <label htmlFor={addId} className="sr-only">
                  Add an amount
                </label>
                <input
                  id={addId}
                  inputMode="numeric"
                  value={addText}
                  onChange={(e) => {
                    setAddText(e.target.value);
                    setErrors((p) => ({ ...p, add: undefined }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addPick();
                    }
                  }}
                  aria-invalid={errors.add ? true : undefined}
                  aria-describedby={`${addId}-note`}
                  placeholder="Add"
                  className="w-16 bg-transparent vx-body-md-medium text-fg outline-none placeholder:text-faint"
                />
                <button type="button" aria-label="Add amount" onClick={addPick} className="vx-press grid size-9 place-items-center rounded-sm text-fg hover:bg-subtle">
                  <Icon name="plus" size={18} />
                </button>
              </li>
            ) : null}
          </ul>
          <p id={`${addId}-note`} className={errors.add || errors.picks ? "vx-caption-medium text-danger-fg" : "vx-caption text-muted"}>
            {errors.add ?? errors.picks ?? `Up to ${MAX_PICKS} amounts. Voters can also type any number.`}
          </p>
        </div>

        {card.value.picks.length ? (
          <div className="flex flex-col gap-2.5">
            <span className="vx-body-md-medium text-fg">Chosen first</span>
            <QuickPick
              label="Chosen first"
              options={card.value.picks.map((n) => ({ value: String(n), label: String(n) }))}
              value={String(card.value.pick)}
              onChange={(v) => card.set("pick", Number(v))}
              className="md:max-w-[480px]"
            />
            <p className="vx-caption text-muted">
              {card.value.price ? `${card.value.pick} ${card.value.pick === 1 ? "vote" : "votes"} cost ${money(card.value.price * card.value.pick)}.` : "Already selected when voters open the vote screen."}
            </p>
          </div>
        ) : null}
      </fieldset>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

function ResultsCard({ data, opened, askReason, markDirty }: CardProps) {
  const card = useCard(
    "results",
    { show: data.showLiveResults, hideOn: data.hideLastHours !== null, hours: data.hideLastHours ?? 24 },
    markDirty,
  );
  const hours = HOURS.includes(card.value.hours) ? HOURS : [...HOURS, card.value.hours].sort((a, b) => a - b);

  const save = async () => {
    const changes: SettingsChanges = {};
    if (card.changed("show")) changes.show_live_results = card.value.show;
    const hide = card.value.hideOn ? card.value.hours : null;
    if (hide !== data.hideLastHours && (card.changed("hideOn") || card.changed("hours"))) changes.hide_results_last_hours = hide;
    if (!Object.keys(changes).length) return;
    let reason: string | undefined;
    if (opened) {
      const r = await askReason({
        title: "Change how results show?",
        description: "Voting has opened, so voters may notice. Why change it? The change is logged in Activity.",
        placeholder: "Sponsor asked for a surprise finish",
      });
      if (r === null) return;
      reason = r;
    }
    card.commit(() => saveSettings(data.id, changes, reason));
  };

  return (
    <Card
      id="results"
      title="Results"
      footer={data.canEdit ? <SaveBar dirty={card.dirty} busy={card.busy} saved={card.saved} error={card.error} hint={opened ? LOGGED_HINT : undefined} onSave={save} /> : null}
    >
      <fieldset disabled={!data.canEdit} className="-mt-3.5 flex min-w-0 flex-col">
        <Toggle
          label="Show live results"
          note={card.value.show ? "Voters see counts as they come in" : "Results show after voting closes"}
          checked={card.value.show}
          onChange={(v) => card.set("show", v)}
        />
        {card.value.show ? (
          <Toggle
            label="Hide results near the end"
            note="Keeps the finish a surprise"
            checked={card.value.hideOn}
            onChange={(v) => card.set("hideOn", v)}
          />
        ) : null}
        {card.value.show && card.value.hideOn ? (
          <div className="pt-4 md:max-w-[320px]">
            <SelectField
              label="Hide for the last"
              value={String(card.value.hours)}
              options={hours.map((h) => ({ value: String(h), label: `${h} ${h === 1 ? "hour" : "hours"}` }))}
              onChange={(v) => card.set("hours", Number(v))}
            />
          </div>
        ) : null}
      </fieldset>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

function LimitsCard({ data, opened, askReason, markDirty }: CardProps) {
  const card = useCard("limits", { on: data.maxVotesPerPhone !== null, max: String(data.maxVotesPerPhone ?? 100) }, markDirty);
  const [error, setError] = useState<string | undefined>();

  const save = async () => {
    const n = Number(card.value.max.replace(/[^\d]/g, ""));
    if (card.value.on && (!Number.isSafeInteger(n) || n < 1 || n > 1_000_000)) return setError("Enter a number from 1 to 1,000,000");
    setError(undefined);
    const next = card.value.on ? n : null;
    if (next === data.maxVotesPerPhone && !card.dirty) return;
    let reason: string | undefined;
    if (opened) {
      const r = await askReason({
        title: "Change the vote limit?",
        description: "Voting has opened. Why change it? The change is logged in Activity.",
        placeholder: "Stopping one phone from buying most votes",
      });
      if (r === null) return;
      reason = r;
    }
    card.commit(() => saveSettings(data.id, { max_votes_per_phone: next }, reason));
  };

  return (
    <Card
      id="limits"
      title="Limits"
      footer={data.canEdit ? <SaveBar dirty={card.dirty} busy={card.busy} saved={card.saved} error={card.error} hint={opened ? LOGGED_HINT : undefined} onSave={save} /> : null}
    >
      <fieldset disabled={!data.canEdit} className="-mt-3.5 flex min-w-0 flex-col">
        <Toggle
          label="Limit votes per phone number"
          note={card.value.on ? "Each phone number can buy up to the limit" : "Voters can vote as often as they like"}
          checked={card.value.on}
          onChange={(v) => card.set("on", v)}
        />
        {card.value.on ? (
          <TextField
            label="Most votes per phone number"
            valueSize="md"
            inputMode="numeric"
            value={card.value.max}
            onChange={(e) => {
              card.set("max", e.target.value);
              setError(undefined);
            }}
            error={error}
            helper="Counts every vote bought with that number for this event."
            className="pt-4 md:max-w-[320px]"
          />
        ) : null}
      </fieldset>
      <FlagToggle data={data} />
    </Card>
  );
}

/** "Flag unusual voting": saved straight away (no reason needed: flags never change votes). */
function FlagToggle({ data }: { data: SettingsData }) {
  const [on, setOn] = useState(data.flagUnusual ?? true);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  return (
    <div className="mt-2 flex flex-col border-t border-border pt-2">
      <Toggle
        label="Flag unusual voting"
        note="We alert you about bursts from one phone or card, many failed payments and large offline entries"
        checked={on}
        onChange={
          data.canEdit
            ? (v) => {
                setOn(v);
                setError(null);
                start(async () => {
                  const r = await setFlagUnusual(data.id, v);
                  if (r.error) {
                    setOn(!v);
                    setError(r.error);
                  }
                });
              }
            : undefined
        }
      />
      {error ? <p className="vx-caption text-danger-fg">{error}</p> : null}
    </div>
  );
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Cover photo and logo: shown on the event page, links, share cards and beside the event's name. Saved straight away. */
function ImagesCard({ data }: { data: SettingsData }) {
  const router = useRouter();
  const [urls, setUrls] = useState({ cover: data.coverUrl ?? null, logo: data.logoUrl ?? null });
  const [busy, setBusy] = useState<null | "cover" | "logo">(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(kind: "cover" | "logo", f: File | undefined) {
    if (!f) return;
    setError(null);
    if (!IMAGE_TYPES.includes(f.type)) return setError("Choose a PNG, JPG or WebP image");
    const limit = kind === "cover" ? 5 : 2;
    if (f.size > limit * 1024 * 1024) return setError(`Choose an image under ${limit} MB`);
    setBusy(kind);
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    if (!supabase) return (setBusy(null), setError("Sign in again"));
    const ext = f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg";
    const bucket = kind === "cover" ? "event-covers" : "event-logos";
    const path = `${data.tenantId}/${data.id}/${kind}-${Date.now()}.${ext}`;
    const up = await supabase.storage.from(bucket).upload(path, f, { contentType: f.type });
    const saved = up.error ? up : await supabase.from("events").update(kind === "cover" ? { cover_path: path } : { logo_path: path }).eq("id", data.id);
    setBusy(null);
    if (saved.error) return setError("Not saved. Try again.");
    setUrls((u) => ({ ...u, [kind]: URL.createObjectURL(f) }));
    router.refresh();
  }

  async function remove(kind: "cover" | "logo") {
    setBusy(kind);
    const { createClient } = await import("@/lib/supabase/client");
    const sb = createClient();
    if (!sb) return (setBusy(null), setError("Sign in again"));
    const { error: e } = await sb.from("events").update(kind === "cover" ? { cover_path: null } : { logo_path: null }).eq("id", data.id);
    setBusy(null);
    if (e) return setError("Not saved. Try again.");
    setUrls((u) => ({ ...u, [kind]: null }));
    router.refresh();
  }

  const row = (kind: "cover" | "logo", title: string, line: string) => (
    <div className="flex items-center gap-4 border-b border-border py-4 last:border-0">
      {urls[kind] ? (
        // eslint-disable-next-line @next/next/no-img-element -- upload preview
        <img src={urls[kind]!} alt="" className={cx("shrink-0 bg-subtle object-cover", kind === "cover" ? "h-16 w-28 rounded-sm" : "size-16 rounded-md")} />
      ) : (
        <span aria-hidden className={cx("grid shrink-0 place-items-center bg-subtle text-faint", kind === "cover" ? "h-16 w-28 rounded-sm" : "size-16 rounded-md")}>
          <Icon name="image" size={22} />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="vx-body-md-strong text-fg">{title}</span>
        <span className="vx-caption text-muted">{line}</span>
      </span>
      {data.canEdit ? (
        <span className="flex shrink-0 items-center gap-1">
          {urls[kind] ? (
            <button type="button" disabled={!!busy} onClick={() => remove(kind)} className="vx-press rounded-sm px-2 py-2 vx-body-md-medium text-muted hover:bg-subtle hover:text-fg">
              Remove
            </button>
          ) : null}
          <label className={cx("vx-press cursor-pointer rounded-sm px-2 py-2 vx-body-md-strong text-fg hover:bg-subtle", busy && "pointer-events-none opacity-60")}>
            {busy === kind ? "Uploading…" : urls[kind] ? "Change" : "Upload"}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload(kind, e.target.files?.[0] ?? undefined)} />
          </label>
        </span>
      ) : null}
    </div>
  );

  return (
    <Card id="images" title="Images" note="Shown on the event page, in links people share and beside the event's name.">
      {row("cover", "Cover photo", "Wide image, at least 1600 × 900. Under 5 MB.")}
      {row("logo", "Logo", "Square image, at least 400 × 400. Under 2 MB. Without one, the cover is used.")}
      {error ? <p className="pt-2 vx-caption text-danger-fg">{error}</p> : null}
    </Card>
  );
}

/** USSD voting: on/off straight away, and the dial code once the event is published. */
function UssdCard({ data }: { data: SettingsData }) {
  const [on, setOn] = useState(data.ussdEnabled ?? false);
  const [code, setCode] = useState(data.ussdCode ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const dial = code ? dialString(data.ussdBase ?? "*800#", code) : null;
  return (
    <Card id="ussd" title="USSD" note="Voters without data dial a short code, enter a contestant's code and pay with mobile money.">
      <Toggle
        label="Take votes by USSD"
        note="Same price and limits as the web. Mobile money only (MTN, Telecel, AT)."
        checked={on}
        fixed={!data.ussdAllowed && !on}
        onChange={
          data.canEdit && !busy && (data.ussdAllowed || on)
            ? (v) => {
                setOn(v);
                setError(null);
                start(async () => {
                  const r = await setUssd(data.id, v);
                  if (r.error) {
                    setOn(!v);
                    setError(r.error);
                  } else setCode(r.code ?? null);
                });
              }
            : undefined
        }
      />
      {error ? <p className="vx-caption text-danger-fg">{error}</p> : null}
      {!data.ussdAllowed ? (
        <div className="mt-3 flex items-start gap-3 rounded-md bg-subtle p-4">
          <Icon name="lock" size={20} className="mt-px shrink-0 text-muted" />
          <p className="vx-body-md text-fg">USSD is not on for your organisation yet. Ask Votex to switch it on, then turn it on here.</p>
        </div>
      ) : null}
      {on && data.ussdAllowed ? (
        <div className="mt-3 flex items-start gap-3 rounded-md bg-subtle p-4 md:bg-subtle">
          <Icon name="phone" size={20} className="mt-px shrink-0 text-muted" />
          <div className="flex min-w-0 flex-col gap-1">
            {dial ? (
              <>
                <p className="vx-body-md text-fg">
                  Voters dial <span className="vx-body-md-strong tabular">{dial}</span> and enter a contestant&apos;s code.
                </p>
                <p className="vx-caption text-muted">Put it on posters with each contestant&apos;s code. The code stays with this event until 30 days after voting closes.</p>
              </>
            ) : (
              <p className="vx-body-md text-fg">You get a USSD code when you publish the event.</p>
            )}
            {data.ussdReady ? null : <p className="vx-caption text-muted">USSD voting starts once Votex connects its USSD number. You can switch it on now.</p>}
          </div>
        </div>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Danger zone: close voting (live or paused), delete (drafts, owners)
// ---------------------------------------------------------------------------

function DangerZone({ data, onClosed, onDeleted }: { data: SettingsData; onClosed: () => void; onDeleted: () => void }) {
  const [dialog, setDialog] = useState<null | "close" | "delete">(null);
  const close = useCallback(() => setDialog(null), []);
  const canClose = data.canEdit && (data.status === "live" || data.status === "paused");
  if (!canClose && !data.canDelete) return null;

  return (
    <Card id="danger" title="Danger zone" tone="danger">
      <div className="-mt-2 flex flex-col">
        {canClose ? (
          <DangerRow
            title="Close voting now"
            line="Voting stops straight away and results become final. You cannot open it again."
            action="Close voting"
            onClick={() => setDialog("close")}
          />
        ) : null}
        {data.canDelete ? (
          <DangerRow title="Delete event" line="Removes this draft with its categories and contestants. You cannot undo this." action="Delete event" onClick={() => setDialog("delete")} />
        ) : null}
      </div>
      {dialog === "close" ? (
        <CloseDialog
          eventId={data.id}
          onClose={close}
          onDone={() => {
            setDialog(null);
            onClosed();
          }}
        />
      ) : null}
      {dialog === "delete" ? <DeleteDialog eventId={data.id} name={data.name} onClose={close} onDone={onDeleted} /> : null}
    </Card>
  );
}

function DangerRow({ title, line, action, onClick }: { title: string; line: string; action: string; onClick: () => void }) {
  return (
    <div className="flex flex-col gap-3 border-t border-border py-4 first:border-t-0 first:pt-2 last:pb-0 md:flex-row md:items-center md:gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="vx-body-md-strong text-fg">{title}</p>
        <p className="vx-caption text-muted">{line}</p>
      </div>
      <Button size="md" variant="secondary" className="shrink-0 border-danger-fg/40 text-danger-fg hover:bg-danger-bg max-md:h-12 max-md:w-full" onClick={onClick}>
        {action}
      </Button>
    </div>
  );
}

function CloseDialog({ eventId, onClose, onDone }: { eventId: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const short = reason.trim().length < 3;
  const submit = () => {
    setTried(true);
    if (short) return;
    start(async () => {
      const r = await closeVoting(eventId, reason);
      if (r.error) setError(r.error);
      else onDone();
    });
  };
  return (
    <Modal
      title="Close voting now?"
      description="Voting stops straight away and results become final. Voters can no longer pay. You cannot open it again."
      onClose={onClose}
      role="alertdialog"
      actions={
        <>
          <Button size="md" className="max-lg:h-14" busy={busy} onClick={submit}>
            Close voting
          </Button>
          <Button size="md" variant="secondary" className="max-lg:h-12 max-lg:border-0" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <TextField
        label="Reason"
        valueSize="md"
        autoFocus
        value={reason}
        maxLength={300}
        onChange={(e) => {
          setReason(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder="Show night is over"
        error={error ?? (tried && short ? "Enter a reason." : undefined)}
        helper="Saved in Activity with your name and the time."
      />
    </Modal>
  );
}

function DeleteDialog({ eventId, name, onClose, onDone }: { eventId: string; name: string; onClose: () => void; onDone: () => void }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const match = typed.trim() === name;
  const submit = () => {
    if (!match) return;
    start(async () => {
      const r = await deleteEvent(eventId, typed);
      if (r.error) setError(r.error);
      else onDone();
    });
  };
  return (
    <Modal
      title="Delete this event?"
      description="This removes the draft with its categories and contestants. You cannot undo this."
      onClose={onClose}
      role="alertdialog"
      actions={
        <>
          <Button size="md" className="bg-danger-fg! text-white! max-lg:h-14" busy={busy} disabled={!match} onClick={submit}>
            Delete event
          </Button>
          <Button size="md" variant="secondary" className="max-lg:h-12 max-lg:border-0" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <TextField
        label={`Type "${name}" to confirm`}
        valueSize="md"
        autoFocus
        autoComplete="off"
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        error={error ?? undefined}
      />
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Reason for a logged change
// ---------------------------------------------------------------------------

function ReasonDialog({ ask, onAnswer, onCancel }: { ask: Ask; onAnswer: (r: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const short = reason.trim().length < 3;
  const submit = () => {
    setTried(true);
    if (!short) onAnswer(reason.trim());
  };
  return (
    <Modal
      title={ask.title}
      description={ask.description}
      onClose={onCancel}
      actions={
        <>
          <Button size="md" className="max-lg:h-14" onClick={submit}>
            Save change
          </Button>
          <Button size="md" variant="secondary" className="max-lg:h-12 max-lg:border-0" onClick={onCancel}>
            Cancel
          </Button>
        </>
      }
    >
      <TextField
        label="Reason"
        valueSize="md"
        autoFocus
        value={reason}
        maxLength={300}
        onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder={ask.placeholder}
        error={tried && short ? "Enter a reason." : undefined}
        helper="Saved in Activity with your name and the time."
      />
    </Modal>
  );
}

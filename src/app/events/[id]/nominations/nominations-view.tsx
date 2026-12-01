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
import { reject, reopen, shortlist } from "./actions";

// Figma O8 · Nominations review. Desktop: chips, the list and one nomination beside it. Phones: the list,
// then one nomination full screen with Shortlist pinned. Bulk: tick rows and shortlist or reject together.

export type NominationItem = {
  id: string;
  reference: string;
  name: string;
  category: string;
  categoryId: string;
  status: "to_review" | "shortlisted" | "rejected" | "merged";
  when: string;
  by: string;
  dupes: number;
  note: string | null;
  details: { label: string; value: string; url: string | null; photo: boolean }[];
};

type Props = {
  eventId: string;
  filter: "to_review" | "shortlisted" | "rejected" | "maybe_same";
  query: string;
  counts: { toReview: number; shortlisted: number; rejected: number; maybeSame: number; total: number };
  statusLine: string;
  items: NominationItem[];
  count: number;
  page: number;
  pageSize: number;
  selected: string | null;
  canEdit: boolean;
  notSetUp: boolean;
};

export function NominationsView(p: Props) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(p.query);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rejecting, setRejecting] = useState<string[] | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const current = p.items.find((x) => x.id === p.selected) ?? null;
  const desktopCurrent = current ?? p.items[0] ?? null;
  const base = `/events/${p.eventId}/nominations`;

  const href = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    return `${path}${next.size ? `?${next}` : ""}`;
  };

  useEffect(() => {
    if (q === p.query) return;
    const t = setTimeout(() => router.replace(href({ q: q.trim() || null, page: null, n: null }), { scroll: false }), 250);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const act = (fn: () => Promise<{ error?: string; done?: number }>, ok: string) =>
    start(async () => {
      const r = await fn();
      if (r.error) setToast({ type: "error", text: r.error });
      else {
        setToast({ type: "success", text: ok });
        setPicked(new Set());
        router.replace(href({ n: null }), { scroll: false });
        router.refresh();
      }
    });

  const doShortlist = (ids: string[]) => act(() => shortlist(p.eventId, ids), ids.length === 1 ? "Shortlisted. They are now a contestant." : `${ids.length} shortlisted. They are now contestants.`);

  const chips: { key: Props["filter"]; label: string; n: number }[] = [
    { key: "to_review", label: "To review", n: p.counts.toReview },
    { key: "shortlisted", label: "Shortlisted", n: p.counts.shortlisted },
    { key: "rejected", label: "Rejected", n: p.counts.rejected },
    { key: "maybe_same", label: "Maybe same", n: p.counts.maybeSame },
  ];

  const detail = (n: NominationItem, phone = false) => (
    <div className={cx("flex flex-col", !phone && "rounded-lg border border-border bg-bg p-6")}>
      <div className="flex items-center gap-3">
        {n.details.find((d) => d.photo && d.url) ? (
          // eslint-disable-next-line @next/next/no-img-element -- private file via a signed link
          <img src={n.details.find((d) => d.photo && d.url)!.url!} alt="" className="size-14 rounded-full object-cover" />
        ) : (
          <span aria-hidden className="grid size-14 place-items-center rounded-full bg-subtle vx-body-md-strong text-muted">
            {n.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
          </span>
        )}
        <div className="flex min-w-0 flex-col">
          <h2 className="truncate vx-heading-lg text-fg">{n.name}</h2>
          <p className="truncate vx-body-md text-muted">{n.category}</p>
        </div>
      </div>
      {n.dupes > 0 && n.status === "to_review" ? (
        <div className="mt-4 flex items-start gap-3 rounded-md bg-warning-bg p-4">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
          <p className="flex-1 vx-body-md text-fg">
            <span className="vx-body-md-strong">May be the same as {n.dupes === 1 ? "1 other" : `${n.dupes} others`}</span> in {n.category}. Compare before you shortlist.
          </p>
        </div>
      ) : null}
      {n.status === "rejected" && n.note ? <p className="mt-4 rounded-md bg-subtle p-3 vx-body-md text-muted">Rejected: {n.note}</p> : null}
      <dl className="mt-4 flex flex-col">
        {n.details.map((d) => (
          <div key={d.label} className="flex flex-col gap-0.5 border-b border-border py-3 md:flex-row md:gap-4">
            <dt className="vx-caption text-muted md:w-36 md:shrink-0 md:vx-body-md">{d.label}</dt>
            <dd className="min-w-0 vx-body-md text-fg break-words">
              {d.url ? (
                <a href={d.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                  {d.photo ? "Open photo" : d.value}
                </a>
              ) : (
                <span className="whitespace-pre-line">{d.value}</span>
              )}
            </dd>
          </div>
        ))}
        <div className="flex flex-col gap-0.5 border-b border-border py-3 md:flex-row md:gap-4">
          <dt className="vx-caption text-muted md:w-36 md:shrink-0 md:vx-body-md">Nominated by</dt>
          <dd className="vx-body-md text-fg">{n.by}</dd>
        </div>
        <div className="flex flex-col gap-0.5 py-3 md:flex-row md:gap-4">
          <dt className="vx-caption text-muted md:w-36 md:shrink-0 md:vx-body-md">Received</dt>
          <dd className="vx-body-md text-fg">
            {n.when} · {n.reference}
          </dd>
        </div>
      </dl>
      {p.canEdit ? (
        <div className={cx("flex items-center gap-2", phone ? "sticky bottom-0 mt-auto flex-col border-t border-border bg-bg pt-4 pb-[max(16px,env(safe-area-inset-bottom))]" : "mt-4")}>
          {n.status === "to_review" ? (
            <>
              {n.dupes > 0 ? (
                <Link href={`${base}/compare?n=${n.id}`} className={cx(buttonClass({ variant: phone ? "quiet" : "secondary", size: "md" }), phone && "order-2")}>
                  Compare {n.dupes + 1}
                </Link>
              ) : null}
              <span className="flex-1 max-md:hidden" />
              <button type="button" onClick={() => setRejecting([n.id])} className={cx("vx-press h-11 rounded-sm px-4 vx-body-md-strong text-fg hover:bg-subtle", phone && "order-3")}>
                Reject
              </button>
              <Button size={phone ? "lg" : "md"} block={phone} busy={pending} onClick={() => doShortlist([n.id])} className={phone ? "order-1" : undefined}>
                Shortlist
              </Button>
            </>
          ) : n.status === "rejected" ? (
            <Button variant="secondary" size="md" busy={pending} onClick={() => act(() => reopen(p.eventId, n.id), "Back in To review")}>
              Move back to review
            </Button>
          ) : n.status === "shortlisted" ? (
            <p className="vx-body-md text-muted">Shortlisted: now a contestant in {n.category}.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  // Phones: one nomination full screen.
  if (current)
    return (
      <>
        <div className="flex min-h-[calc(100dvh-60px)] flex-col px-5 pt-4 md:hidden">
          <Link href={href({ n: null })} className="-ml-2 mb-3 flex h-10 items-center gap-1 self-start rounded-sm px-2 vx-body-md-medium text-fg">
            <Icon name="chevron-left" size={20} />
            {p.items.indexOf(current) + 1} of {p.count}
          </Link>
          {detail(current, true)}
        </div>
        <div className="max-md:hidden">{page(desktopCurrent)}</div>
        {dialogs()}
      </>
    );

  return (
    <>
      {page(desktopCurrent)}
      {dialogs()}
    </>
  );

  function page(sel: NominationItem | null) {
    return (
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-24 md:px-8 md:pt-8">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="vx-heading-xl text-fg">Nominations</h1>
            <p className="vx-body-md text-muted">{p.statusLine}</p>
          </div>
          {p.canEdit ? (
            <ButtonLink href={`${base}/form`} variant="secondary" size="md">
              Edit form
            </ButtonLink>
          ) : null}
        </div>
        {toast ? <Toast type={toast.type} message={toast.text} /> : null}
        {p.notSetUp ? (
          <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4">
            <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
            <p className="flex-1 vx-body-md text-fg">
              <span className="vx-body-md-strong">Nominations are not open.</span> Set when they open and close, and who can nominate.
            </p>
            {p.canEdit ? (
              <ButtonLink href={`${base}/form?tab=who`} size="md" variant="secondary">
                Set up
              </ButtonLink>
            ) : null}
          </div>
        ) : null}
        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
          {chips.map((c) => (
            <Link
              key={c.key}
              href={href({ f: c.key === "to_review" ? null : c.key, n: null, page: null })}
              scroll={false}
              aria-current={p.filter === c.key ? "page" : undefined}
              className={cx("vx-press flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 vx-body-md-medium whitespace-nowrap", p.filter === c.key ? "bg-primary text-on-primary" : "border border-border-strong text-fg hover:bg-subtle")}
            >
              {c.label} {c.n}
            </Link>
          ))}
        </div>

        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <section className="flex min-w-0 flex-col gap-2 md:rounded-lg md:border md:border-border md:bg-bg md:p-2">
            <SearchField value={q} onValueChange={setQ} label="Search nominations" placeholder="Search nominations" />
            {picked.size > 0 && p.canEdit ? (
              <div className="flex items-center gap-2 rounded-md bg-subtle p-2 pl-3">
                <span className="flex-1 vx-body-md-strong text-fg">{picked.size} selected</span>
                <button type="button" onClick={() => setRejecting([...picked])} className="vx-press h-9 rounded-sm px-3 vx-body-md-strong text-fg hover:bg-bg">
                  Reject
                </button>
                <Button size="md" busy={pending} onClick={() => doShortlist([...picked])}>
                  Shortlist {picked.size}
                </Button>
              </div>
            ) : null}
            {p.items.length === 0 ? (
              <p className="px-4 py-14 text-center vx-body-md text-muted">{p.query ? "Nothing matches." : p.filter === "to_review" ? "Nothing to review. New nominations show here." : "None yet."}</p>
            ) : (
              <ul className="flex flex-col">
                {p.items.map((n) => {
                  const on = sel?.id === n.id;
                  return (
                    <li key={n.id} className={cx("flex items-center gap-2 rounded-md", on && "lg:bg-subtle")}>
                      {p.canEdit && n.status === "to_review" ? (
                        <input
                          type="checkbox"
                          aria-label={`Select ${n.name}`}
                          checked={picked.has(n.id)}
                          onChange={(e) =>
                            setPicked((s) => {
                              const x = new Set(s);
                              if (e.target.checked) x.add(n.id);
                              else x.delete(n.id);
                              return x;
                            })
                          }
                          className="ml-2 size-5 shrink-0 accent-[var(--vx-color-primary)] max-md:hidden"
                        />
                      ) : null}
                      <Link href={href({ n: n.id })} scroll={false} className="flex min-w-0 flex-1 items-center gap-3 border-b border-border px-2 py-3 md:border-0">
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate vx-body-md-strong text-fg">{n.name}</span>
                          <span className="truncate vx-caption text-muted">
                            {n.category} · {n.when}
                          </span>
                        </span>
                        {n.dupes > 0 && n.status === "to_review" ? (
                          <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm bg-warning-bg px-2 vx-caption-medium text-warning-fg">
                            <span aria-hidden className="size-1.5 rounded-full bg-current" />
                            Maybe same
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {p.count > p.pageSize ? (
              <div className="flex items-center justify-between gap-2 px-2 py-2">
                <span className="vx-caption text-muted">
                  {p.page * p.pageSize + 1}–{Math.min(p.count, (p.page + 1) * p.pageSize)} of {p.count}
                </span>
                <span className="flex gap-2">
                  {p.page > 0 ? (
                    <Link href={href({ page: String(p.page - 1), n: null })} className={buttonClass({ variant: "secondary", size: "md" })}>
                      Previous
                    </Link>
                  ) : null}
                  {(p.page + 1) * p.pageSize < p.count ? (
                    <Link href={href({ page: String(p.page + 1), n: null })} className={buttonClass({ variant: "secondary", size: "md" })}>
                      Next
                    </Link>
                  ) : null}
                </span>
              </div>
            ) : null}
          </section>
          <section className="hidden min-w-0 lg:block">{sel ? detail(sel) : <p className="py-20 text-center vx-body-md text-muted">Choose a nomination to read it.</p>}</section>
        </div>
      </div>
    );
  }

  function dialogs() {
    return rejecting ? (
      <RejectDialog
        count={rejecting.length}
        onClose={() => setRejecting(null)}
        onConfirm={(note) => {
          const ids = rejecting;
          setRejecting(null);
          act(() => reject(p.eventId, ids, note), ids.length === 1 ? "Rejected" : `${ids.length} rejected`);
        }}
      />
    ) : null;
  }
}

function RejectDialog({ count, onClose, onConfirm }: { count: number; onClose: () => void; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <Modal
      role="alertdialog"
      title={count === 1 ? "Reject this nomination?" : `Reject ${count} nominations?`}
      description="The nominator is not told. You can move it back to review later."
      onClose={onClose}
      actions={
        <Button block data-primary onClick={() => onConfirm(note)}>
          Reject
        </Button>
      }
    >
      <TextField label="Note for your team (optional)" value={note} onChange={(e) => setNote(e.target.value)} valueSize="md" maxLength={300} placeholder="Not a new artiste" />
    </Modal>
  );
}

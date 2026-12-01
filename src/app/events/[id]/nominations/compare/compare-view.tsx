"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { merge } from "../actions";

type Item = { id: string; name: string; received: string; rows: { label: string; value: string }[] };

export function CompareView({ eventId, items, initial, canEdit }: { eventId: string; items: Item[]; initial: string; canEdit: boolean }) {
  const router = useRouter();
  const [keep, setKeep] = useState(items.some((x) => x.id === initial) ? initial : items[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const back = `/events/${eventId}/nominations`;

  if (items.length < 2)
    return (
      <div className="mx-auto flex max-w-[600px] flex-col items-center gap-3 px-5 py-20 text-center">
        <p className="vx-heading-md text-fg">Nothing to compare</p>
        <p className="vx-body-md text-muted">These nominations were already merged or reviewed.</p>
        <ButtonLink href={back} size="md" className="mt-3">
          Back to nominations
        </ButtonLink>
      </div>
    );

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-5 pt-6 pb-24 md:px-8 md:pt-8">
      <div className="flex flex-col gap-1">
        <h1 className="vx-heading-xl text-fg">These may be the same person</h1>
        <p className="vx-body-md text-muted">Pick the details to keep. All {items.length} nominations count as one.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {items.map((x) => {
          const on = keep === x.id;
          return (
            <label key={x.id} className={cx("flex cursor-pointer flex-col rounded-lg bg-bg p-5", on ? "border-2 border-fg p-[19px]" : "border border-border")}>
              <input type="radio" name="keep" className="sr-only" checked={on} onChange={() => setKeep(x.id)} />
              <span className="flex items-start gap-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="vx-body-lg-strong text-fg">{x.name}</span>
                  <span className="vx-caption text-muted">Received {x.received}</span>
                </span>
                {on ? <span className="rounded-sm bg-subtle px-2 py-1 vx-caption-medium text-fg">Keep this</span> : null}
              </span>
              <dl className="mt-3 flex flex-col">
                {x.rows.map((r) => (
                  <div key={r.label} className="flex gap-3 border-t border-border py-2.5">
                    <dt className="w-28 shrink-0 vx-caption text-muted">{r.label}</dt>
                    <dd className="min-w-0 vx-body-md text-fg break-words">{r.value}</dd>
                  </div>
                ))}
              </dl>
            </label>
          );
        })}
      </div>
      <div className="flex items-start gap-3 rounded-md bg-info-bg p-4">
        <Icon name="alert" size={20} className="mt-px shrink-0 text-info-fg" />
        <div className="flex flex-col gap-0.5">
          <p className="vx-body-md-strong text-fg">Merging is safe</p>
          <p className="vx-caption text-muted">We keep every record and log the merge in Activity. Merged nominations can be moved back to review.</p>
        </div>
      </div>
      {error ? <Toast type="error" message={error} /> : null}
      <div className="flex items-center justify-between gap-3">
        <ButtonLink href={back} variant="secondary" size="md">
          Not the same
        </ButtonLink>
        {canEdit ? (
          <Button
            size="md"
            busy={pending}
            onClick={() =>
              start(async () => {
                const r = await merge(
                  eventId,
                  keep,
                  items.filter((x) => x.id !== keep).map((x) => x.id),
                );
                if (r.error) setError(r.error);
                else {
                  router.push(`${back}?n=${keep}`);
                  router.refresh();
                }
              })
            }
          >
            Merge into one
          </Button>
        ) : null}
      </div>
    </div>
  );
}

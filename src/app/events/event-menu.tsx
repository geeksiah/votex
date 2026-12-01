"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Icon, type IconName } from "@/components/ui/icon";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { deleteEvent } from "./[id]/settings/actions";
import { duplicateEvent } from "./actions";
import type { EventListItem } from "./events-view";

// "…" on each event card: open, continue setup, preview or view the page, settings, duplicate, delete a draft.
export function EventMenu({ event: e, slug, canManage, className }: { event: EventListItem; slug: string | null; canManage: boolean; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "menu" | "delete">(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const base = `/events/${e.id}`;
  const items: { href: string; label: string; icon: IconName; external?: boolean }[] = [
    ...(e.status === "draft" && e.setupStep !== null ? [{ href: `${base}/setup`, label: "Continue setup", icon: "list" as const }] : []),
    { href: `${base}/overview`, label: e.status === "draft" ? "Overview and publish" : "Overview", icon: "home" },
    ...(slug ? [{ href: `/${slug}`, label: e.status === "draft" ? "Preview event page" : "View event page", icon: "eye" as const, external: true }] : []),
    { href: `${base}/share`, label: "Share & embed", icon: "share" },
    { href: `${base}/settings`, label: "Edit details and settings", icon: "settings" },
  ];

  return (
    <>
      <button
        type="button"
        aria-label={`More for ${e.name}`}
        onClick={() => setOpen("menu")}
        className={cx("vx-press grid size-10 place-items-center rounded-full bg-bg/90 text-fg shadow-sm backdrop-blur transition-colors hover:bg-bg", className)}
      >
        <Icon name="more" size={20} />
      </button>
      {open === "menu" ? (
        <Modal title={e.name} onClose={() => setOpen(null)}>
          <nav aria-label="Event actions" className="-mx-3 flex flex-col">
            {items.map((it) => (
              <Link
                key={it.href}
                href={it.href}
                target={it.external ? "_blank" : undefined}
                onClick={() => setOpen(null)}
                className="vx-press flex h-12 items-center gap-3 rounded-sm px-3 vx-body-lg-medium text-fg hover:bg-subtle"
              >
                <Icon name={it.icon} size={20} className="text-muted" />
                <span className="flex-1">{it.label}</span>
                {it.external ? <Icon name="external" size={16} className="text-muted" /> : null}
              </Link>
            ))}
            {canManage ? (
              <>
                <span aria-hidden className="mx-3 my-2 h-px bg-border" />
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await duplicateEvent(e.id);
                      if (r.error) setError(r.error);
                      else {
                        setOpen(null);
                        router.push(`/events/${r.id}/overview`);
                      }
                    })
                  }
                  className="vx-press flex h-12 items-center gap-3 rounded-sm px-3 text-left vx-body-lg-medium text-fg hover:bg-subtle disabled:opacity-60"
                >
                  <Icon name="copy" size={20} className="text-muted" />
                  <span className="flex-1">{pending ? "Copying…" : "Duplicate"}</span>
                </button>
                {e.status === "draft" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setTyped("");
                      setOpen("delete");
                    }}
                    className="vx-press flex h-12 items-center gap-3 rounded-sm px-3 text-left vx-body-lg-medium text-danger-fg hover:bg-subtle"
                  >
                    <Icon name="trash" size={20} />
                    Delete draft
                  </button>
                ) : null}
              </>
            ) : null}
            {error ? <Toast type="error" message={error} className="mx-3 mt-2" /> : null}
          </nav>
        </Modal>
      ) : null}
      {open === "delete" ? (
        <Modal
          role="alertdialog"
          title="Delete this draft?"
          description="This removes the draft with its categories and contestants. You cannot undo this."
          onClose={() => setOpen(null)}
          actions={
            <>
              <Button
                size="md"
                className="bg-danger-fg! text-white! max-lg:h-14"
                busy={pending}
                disabled={typed.trim() !== e.name}
                onClick={() =>
                  start(async () => {
                    const r = await deleteEvent(e.id, typed);
                    if (r.error) setError(r.error);
                    else {
                      setOpen(null);
                      router.refresh();
                    }
                  })
                }
              >
                Delete draft
              </Button>
              <Button size="md" variant="secondary" className="max-lg:h-12 max-lg:border-0" onClick={() => setOpen(null)}>
                Cancel
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <TextField label={`Type "${e.name}" to confirm`} valueSize="md" autoFocus autoComplete="off" value={typed} onChange={(x) => setTyped(x.target.value)} />
            {error ? <Toast type="error" message={error} /> : null}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

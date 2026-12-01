"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Toast } from "@/components/ui/toast";
import { setDidNotPerform, submitCategory } from "../../../actions";

export function SubmitBar({ judgeId, categoryId, categoryName, scored, missing }: { judgeId: string; categoryId: string; categoryName: string; scored: number; missing: { id: string; label: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const back = `/judge/${judgeId}/${categoryId}`;

  return (
    <>
      {missing.length ? (
        <div className="flex items-start gap-3 rounded-md bg-warning-bg p-4">
          <Icon name="alert" size={20} className="mt-px shrink-0 text-warning-fg" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="vx-body-md-strong text-fg">
              {missing.length} {missing.length === 1 ? "entry has" : "entries have"} no score
            </p>
            <p className="vx-caption text-fg">{missing.map((m) => m.label).join(", ")}. Score {missing.length === 1 ? "it" : "them"}, or mark {missing.length === 1 ? "it" : "them"} &ldquo;Did not perform&rdquo;.</p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {missing.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await setDidNotPerform(judgeId, categoryId, m.id, true);
                        if (r.error) setError(r.error);
                        else router.refresh();
                      })
                    }
                    className="vx-press inline-flex h-9 items-center rounded-sm border border-border-strong bg-bg px-3 vx-caption-medium text-fg hover:bg-subtle"
                  >
                    {m.label.replace(/ \(.*\)$/, "")} did not perform
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {error ? <Toast type="error" message={error} /> : null}
      <div className="fixed inset-x-0 bottom-0 flex flex-col-reverse gap-2 border-t border-border bg-bg px-6 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] md:static md:flex-row md:items-center md:border-0 md:p-0">
        <ButtonLink href={back} variant="secondary" size="md" className="max-md:h-12">
          Back to scoring
        </ButtonLink>
        <span className="flex-1" />
        <Button
          size="md"
          className="max-md:h-14"
          busy={pending}
          disabled={missing.length > 0}
          onClick={() =>
            start(async () => {
              const r = await submitCategory(judgeId, categoryId);
              if (r.error) setError(r.error);
              else router.replace(`/judge?done=${encodeURIComponent(categoryName)}`);
            })
          }
        >
          Submit {scored} {scored === 1 ? "score" : "scores"}
        </Button>
      </div>
    </>
  );
}

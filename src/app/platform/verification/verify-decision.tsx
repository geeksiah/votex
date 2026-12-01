"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { Toast } from "@/components/ui/toast";
import { decideVerification } from "../actions";

export function VerifyDecision({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = (d: "verified" | "more_needed" | "rejected") =>
    start(async () => {
      const r = await decideVerification(tenantId, d, note);
      if (r.error) setError(r.error);
      else {
        setNote("");
        router.push("/platform/verification");
        router.refresh();
      }
    });
  return (
    <div className="flex flex-col gap-3">
      <TextField label="Note to the client (if you ask for more or reject)" value={note} onChange={(e) => setNote(e.target.value)} valueSize="md" placeholder="The certificate photo is blurred. Please upload a clear one." />
      {error ? <Toast type="error" message={error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="md" busy={pending} onClick={() => go("more_needed")}>
          Ask for more
        </Button>
        <button type="button" disabled={pending} onClick={() => go("rejected")} className="vx-press rounded-sm px-2 py-2 vx-body-md-strong text-danger-fg">
          Reject
        </button>
        <span className="flex-1" />
        <Button size="md" busy={pending} onClick={() => go("verified")}>
          Approve
        </Button>
      </div>
    </div>
  );
}

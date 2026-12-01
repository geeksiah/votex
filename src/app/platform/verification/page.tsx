import type { Metadata } from "next";
import Link from "next/link";
import { PageHead, PlatformShell, page } from "@/components/platform/platform-shell";
import { cx } from "@/lib/cx";
import { requireStaff } from "@/lib/platform";
import { dateTime } from "@/lib/when";
import { VerifyDecision } from "./verify-decision";

export const metadata: Metadata = { title: "Verification" };
export const dynamic = "force-dynamic";

// P3 · Verification: clients waiting, oldest first, with their details and documents side by side.
export default async function VerificationPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  const { db, staff } = await requireStaff("verify");
  const { data: rows } = await db
    .from("tenants")
    .select("id, name, verification, verification_submitted_at, payout_label, country")
    .eq("verification_status", "waiting")
    .order("verification_submitted_at", { ascending: true })
    .limit(200);
  const list = rows ?? [];
  const pick = list.find((r) => r.id === c) ?? list[0];
  let docs: { label: string; url: string | null; pdf: boolean }[] = [];
  let ownerEmail = "";
  if (pick) {
    const v = (pick.verification ?? {}) as Record<string, string>;
    docs = await Promise.all(
      (
        [
          ["certificate_path", "Business certificate"],
          ["id_path", `${v.id_type ?? "ID"} · front`],
        ] as const
      )
        .filter(([k]) => v[k])
        .map(async ([k, label]) => {
          const { data } = await db.storage.from("verification-docs").createSignedUrl(v[k]!, 3600);
          return { label, url: data?.signedUrl ?? null, pdf: v[k]!.toLowerCase().endsWith(".pdf") };
        }),
    );
    const { data: owner } = await db.from("tenant_members").select("user_id").eq("tenant_id", pick.id).eq("role", "owner").limit(1).maybeSingle();
    if (owner) ownerEmail = (await db.auth.admin.getUserById(owner.user_id)).data.user?.email ?? "";
  }

  return (
    <PlatformShell staff={staff} active="verification">
      <div className={page}>
        <PageHead title="Verification" line={`${list.length} waiting · usually checked within one working day`} />
        {list.length === 0 ? (
          <p className="rounded-lg border border-border bg-bg px-6 py-14 text-center vx-body-md text-muted">Nobody is waiting. New requests show here when organisers send their details.</p>
        ) : (
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
            <ul className="flex flex-col rounded-lg border border-border bg-bg p-2 lg:w-[290px] lg:shrink-0">
              {list.map((r) => (
                <li key={r.id}>
                  <Link href={`/platform/verification?c=${r.id}`} className={cx("flex flex-col gap-0.5 rounded-md px-3 py-3", r.id === pick?.id ? "bg-subtle" : "hover:bg-subtle/60")}>
                    <span className="vx-body-md-strong text-fg">{r.name}</span>
                    <span className="vx-caption text-muted">
                      {((r.verification ?? {}) as Record<string, string>).town ?? r.country} · sent {r.verification_submitted_at ? dateTime(r.verification_submitted_at) : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {pick ? (
              <section className="flex min-w-0 flex-1 flex-col gap-4 rounded-lg border border-border bg-bg p-5 md:p-6">
                <h2 className="vx-heading-lg text-fg">{pick.name}</h2>
                <p className="vx-body-md text-muted">{[((pick.verification ?? {}) as Record<string, string>).owner_name ? `Owner ${(pick.verification as Record<string, string>).owner_name}` : null, ownerEmail, ((pick.verification ?? {}) as Record<string, string>).town].filter(Boolean).join(" · ")}</p>
                {(() => {
                  const v = (pick.verification ?? {}) as Record<string, string>;
                  return [
                    ["Business name", v.business_name ?? "—"],
                    ["Business registration", v.registration_number ?? "Not given"],
                    [`Owner's ${v.id_type ?? "ID"}`, v.id_number ?? "—"],
                    ["Payout account", pick.payout_label ?? "Not added yet"],
                  ].map(([k, val]) => (
                    <div key={k} className="flex items-center gap-3 border-b border-border pb-3">
                      <span className="flex-1 vx-body-md-strong text-fg">{k}</span>
                      <span className="vx-body-md text-fg">{val}</span>
                    </div>
                  ));
                })()}
                <div className="grid grid-cols-2 gap-3">
                  {docs.map((d) =>
                    d.url ? (
                      <a key={d.label} href={d.url} target="_blank" rel="noreferrer" className="group flex flex-col gap-2">
                        {d.pdf ? (
                          <span className="grid aspect-[4/3] place-items-center rounded-md bg-subtle vx-caption text-muted">PDF · open</span>
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element -- private signed document
                          <img src={d.url} alt={d.label} className="aspect-[4/3] w-full rounded-md bg-subtle object-cover group-hover:opacity-90" />
                        )}
                        <span className="vx-caption text-muted">{d.label}</span>
                      </a>
                    ) : null,
                  )}
                </div>
                <VerifyDecision tenantId={pick.id} />
              </section>
            ) : null}
          </div>
        )}
      </div>
    </PlatformShell>
  );
}

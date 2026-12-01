import type { Metadata } from "next";
import Link from "next/link";
import { EventLogo } from "@/components/ui/badges";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { storageUrl } from "@/lib/event-metadata";
import { requireEvent } from "@/lib/organiser";
import { qrSvg } from "@/lib/qr";
import { supabaseEnv } from "@/lib/supabase/env";
import { PrintButton } from "./print-button";

// O16 · QR code sheet. A4, six cards a page (2 × 3) with a dashed edge to cut along. Contestant cards:
// photo, name, code and QR; category cards: name and QR. "Scan to vote" on every card. On screen the
// pages show as paper with a Print button; "Save as PDF" in the print window downloads them.
export const metadata: Metadata = { title: "QR codes" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX = 300;

type Card = { id: string; title: string; caption: string | null; code: string | null; photoUrl: string | null; url: string; qr: string };

function pickIds(v: string | undefined): string[] | "all" {
  if (!v || v === "all") return "all";
  return v.split(",").filter((x) => UUID.test(x)).slice(0, MAX);
}

export default async function PrintPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ids?: string; cats?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, event } = await requireEvent(id, `/events/${id}/share`);
  const back = `/events/${id}/share`;
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
  const forCategories = sp.cats !== undefined && sp.ids === undefined;
  const wanted = pickIds(forCategories ? sp.cats : sp.ids);
  const election = event.type === "election";

  const [{ data: e }, { data: cats }] = await Promise.all([
    supabase.from("events").select("slug").eq("id", id).single<{ slug: string }>(),
    supabase.from("categories").select("id, name, visible").eq("event_id", id).is("deleted_at", null).order("position").order("created_at"),
  ]);
  if (!e) throw new Error("Event not found");
  const shownCats = (cats ?? []).filter((c) => c.visible !== false);
  const catName = new Map(shownCats.map((c) => [c.id as string, c.name as string]));
  const eventUrl = `${site}/${e.slug}`;

  let items: Omit<Card, "qr">[] = [];
  if (forCategories) {
    items = shownCats
      .filter((c) => wanted === "all" || wanted.includes(c.id))
      .map((c) => ({ id: c.id, title: c.name, caption: election ? "Position" : "Category", code: null, photoUrl: null, url: `${eventUrl}/c/${c.id}` }));
  } else {
    let q = supabase.from("contestants").select("id, name, code, photo_path, visible, category_entries(category_id)").eq("event_id", id).is("deleted_at", null).order("name");
    if (wanted !== "all") q = q.in("id", wanted);
    const { data: people } = await q;
    const env = supabaseEnv();
    items = (people ?? [])
      .filter((p) => p.visible !== false)
      .map((p) => {
        const cids = ((p.category_entries as unknown as { category_id: string }[]) ?? []).map((x) => x.category_id).filter((c) => catName.has(c));
        return {
          id: p.id,
          title: p.name,
          caption: cids.map((c) => catName.get(c)).join(", ") || null,
          code: p.code,
          photoUrl: p.photo_path && env ? storageUrl("contestant-photos", p.photo_path, env.url) : null,
          url: `${eventUrl}/v/${p.code}${cids.length === 1 ? `?c=${cids[0]}` : ""}`,
        };
      });
  }
  const capped = items.length > MAX;
  const cards: Card[] = await Promise.all(items.slice(0, MAX).map(async (c) => ({ ...c, qr: await qrSvg(c.url) })));
  const pages: Card[][] = [];
  for (let i = 0; i < cards.length; i += 6) pages.push(cards.slice(i, i + 6));
  const published = event.status !== "draft";

  return (
    <div className="min-h-dvh bg-subtle print:bg-white">
      <style>{`@page { size: A4; margin: 0; } @media print { html, body { background: #fff !important; } }`}</style>

      <header className="sticky top-0 z-10 border-b border-border bg-bg print:hidden">
        <div className="mx-auto flex h-16 max-w-[1080px] items-center gap-3 px-5 md:h-[72px] md:px-8">
          <Link href={back} aria-label="Back to Share & embed" className="vx-press -ml-2 grid size-10 shrink-0 place-items-center rounded-sm text-fg hover:bg-subtle">
            <Icon name="chevron-left" size={22} />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col">
            <h1 className="truncate vx-body-lg-strong text-fg">
              {cards.length} QR {cards.length === 1 ? "code" : "codes"}
            </h1>
            <p className="truncate vx-caption text-muted">
              A4 · 6 on a page<span className="max-md:hidden"> · choose &quot;Save as PDF&quot; to download</span>
            </p>
          </div>
          {published && cards.length ? <PrintButton /> : null}
        </div>
      </header>

      {!published ? (
        <Message title="Publish the event to share it." line="QR codes work once the event is published." back={back} />
      ) : cards.length === 0 ? (
        <Message title="Nothing to print" line="Choose some rows on Share & embed first." back={back} />
      ) : (
        <main className="flex flex-col items-center gap-6 py-6 print:block print:p-0">
          {capped ? <p className="vx-body-md text-muted print:hidden">Showing the first {MAX}. Print the rest in another batch.</p> : null}
          {/* Phones and tablets: the pages are scaled down to fit the screen; printing is always full size */}
          <div className="flex flex-col gap-6 max-md:[zoom:0.46] md:max-lg:[zoom:0.88] print:block print:[zoom:1]">
            {pages.map((page, pi) => (
              <section
                key={pi}
                aria-label={`Page ${pi + 1}`}
                className="grid h-[297mm] w-[210mm] grid-cols-2 grid-rows-3 gap-[6mm] bg-white p-[10mm] text-[#09090b] shadow-[0_2px_12px_rgb(0_0_0/0.08)] print:shadow-none [&:not(:last-child)]:break-after-page"
              >
                {page.map((c) => (
                  <QrCard key={c.id} card={c} event={{ name: event.name, logoUrl: event.logoUrl, accent: event.accent }} />
                ))}
              </section>
            ))}
          </div>
        </main>
      )}
    </div>
  );
}

function QrCard({ card, event }: { card: Card; event: { name: string; logoUrl: string | null; accent: string | null } }) {
  const initials = card.title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <article className="flex min-h-0 flex-col rounded-[3mm] border border-dashed border-[#d4d4d8] p-[6mm] break-inside-avoid">
      <div className="flex items-center gap-[2.5mm]">
        <EventLogo name={event.name} size={32} src={event.logoUrl} accent={event.accent} />
        <span className="truncate text-[10pt] text-[#52525b]">{event.name}</span>
      </div>
      <div className="mt-[5mm] flex min-h-0 flex-1 gap-[4mm]">
        <div className="flex min-w-0 flex-1 flex-col">
          {card.code ? (
            card.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- organiser uploads from Storage
              <img src={card.photoUrl} alt="" className="size-[17mm] rounded-[2.5mm] bg-[#f4f4f5] object-cover" />
            ) : (
              <span aria-hidden className="grid size-[17mm] place-items-center rounded-[2.5mm] bg-[#f4f4f5] text-[13pt] font-semibold text-[#a1a1aa]">
                {initials}
              </span>
            )
          ) : (
            <span className="text-[9pt] font-medium text-[#71717a]">{card.caption}</span>
          )}
          <p className="mt-[3mm] line-clamp-3 text-[14pt] leading-[1.2] font-semibold tracking-[-0.01em]">{card.title}</p>
          {card.code ? (
            <>
              {card.caption ? <p className="mt-[1mm] line-clamp-2 text-[9pt] leading-[1.3] text-[#71717a]">{card.caption}</p> : null}
              <p className="mt-[2mm] text-[10pt] text-[#52525b]">
                Code <span className="font-semibold tracking-[0.04em] text-[#09090b]">{card.code}</span>
              </p>
            </>
          ) : null}
          <p className="mt-auto text-[12pt] font-semibold">Scan to vote</p>
        </div>
        <div className="size-[40mm] shrink-0 [&>svg]:size-full" role="img" aria-label={`QR code for ${card.title}`} dangerouslySetInnerHTML={{ __html: card.qr }} />
      </div>
      <p className="mt-[3mm] truncate text-[8.5pt] text-[#71717a]">{card.url.replace(/^https?:\/\//, "")}</p>
    </article>
  );
}

function Message({ title, line, back }: { title: string; line: string; back: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-8 py-20 text-center">
      <span aria-hidden className="mb-2 grid size-16 place-items-center rounded-full bg-bg text-fg">
        <Icon name="qr" size={28} />
      </span>
      <h2 className="vx-heading-lg text-fg">{title}</h2>
      <p className="max-w-[360px] vx-body-lg text-muted">{line}</p>
      <ButtonLink href={back} variant="secondary" size="md" className="mt-4">
        Back to Share & embed
      </ButtonLink>
    </div>
  );
}

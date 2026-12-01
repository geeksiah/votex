import { getPublicEvent } from "@/lib/public-event";

// "Add to calendar" for the show night (B8 event detail).
export const dynamic = "force-dynamic";

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event } = await getPublicEvent(slug);
  const start = event.show.startsAt ? new Date(event.show.startsAt) : null;
  if (!start) return new Response("No date yet", { status: 404 });
  const end = event.show.endsAt ? new Date(event.show.endsAt) : new Date(start.getTime() + 3 * 3_600_000);
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Votex//Event//EN",
    "BEGIN:VEVENT",
    `UID:${event.id}@votex.eventpeepo.com`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(event.show.name ? `${event.name} · ${event.show.name}` : event.name)}`,
    event.show.venue ? `LOCATION:${esc([event.show.venue, event.show.address].filter(Boolean).join(", "))}` : null,
    `URL:${site}/${event.slug}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
  return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${event.slug}.ics"` } });
}

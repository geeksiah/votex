import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

// Share cards (O17b "Share card"): story 9:16 for WhatsApp status, square for Instagram, wide for link
// previews and X. Photo, name, category, code and the vote link on the event's colour.
export const CARD_SIZES = { story: [1080, 1920], square: [1080, 1080], wide: [1200, 630] } as const;
export type CardFormat = keyof typeof CARD_SIZES;

export type CardData = { name: string; code: string; photoUrl: string | null; categories: string[]; eventName: string; slug: string; accent: string | null };

let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 600; style: "normal" }[]> | null = null;
const loadFonts = () =>
  (fonts ??= Promise.all(
    ([400, 600] as const).map(async (weight) => ({
      name: "Familjen Grotesk",
      data: await readFile(join(process.cwd(), `assets/fonts/familjen-grotesk-latin-${weight}-normal.woff`)),
      weight,
      style: "normal" as const,
    })),
  ).catch(() => []));

export async function shareCard(k: CardData, f: CardFormat) {
  const [w, h] = CARD_SIZES[f] ?? CARD_SIZES.story;
  const event = { name: k.eventName, slug: k.slug, accent: k.accent };
  const cats = k.categories;
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const accent = event.accent ?? "#c2410c";
  const wide = f === "wide";
  const scale = wide ? 0.62 : 1;
  const px = (n: number) => Math.round(n * scale);

  return new ImageResponse(
    (
      <div style={{ width: w, height: h, display: "flex", position: "relative", background: "#111113", color: "#fff", fontFamily: "Familjen Grotesk, sans-serif" }}>
        {k.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- rendered to an image, not the page
          <img src={k.photoUrl} alt="" width={wide ? 520 : w} height={h} style={{ position: "absolute", left: 0, top: 0, width: wide ? 520 : w, height: h, objectFit: "cover" }} />
        ) : (
          <div style={{ position: "absolute", left: 0, top: 0, width: wide ? 520 : w, height: h, background: accent, display: "flex" }} />
        )}
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: w,
            height: h,
            display: "flex",
            background: wide ? "linear-gradient(90deg, rgba(17,17,19,0) 0%, rgba(17,17,19,0.2) 35%, #111113 46%)" : "linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.85) 78%, rgba(0,0,0,0.95) 100%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: wide ? 560 : 72,
            right: wide ? 56 : 72,
            bottom: wide ? 64 : f === "story" ? 200 : 80,
            display: "flex",
            flexDirection: "column",
            gap: px(22),
          }}
        >
          <div style={{ fontSize: px(34), letterSpacing: 4, fontWeight: 600, opacity: 0.8 }}>VOTE</div>
          <div style={{ fontSize: px(f === "story" ? 112 : 96), fontWeight: 600, lineHeight: 1.02, letterSpacing: -2 }}>{k.name}</div>
          <div style={{ fontSize: px(40), opacity: 0.85 }}>{cats.join(" · ") || event.name}</div>
          <div style={{ display: "flex" }}>
            <div style={{ background: accent, borderRadius: px(20), padding: `${px(18)}px ${px(30)}px`, fontSize: px(38), fontWeight: 600 }}>{`Code ${k.code}`}</div>
          </div>
          <div style={{ fontSize: px(34), opacity: 0.75 }}>{`${site}/${event.slug}/v/${k.code}`}</div>
          <div style={{ fontSize: px(28), opacity: 0.6 }}>{event.name}</div>
        </div>
      </div>
    ),
    { width: w, height: h, fonts: await loadFonts(), headers: { "Cache-Control": "public, max-age=300, s-maxage=600" } },
  );
}

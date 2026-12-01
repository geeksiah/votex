import QRCode from "qrcode";
import { qrSvg } from "@/lib/qr";

// GET /api/qr?text=<link>&format=svg|png&size=<px>: a QR code for a link on this site only, so the
// endpoint cannot be used as a general QR service. Used by Share & embed (preview and download).
export const runtime = "nodejs";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://votex.eventpeepo.com").replace(/\/$/, "");

function siteOrigin() {
  try {
    return new URL(SITE).origin;
  } catch {
    return "https://votex.eventpeepo.com";
  }
}

const bad = (message: string) => new Response(message, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const text = url.searchParams.get("text") ?? "";
  const format = url.searchParams.get("format") === "png" ? "png" : "svg";
  const size = Math.min(2048, Math.max(128, Number(url.searchParams.get("size")) || 1024));

  if (!text || text.length > 400) return bad("Send a link");
  let target: URL;
  try {
    target = new URL(text);
  } catch {
    return bad("Send a link");
  }
  // This site's own links only. Local development also allows the address the app runs on.
  const allowed = new Set([siteOrigin()]);
  if (process.env.NODE_ENV !== "production") allowed.add(url.origin);
  if (!allowed.has(target.origin) || target.username || target.password) return bad("Only links to this site");

  const headers = {
    "Cache-Control": "public, max-age=86400, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  if (format === "png") {
    const png = await QRCode.toBuffer(target.href, { type: "png", width: size, margin: 2, errorCorrectionLevel: "M" });
    return new Response(new Uint8Array(png), { headers: { ...headers, "Content-Type": "image/png" } });
  }
  const svg = await qrSvg(target.href);
  return new Response(svg, { headers: { ...headers, "Content-Type": "image/svg+xml; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
}

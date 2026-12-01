import "server-only";
import QRCode from "qrcode";

/** An SVG QR code (dark modules in currentColor-friendly black, transparent background). */
export async function qrSvg(text: string, { dark = "#09090b", light = "#ffffff" } = {}): Promise<string> {
  return QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark, light } });
}

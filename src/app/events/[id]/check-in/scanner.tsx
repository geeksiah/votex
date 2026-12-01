"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";
import { checkIn, type CheckResult } from "../tickets/actions";

// Figma B8/O11 · Scanner. Dark full screen, a frame to aim with, the result in a sheet: valid (green),
// already used (amber), not valid (red), each with "Scan next". The camera uses the browser's
// BarcodeDetector when it has one and jsQR otherwise (iPhone Safari), so any phone works.

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

const GATE_KEY = "votex-gate";

export function Scanner({ eventId, eventName, live, initial }: { eventId: string; eventName: string; live: boolean; initial: { paid: number; checkedIn: number } }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const busy = useRef(false);
  const last = useRef<{ code: string; at: number } | null>(null);
  const [gate, setGate] = useState("");
  const [result, setResult] = useState<(CheckResult & { code: string }) | null>(null);
  const [counts, setCounts] = useState(initial);
  const [camera, setCamera] = useState<"starting" | "on" | "denied" | "none">("starting");
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    try {
      setGate(localStorage.getItem(GATE_KEY) ?? "Gate 1");
    } catch {
      setGate("Gate 1");
    }
  }, []);

  const submit = useCallback(
    async (raw: string) => {
      const code = raw.trim();
      if (!code || busy.current) return;
      // The same QR stays in view for a moment: ignore repeats for 4 seconds.
      if (last.current && last.current.code === code && Date.now() - last.current.at < 4000) return;
      busy.current = true;
      last.current = { code, at: Date.now() };
      const r = await checkIn(eventId, code, gate);
      if (r.result === "valid") setCounts((c) => ({ ...c, checkedIn: c.checkedIn + 1 }));
      setResult({ ...r, code: code.toUpperCase() });
      try {
        navigator.vibrate?.(r.result === "valid" ? 80 : [60, 60, 60]);
      } catch {
        // no vibration on this device
      }
    },
    [eventId, gate],
  );

  // Camera loop
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    let detector: Detector | null = null;
    let jsqr: ((d: Uint8ClampedArray, w: number, h: number) => { data: string } | null) | null = null;

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setCamera("none");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch {
        return setCamera("denied");
      }
      if (stopped || !video.current) return;
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
      if (BD) {
        try {
          detector = new BD({ formats: ["qr_code"] });
        } catch {
          detector = null;
        }
      }
      if (!detector) jsqr = (await import("jsqr")).default as unknown as typeof jsqr;
      setCamera("on");
      const tick = async () => {
        if (stopped) return;
        const v = video.current;
        if (v && v.readyState >= 2 && !busy.current) {
          try {
            if (detector) {
              const codes = await detector.detect(v);
              if (codes[0]?.rawValue) await submit(codes[0].rawValue);
            } else if (jsqr && canvas.current) {
              const w = 480;
              const h = Math.round((v.videoHeight / v.videoWidth) * w) || 360;
              const c = canvas.current;
              c.width = w;
              c.height = h;
              const ctx = c.getContext("2d", { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, w, h);
                const hit = jsqr(ctx.getImageData(0, 0, w, h).data, w, h);
                if (hit?.data) await submit(hit.data);
              }
            }
          } catch {
            // keep scanning
          }
        }
        raf = window.setTimeout(() => requestAnimationFrame(tick), 120) as unknown as number;
      };
      tick();
    })();
    return () => {
      stopped = true;
      clearTimeout(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [submit]);

  const next = () => {
    setResult(null);
    setTyped("");
    busy.current = false;
  };

  const sheet = result ? sheetFor(result) : null;

  return (
    <div className="fixed inset-0 flex flex-col bg-[#09090b] text-white">
      <header className="flex items-center gap-3 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-3">
        <Link href={`/events/${eventId}/tickets/attendees`} aria-label="Close scanner" className="grid size-10 place-items-center rounded-sm hover:bg-white/10">
          <Icon name="close" size={22} />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate vx-body-md-strong">
            Scan tickets ·{" "}
            <button
              type="button"
              className="underline decoration-white/30 underline-offset-4"
              onClick={() => {
                const g = window.prompt("Which gate is this phone at?", gate)?.trim();
                if (g) {
                  setGate(g.slice(0, 40));
                  try {
                    localStorage.setItem(GATE_KEY, g.slice(0, 40));
                  } catch {
                    // private mode
                  }
                }
              }}
            >
              {gate || "Gate 1"}
            </button>
          </span>
          <span className="truncate vx-caption text-white/60">
            {new Intl.NumberFormat("en-GH").format(counts.checkedIn)} of {new Intl.NumberFormat("en-GH").format(counts.paid)} in · {eventName}
          </span>
        </div>
        {live ? <span className="rounded-sm bg-success-bg px-2 py-0.5 vx-caption-medium text-success-fg">Live</span> : null}
      </header>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        <video ref={video} playsInline muted className={cx("absolute inset-0 h-full w-full object-cover", camera !== "on" && "hidden")} />
        <canvas ref={canvas} className="hidden" />
        <div aria-hidden className="relative size-[240px]">
          {["top-0 left-0 border-t-4 border-l-4 rounded-tl-xl", "top-0 right-0 border-t-4 border-r-4 rounded-tr-xl", "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-xl", "bottom-0 right-0 border-b-4 border-r-4 rounded-br-xl"].map((c) => (
            <span key={c} className={cx("absolute size-10 border-white", c)} />
          ))}
        </div>
        <p className="absolute bottom-24 left-0 right-0 px-8 text-center vx-body-md">
          {camera === "denied" ? "Allow the camera in your browser settings, or type the code." : camera === "none" ? "This browser has no camera access. Type the code instead." : "Point the camera at the QR code on the ticket"}
        </p>
        <button type="button" onClick={() => setTyping(true)} className="absolute bottom-12 left-0 right-0 mx-auto w-fit vx-body-md-strong underline underline-offset-4">
          Type the code instead
        </button>
      </div>

      {typing && !result ? (
        <form
          className="vx-anim-sheet rounded-t-xl bg-bg px-5 pt-5 pb-[max(20px,env(safe-area-inset-bottom))] text-fg"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(typed);
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="vx-body-md-strong">Ticket code</span>
            <input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value.toUpperCase())}
              placeholder="TK-8F3A-91C2"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="h-14 rounded-md border-2 border-border-strong bg-bg px-4 text-center text-[22px] font-semibold tracking-[0.08em] uppercase outline-none focus:border-focus"
            />
          </label>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" onClick={() => setTyping(false)}>
              Cancel
            </Button>
            <Button type="submit" block disabled={typed.replace(/[^0-9A-Z]/gi, "").length < 10}>
              Check
            </Button>
          </div>
        </form>
      ) : null}

      {result && sheet ? (
        <div role="alert" className="vx-anim-sheet rounded-t-xl bg-bg px-5 pt-5 pb-[max(20px,env(safe-area-inset-bottom))] text-fg">
          <div className="flex items-start gap-3">
            <span aria-hidden className={cx("grid size-12 shrink-0 place-items-center rounded-full", sheet.ring)}>
              <Icon name={sheet.icon} size={24} />
            </span>
            <div className="flex min-w-0 flex-col">
              <p className="vx-heading-md">{sheet.title}</p>
              {sheet.who ? <p className="vx-body-md text-muted">{sheet.who}</p> : null}
            </div>
          </div>
          <p className="mt-3 vx-body-md text-fg">{sheet.line}</p>
          <Button block className="mt-4" onClick={next} autoFocus>
            Scan next
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function sheetFor(r: CheckResult & { code: string }) {
  const who = r.name ? `${r.name}${r.type ? ` · ${r.type}` : ""}` : null;
  const at = r.at ? new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: false }).format(new Date(r.at)) : "";
  switch (r.result) {
    case "valid":
      return { icon: "check" as const, ring: "bg-success-bg text-success-fg", title: "Checked in", who, line: `Ticket ${r.code}${r.of && r.of > 1 ? ` · ${r.number} of ${r.of} on this order` : ""}` };
    case "used":
      return { icon: "alert" as const, ring: "bg-warning-bg text-warning-fg", title: "Already used", who, line: `Checked in at ${at}${r.gate ? ` at ${r.gate}` : ""}. Do not let them in again.` };
    case "refunded":
      return { icon: "alert" as const, ring: "bg-danger-bg text-danger-fg", title: "Refunded ticket", who, line: "This ticket was refunded. Do not let them in." };
    case "wrong_event":
      return { icon: "alert" as const, ring: "bg-danger-bg text-danger-fg", title: "Wrong event", who: null, line: "This ticket is for another event. Do not let them in." };
    default:
      return { icon: "alert" as const, ring: "bg-danger-bg text-danger-fg", title: "Not a valid ticket", who: null, line: r.error ?? "This code is not for this event. Do not let them in." };
  }
}

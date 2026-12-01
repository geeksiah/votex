"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cx";

type Card = { key: string; label: string; note: string; src: string; w: number; h: number };

// Dark viewer, one card at a time: Share (the phone's share sheet with the image) and Save image.
export function ShareCards({ back, name, text, cards }: { back: string; name: string; text: string; cards: Card[] }) {
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const c = cards[i]!;
  const file = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${c.key}.png`;

  const share = async () => {
    setBusy(true);
    setNote(null);
    try {
      const blob = await (await fetch(c.src)).blob();
      const f = new File([blob], file, { type: "image/png" });
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], text });
      else if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setNote("Link copied. Save the image and post it with the link.");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote("Could not open sharing. Save the image instead.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[#111113] text-white">
      <header className="flex h-16 items-center gap-3 px-4">
        <Link href={back} aria-label="Close" className="vx-press grid size-10 place-items-center rounded-sm hover:bg-white/10">
          <Icon name="close" size={22} />
        </Link>
        <span className="vx-body-md-medium text-white/80">
          {c.label} · {i + 1} of {cards.length}
        </span>
      </header>
      <div className="flex flex-1 flex-col items-center gap-6 px-6 pb-10">
        <div className="flex gap-2">
          {cards.map((x, n) => (
            <button
              key={x.key}
              type="button"
              aria-pressed={n === i}
              onClick={() => setI(n)}
              className={cx("vx-press h-9 rounded-full px-4 vx-caption-medium", n === i ? "bg-white text-[#111113]" : "border border-white/30 text-white")}
            >
              {x.label}
            </button>
          ))}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- generated share card */}
        <img
          key={c.key}
          src={c.src}
          alt={`Share card: vote ${name}`}
          width={c.w}
          height={c.h}
          className={cx("vx-anim-rise h-auto rounded-2xl bg-white/5 object-contain shadow-2xl", c.key === "story" ? "max-h-[62dvh] w-auto" : "w-full max-w-[520px]")}
        />
        <p className="vx-caption text-white/60">{c.note}</p>
        <div className="flex w-full max-w-[360px] gap-3">
          <button type="button" onClick={share} disabled={busy} className="vx-press h-12 flex-1 rounded-md bg-white vx-body-md-strong text-[#111113] disabled:opacity-60">
            {busy ? "Opening…" : "Share"}
          </button>
          <a href={c.src} download={file} className="vx-press grid h-12 flex-1 place-items-center rounded-md border border-white/40 vx-body-md-strong text-white">
            Save image
          </a>
        </div>
        {note ? <p role="status" className="vx-caption text-white/80">{note}</p> : null}
      </div>
    </div>
  );
}

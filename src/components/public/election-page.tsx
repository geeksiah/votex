import type { ReactNode } from "react";
import { PublicHeader } from "@/components/public/public-header";
import type { PublicEvent } from "@/lib/public-event";
import { cx } from "@/lib/cx";

// Frame for every election screen: event header, one centred column (wide for the ballot on desktop).
export function ElectionPage({ event, back, wide, children }: { event: PublicEvent; back?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader event={event} back={back} codeButton={false} />
      <main className={cx("mx-auto flex w-full flex-1 flex-col px-5 pt-8 md:pt-14", wide ? "max-w-[1280px] md:px-8 lg:pt-0" : "max-w-[480px]")}>{children}</main>
    </div>
  );
}

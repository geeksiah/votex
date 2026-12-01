import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { createClient } from "@/lib/supabase/server";
import { LookupForm } from "./lookup-form";

// Front door. Signed-in organisers go straight to their events. Everyone else sees what Votex does,
// how to start, and voters can check a vote by its reference.
export const metadata: Metadata = {
  title: { absolute: "Votex · Paid voting for awards and pageants" },
  description: "Run paid voting with mobile money, live results and a TV screen. Set up in minutes.",
};

export default async function Home() {
  const supabase = await createClient();
  const { data } = supabase ? await supabase.auth.getClaims() : { data: null };
  if (data?.claims?.sub) redirect("/events");

  const points: { icon: IconName; title: string; line: string }[] = [
    { icon: "phone", title: "Mobile money and cards", line: "Voters pay with MTN MoMo, Telecel Cash, AT Money or a card. Your share reaches you the next working day." },
    { icon: "lock", title: "Results people trust", line: "A vote counts only after the payment is confirmed. Every vote has a receipt." },
    { icon: "tv", title: "Live on any screen", line: "Results update by themselves on phones, on your site and on a TV at the venue." },
    { icon: "share", title: "Built to be shared", line: "Each contestant gets a link, a code and a QR code to share on WhatsApp." },
  ];
  const steps = ["Create your event and categories", "Add contestants, or import them from a sheet", "Add your payout account and publish", "Share links and watch the votes come in"];

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <header className="sticky top-0 z-20 border-b border-border bg-bg/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center gap-3 px-5 md:px-8">
          <span aria-hidden className="grid size-8 place-items-center rounded-sm bg-primary vx-caption-strong text-on-primary">
            V
          </span>
          <span className="flex-1 vx-body-lg-strong text-fg">Votex</span>
          <Link href="/sign-in" className="vx-press rounded-sm px-3 py-2 vx-body-md-medium text-fg hover:bg-subtle">
            Sign in
          </Link>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto flex max-w-[1120px] flex-col gap-6 px-5 pt-14 pb-16 md:px-8 md:pt-24 md:pb-24">
          <h1 className="vx-anim-rise max-w-[760px] text-[40px] leading-[1.08] font-semibold tracking-[-0.03em] text-fg md:text-[60px]">Paid voting for awards and pageants</h1>
          <p className="vx-anim-rise max-w-[560px] vx-body-lg text-muted md:text-[19px]" style={{ animationDelay: "60ms" }}>
            Set up in minutes from your phone. Voters pay with mobile money. Results update live.
          </p>
          <div className="vx-anim-rise flex flex-col gap-3 md:flex-row md:items-center" style={{ animationDelay: "120ms" }}>
            <ButtonLink href="/sign-in" className="max-md:w-full">
              Create your event
            </ButtonLink>
            <span className="vx-body-md text-muted max-md:text-center">No setup fee. A small fee per vote.</span>
          </div>
        </section>

        <section className="border-t border-border bg-subtle">
          <div className="mx-auto grid max-w-[1120px] gap-4 px-5 py-14 md:grid-cols-2 md:gap-5 md:px-8 md:py-20 lg:grid-cols-4">
            {points.map((p) => (
              <div key={p.title} className="flex flex-col gap-3 rounded-md border border-border bg-bg p-6">
                <span aria-hidden className="grid size-11 place-items-center rounded-full bg-subtle text-fg">
                  <Icon name={p.icon} size={22} />
                </span>
                <h2 className="vx-body-lg-strong text-fg">{p.title}</h2>
                <p className="vx-body-md text-muted">{p.line}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto grid max-w-[1120px] gap-10 px-5 py-14 md:grid-cols-[1fr_1fr] md:gap-16 md:px-8 md:py-20">
          <div className="flex flex-col gap-6">
            <h2 className="vx-heading-xl text-fg">How it works</h2>
            <ol className="flex flex-col">
              {steps.map((s, i) => (
                <li key={s} className="flex items-center gap-4 border-b border-border py-4 last:border-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-fg vx-caption-strong text-bg tabular">{i + 1}</span>
                  <span className="vx-body-lg text-fg">{s}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="flex flex-col gap-4 rounded-md border border-border p-6 md:p-8">
            <h2 className="vx-heading-lg text-fg">Check your votes</h2>
            <p className="vx-body-md text-muted">Enter the reference from your receipt, like VX-3QF9D7K2.</p>
            <LookupForm />
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-2 px-5 py-8 vx-caption text-muted md:flex-row md:items-center md:justify-between md:px-8">
          <span>Votex by Event Peepo</span>
          <span>Payments by Paystack</span>
        </div>
      </footer>
    </div>
  );
}

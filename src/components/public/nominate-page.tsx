import Link from "next/link";
import { ActionArea, StateScreen } from "@/components/public/election";
import { NominateForm, NominationSteps } from "@/components/public/nominate";
import { PublicHeader } from "@/components/public/public-header";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { formatMoney } from "@/lib/money";
import { fieldsFor, getNominationSetup, type FormField, type NominationSetup } from "@/lib/nominations";
import type { PublicCategory, PublicEvent } from "@/lib/public-event";
import { dateOnly, dayTime } from "@/lib/when";
import { startNomination } from "@/app/[slug]/nominate/actions";

// Figma B6 · Nominate. Phones: one column, action pinned. Desktop: the steps from nomination to voting
// on the left, the form in a card on the right.

const short = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Accra" }).format(new Date(iso));

export function nominationSteps(s: NominationSetup, e: PublicEvent) {
  const steps = [
    { title: "Nominate", line: s.feeMinor ? `${formatMoney({ minor: s.feeMinor, currency: e.currency })} per nomination` : "Free for everyone" },
    { title: "Organiser shortlists", line: s.closesAt ? `After ${short(s.closesAt)}` : "After nominations close" },
  ];
  if (s.votingOpensAt) steps.push({ title: "Public votes", line: s.votingClosesAt ? `${short(s.votingOpensAt)} – ${short(s.votingClosesAt)}` : `From ${short(s.votingOpensAt)}` });
  return steps;
}

export async function NominatePage({ event, categories, category }: { event: PublicEvent; categories: PublicCategory[]; category?: string }) {
  const setup = await getNominationSetup(event.id);
  const own: Record<string, FormField[]> = {};
  for (const id of setup.ownForms) own[id] = fieldsFor(setup, id);
  const fee = setup.feeMinor ? formatMoney({ minor: setup.feeMinor, currency: event.currency }) : null;
  const header = <PublicHeader event={{ ...event, type: "nominations", opensAt: setup.opensAt, closesAt: setup.closesAt, status: setup.state === "closed" ? "closed" : setup.state === "not_open" ? "scheduled" : event.status }} codeButton={false} />;

  if (setup.state !== "open") {
    const closed = setup.state === "closed";
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        {header}
        <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-5 pt-8">
          <StateScreen
            tone={closed ? "neutral" : "neutral"}
            icon={closed ? "alert" : "calendar"}
            title={closed ? "Nominations have closed" : setup.state === "paused" ? "Nominations are paused" : setup.opensAt ? `Nominations open ${dayTime(setup.opensAt)}` : "Nominations are not open"}
            line={closed ? `The organiser is reviewing every nomination.${setup.votingOpensAt ? ` Voting opens on ${dateOnly(setup.votingOpensAt)}.` : ""}` : "Come back then to put a name forward."}
          >
            {event.type !== "nominations" ? (
              <ActionArea>
                <ButtonLink href={`/${event.slug}`} block>
                  See the event
                </ButtonLink>
              </ActionArea>
            ) : null}
          </StateScreen>
        </main>
      </div>
    );
  }

  const form = (
    <NominateForm
      eventId={event.id}
      categories={categories.map((c) => ({ id: c.id, name: c.name }))}
      initialCategory={categories.some((c) => c.id === category) ? category! : null}
      defaultFields={fieldsFor(setup, null)}
      ownFields={own}
      allowSelf={setup.allowSelf}
      feeLabel={fee}
      invited={setup.invited}
      action={startNomination.bind(null, event.slug)}
      card
    />
  );
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      {header}
      <main className="mx-auto flex w-full max-w-[1040px] flex-1 flex-col px-5 pt-8 md:px-8 md:pt-12 lg:grid lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-16">
        <div className="flex flex-col">
          <h1 className="vx-heading-xl text-fg">Nominate someone</h1>
          <p className="mt-2 vx-body-lg text-muted">Tell us who deserves an award. {fee ? `It costs ${fee}.` : "It is free."}</p>
          <div className="mt-8 hidden md:block">
            <NominationSteps steps={nominationSteps(setup, event)} />
          </div>
        </div>
        <div className="mt-6 flex flex-1 flex-col lg:mt-0">{form}</div>
      </main>
    </div>
  );
}

/** On a voting event's page while its nomination round is open or about to open. */
export async function NominationsTeaser({ event }: { event: PublicEvent }) {
  const s = await getNominationSetup(event.id);
  if (s.state !== "open" && s.state !== "not_open") return null;
  return (
    <Link href={`/${event.slug}/nominate`} className="vx-press mb-6 flex items-center gap-3 rounded-md border border-border p-4 hover:bg-subtle">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-sm bg-subtle text-fg">
        <Icon name="users" size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="vx-body-md-strong text-fg">{s.state === "open" ? "Nominations are open" : "Nominations open soon"}</span>
        <span className="truncate vx-caption text-muted">{s.state === "open" ? (s.closesAt ? `Until ${dayTime(s.closesAt)}` : "Put a name forward") : s.opensAt ? `From ${dayTime(s.opensAt)}` : ""}</span>
      </span>
      <span className="vx-body-md-strong text-fg max-md:hidden">{s.state === "open" ? "Nominate" : "See when"}</span>
      <Icon name="chevron-right" size={18} className="text-muted" />
    </Link>
  );
}

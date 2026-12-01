import Link from "next/link";
import { ElectionPage } from "@/components/public/election-page";
import { ActionArea, StateScreen, VerifyForm } from "@/components/public/election";
import { ButtonLink } from "@/components/ui/button";
import { getElectionSettings } from "@/lib/election";
import type { PublicEvent } from "@/lib/public-event";
import { dayTime } from "@/lib/when";
import { requestCode } from "@/app/[slug]/ballot/actions";

// B7 · Verify: the event page of an election. Closed, paused and not-yet-open elections say so instead.
export async function ElectionStart({ event }: { event: PublicEvent }) {
  const { registerLabel } = await getElectionSettings(event.id);
  const now = Date.now();
  const closed = event.status === "closed" || (event.closesAt && new Date(event.closesAt).getTime() <= now);
  const notOpen = event.status === "scheduled" || (event.opensAt && new Date(event.opensAt).getTime() > now);

  return (
    <ElectionPage event={event}>
      {closed ? (
        <StateScreen tone="neutral" icon="check" title="Voting has closed" line="Thank you for voting. The results are in.">
          <ActionArea>
            <ButtonLink href={`/${event.slug}/results`} block>
              See the results
            </ButtonLink>
            <Link href={`/${event.slug}/ballot/check`} className="vx-press flex h-11 items-center rounded-sm px-3 vx-body-md-strong text-fg hover:bg-subtle">
              Check my receipt
            </Link>
          </ActionArea>
        </StateScreen>
      ) : event.status === "paused" ? (
        <StateScreen tone="warning" icon="pause" title="Voting is paused" line="The electoral committee paused voting. Come back soon." />
      ) : notOpen ? (
        <StateScreen tone="neutral" icon="calendar" title={event.opensAt ? `Voting opens ${dayTime(event.opensAt)}` : "Voting has not started"} line="Come back then to cast your ballot." />
      ) : (
        <VerifyForm slug={event.slug} label={registerLabel} action={requestCode.bind(null, event.slug)} />
      )}
    </ElectionPage>
  );
}

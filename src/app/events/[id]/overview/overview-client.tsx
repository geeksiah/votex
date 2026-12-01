"use client";

import { useRouter } from "next/navigation";
import { openVoting, pauseVoting, publishEvent } from "./actions";
import { OverviewView, type OverviewData } from "./overview-view";

export function OverviewClient({ eventId, data }: { eventId: string; data: OverviewData }) {
  const router = useRouter();
  return (
    <OverviewView
      data={data}
      actions={{
        publish: (w) => publishEvent(eventId, w),
        pause: (r) => pauseVoting(eventId, r),
        open: () => openVoting(eventId),
        chooseCategory: (id) => router.replace(`/events/${eventId}/overview?category=${id}`, { scroll: false }),
      }}
    />
  );
}

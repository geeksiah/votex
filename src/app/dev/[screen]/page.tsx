import { notFound } from "next/navigation";
import { JudgesView } from "@/app/events/[id]/judges/judges-view";
import { OfflineView } from "@/app/events/[id]/offline/offline-view";
import { ActivityView } from "@/app/events/[id]/activity/activity-view";
import { FlagsPanel } from "@/app/events/[id]/activity/flags";
import { FreeVote } from "@/components/public/free-vote";
import { ContestantPage } from "@/app/me/[contestant]/contestant-page";
import { ShareCards } from "@/app/me/[contestant]/cards/share-cards";
import { PortalView } from "@/app/events/[id]/contestants/portal/portal-view";
import { PageHead, Pill, PlatformShell, page as platformPage } from "@/components/platform/platform-shell";
import { SettingsForm as PlatformSettingsForm } from "@/app/platform/settings/settings-form";
import { JudgeScoring } from "@/app/judge/[judge]/[category]/scoring";
import { JudgeHomeView, JudgeSubmitView } from "@/app/judge/views";
import { SignInFlow } from "@/app/sign-in/sign-in-flow";
import { BallotFlow, ConfirmCodeForm, ReceiptCard, StateScreen, VerifyForm, ActionArea } from "@/components/public/election";
import { ElectionPage } from "@/components/public/election-page";
import { RegisterView } from "@/app/events/[id]/register/register-view";
import { TicketEventPage } from "@/components/public/ticket-event";
import { TicketShop, TicketWallet } from "@/components/public/tickets";
import { TicketsView } from "@/app/events/[id]/tickets/tickets-view";
import { Scanner } from "@/app/events/[id]/check-in/scanner";
import { NominateForm, NominationSteps } from "@/components/public/nominate";
import { NominationsView } from "@/app/events/[id]/nominations/nominations-view";
import { FormBuilder } from "@/app/events/[id]/nominations/form/form-builder";
import { EventsView, type EventListItem } from "@/app/events/events-view";
import { Wizard, type WizardDraft, type WizardOrganiser } from "@/app/events/wizard/wizard";
import { BrandForm } from "@/app/setup/brand/brand-form";
import { OrganisationForm } from "@/app/setup/organisation/organisation-form";
import { CategoriesView, type CategoryItem } from "@/app/events/[id]/categories/categories-view";
import { EventShell } from "@/components/dashboard/event-shell";
import { ContestantsView, type ContestantItem } from "@/app/events/[id]/contestants/contestants-view";
import { ImportFlow } from "@/app/events/[id]/contestants/import/import-flow";
import { OverviewView, type OverviewData } from "@/app/events/[id]/overview/overview-view";
import { LiveScreen } from "@/app/[slug]/live/live-screen";
import { Receipt } from "@/app/[slug]/r/[reference]/receipt";
import { RankList, ResultsSidebar, TopThree } from "@/app/[slug]/results/results-parts";
import { BrowserLayout, CategoryList, CodeBar, ContestantGrid } from "@/components/public/event-browser";
import { PublicHeader } from "@/components/public/public-header";
import { VoteFlow } from "@/components/public/vote-flow";
import type { PublicCategory, PublicContestant, PublicEvent, ResultRow } from "@/lib/public-event";
import { qrSvg } from "@/lib/qr";

const HOURS = [120, 80, 60, 40, 30, 30, 50, 90, 140, 180, 200, 210, 230, 220, 240, 260, 300, 380, 520, 640, 720, 690, 520, 340];
const live: OverviewData = {
  eventName: "Akoma Music Awards 2026",
  state: { kind: "live", closesLabel: "Mon 30 Nov, 23:59" },
  statusLine: "Voting is open · closes 30 Nov, 23:59 · 8 days left",
  phoneStatusLine: "Closes 30 Nov, 23:59 · 8 days left",
  stats: { votes: 48210, votesToday: 1240, revenueMinor: 4821000, afterFeesMinor: 4338900, voters: 6912, votersToday: 412 },
  tickets: { sold: 812, total: 1200, revenueMinor: 8120000 },
  hourly: HOURS.map((votes, h) => ({ label: `${h}:00 – ${h + 1}:00`, votes })),
  axis: ["00:00", "06:00", "12:00", "18:00", "Now"],
  leaders: {
    categoryId: "c3",
    category: "Best Afrobeats Song",
    rows: [
      { name: "Kobby Asiedu", votes: 5120 },
      { name: "Adwoa Mensima", votes: 3370 },
      { name: "Esi Arthur", votes: 2000 },
      { name: "Yaw Darko", votes: 1250 },
    ],
  },
  categories: [{ id: "c3", name: "Best Afrobeats Song" }, { id: "c0", name: "Artiste of the Year" }],
  payments: [
    { id: "1", time: "20:14", voter: "024 ••• 318", contestant: "Kobby Asiedu", votes: 10, amountMinor: 1000, status: "paid" },
    { id: "2", time: "20:13", voter: "055 ••• 902", contestant: "Adwoa Mensima", votes: 50, amountMinor: 5000, status: "paid" },
    { id: "3", time: "20:11", voter: "020 ••• 774", contestant: "Esi Arthur", votes: 5, amountMinor: 500, status: "pending" },
    { id: "4", time: "20:09", voter: "027 ••• 552", contestant: "Kobby Asiedu", votes: 100, amountMinor: 10000, status: "paid" },
    { id: "5", time: "20:06", voter: "024 ••• 118", contestant: "Yaw Darko", votes: 10, amountMinor: 1000, status: "failed" },
  ],
  currency: "GHS",
  publicUrl: "/ama-2026",
  resultsUrl: "/ama-2026/results",
  transactionsUrl: "/events/e1/transactions",
  canEdit: true,
  isPaidVoting: true,
};
const OVERVIEWS: Record<string, OverviewData> = {
  live,
  paused: { ...live, state: { kind: "paused", since: "20:30", by: "Kofi Boateng", reason: "checking late MTN MoMo payments." }, statusLine: "Voting is paused · since 20:30 today", phoneStatusLine: "Paused since 20:30" },
  closed: { ...live, eventName: "Kente Queen 2025", state: { kind: "closed", closedLabel: "14 Dec 2025, 22:00", closedShort: "14 Dec 2025" }, statusLine: "Voting closed 14 Dec 2025, 22:00 · results are final", phoneStatusLine: "Closed 14 Dec 2025 · final", axis: ["00:00", "06:00", "12:00", "18:00", "22:00"] },
  draft: {
    ...live,
    eventName: "Ghana SME Excellence Awards 2026",
    state: {
      kind: "draft",
      opensAt: "2026-12-01T09:00:00Z",
      opensLabel: "Tue 1 Dec 2026, 9:00",
      checks: [
        { key: "dates", done: true, title: "Dates set", detail: "Tue 1 Dec – Sun 20 Dec 2026" },
        { key: "price", done: true, title: "Price set", detail: "GH₵ 1.00 a vote" },
        { key: "contestant", done: false, title: "Add a contestant to a category", detail: "12 categories, no contestants yet", href: "#", action: "Add contestants" },
        { key: "payout", done: false, title: "Add your payout account", detail: "Needed for paid voting", href: "#", action: "Add account" },
      ],
    },
    statusLine: "Not published · finish 2 things below to publish",
    phoneStatusLine: "Not published",
    stats: null,
    tickets: null,
    hourly: [],
    leaders: null,
    payments: [],
    publicUrl: null,
    setup: [
      { href: "/dev/public", title: "Preview event page", detail: "Only your team can see it", icon: "eye" },
      { href: "/dev/categories", title: "Categories", detail: "12 added", icon: "list" },
      { href: "/dev/contestants", title: "Contestants", detail: "0 entries", icon: "users" },
      { href: "/dev/judges", title: "Judges", detail: "Optional · score entries", icon: "chart" },
      { href: "/dev/share", title: "Share & embed", detail: "Link, QR code, website", icon: "share" },
      { href: "/dev/settings", title: "Event settings", detail: "Dates, price, rules", icon: "settings" },
    ],
  },
  scheduled: {
    ...live,
    eventName: "Ghana SME Excellence Awards 2026",
    state: { kind: "scheduled", opensAt: new Date(Date.now() + 311_000_000).toISOString(), opensLabel: "Tue 1 Dec 2026, 9:00", opensLong: "Tue 1 Dec 2026 · 9:00 · Ghana time" },
    statusLine: "Published · voting opens Tue 1 Dec, 9:00",
    phoneStatusLine: "Opens Tue 1 Dec, 9:00",
    stats: null,
    tickets: null,
    hourly: [],
    leaders: null,
    payments: [],
  },
};

// Figma sample file: 49 rows, rows 12, 30 and 41 name a category that does not exist, 41 with a photo link.
const sampleRows = (): string[][] => [
  ["full_name", "category", "photo_url", "phone", "stage_name"],
  ...Array.from({ length: 49 }, (_, i) => {
    const line = i + 2;
    const cat = [12, 30, 41].includes(line) ? "Best Rap Song" : CATS[i % 8]![0];
    return [i === 0 ? "Kwame Owusu" : `Nominee ${line}`, cat, i < 41 ? "drive.google.com/file/d/abc/view" : "", "0201184420", i === 0 ? "K.O." : ""];
  }),
];

const PEOPLE: [string, string, string[], number, string | null, boolean][] = [
  ["Kobby Asiedu", "AMA-001", ["c3", "c0"], 5120, "/dev-samples/cover-1.png", true],
  ["Adwoa Mensima", "AMA-002", ["c3"], 3370, "/dev-samples/cover-2.png", true],
  ["Efua Mensah", "AMA-017", ["c6", "c8"], 2210, "/dev-samples/cover-3.png", true],
  ["Ama Serwaa", "AMA-023", ["c8"], 1840, "/dev-samples/cover-2.png", true],
  ["Akosua Boateng", "AMA-031", ["c5"], 1260, "/dev-samples/cover-3.png", true],
  ["Yaw Darko", "AMA-005", ["c3"], 1250, null, true],
  ["Abena Kyei", "AMA-006", ["c3"], 400, null, false],
];
const people: ContestantItem[] = PEOPLE.map(([name, code, categoryIds, votes, photoUrl, visible], i) => ({ id: `p${i}`, name, code, categoryIds, votes, photoUrl, visible, phone: null }));

const CATS: [string, string, number, number, number | null][] = [
  ["Artiste of the Year", "Main awards", 8, 18240, 200],
  ["Song of the Year", "Main awards", 10, 14870, 200],
  ["Album of the Year", "Main awards", 6, 3210, null],
  ["Best Afrobeats Song", "Genres", 5, 12480, null],
  ["Best Highlife Song", "Genres", 6, 4312, null],
  ["Best Gospel Song", "Genres", 7, 6045, null],
  ["Best Female Vocalist", "Voices", 8, 5600, null],
  ["Best Male Vocalist", "Voices", 8, 4870, null],
  ["Best New Artiste", "Voices", 10, 7220, 50],
  ["Best Music Video", "Craft", 6, 0, null],
];
const categories: CategoryItem[] = CATS.map(([name, group, contestants, votes, priceMinor], i) => ({
  id: `c${i}`,
  name,
  group,
  position: i + 1,
  priceMinor,
  visible: true,
  contestants,
  votes,
}));

// Local design check: signed-in screens with the sample content used in Figma, so each screen can be
// compared side by side with its approved frame at 390, 768, 1024 and 1280. Never served in production.
export const dynamic = "force-dynamic";

const organiser: WizardOrganiser & { logoPath: null } = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Akoma Events Ltd",
  accent: "#c2410c",
  logoUrl: null,
  logoPath: null,
  country: "GH",
  currency: "GHS",
};

const events: EventListItem[] = [
  { id: "1", name: "Akoma Music Awards 2026", type: "paid_voting", status: "live", opens_at: "2026-11-06T08:00:00Z", closes_at: "2026-11-30T20:00:00Z", accent: "#c2410c", coverUrl: "/dev-samples/cover-1.png", logoUrl: null, setupStep: null },
  { id: "2", name: "Miss Golden Coast 2026", type: "paid_voting", status: "live", opens_at: "2026-11-10T08:00:00Z", closes_at: "2026-12-06T20:00:00Z", accent: "#c2410c", coverUrl: "/dev-samples/cover-2.png", logoUrl: null, setupStep: null },
  { id: "3", name: "Ridgeview College SRC Elections 2026", type: "election", status: "scheduled", opens_at: "2026-11-28T08:00:00Z", closes_at: "2026-11-28T18:00:00Z", accent: "#c2410c", coverUrl: null, logoUrl: null, setupStep: null },
  { id: "4", name: "Ghana SME Excellence Awards 2026", type: "paid_voting", status: "draft", opens_at: null, closes_at: null, accent: "#c2410c", coverUrl: null, logoUrl: null, setupStep: null },
  { id: "5", name: "Kente Queen 2025", type: "paid_voting", status: "closed", opens_at: "2025-11-20T08:00:00Z", closes_at: "2025-12-14T20:00:00Z", accent: "#c2410c", coverUrl: "/dev-samples/cover-3.png", logoUrl: null, setupStep: null },
];

type Sample = "awards" | "awards3" | "election" | "nominations" | "tickets";

const SAMPLES: Record<Sample, Partial<WizardDraft>> = {
  awards: { type: "paid_voting", name: "Akoma Music Awards 2026", slug: "akoma26", opensAt: "2026-12-01T09:00:00Z", closesAt: "2026-12-20T21:00:00Z" },
  awards3: {
    type: "paid_voting",
    name: "Akoma Music Awards 2026",
    slug: "akoma26",
    opensAt: "2026-12-01T09:00:00Z",
    closesAt: "2026-12-23T21:00:00Z",
    rounds: [
      { name: "Nominee vote", mode: "public", opensAt: "2026-12-01T09:00:00Z", closesAt: "2026-12-10T21:00:00Z", share: 30, advanceMode: "all", advanceCount: null, priceMinor: null },
      { name: "Top 5 vote", mode: "public", opensAt: "2026-12-12T09:00:00Z", closesAt: "2026-12-20T21:00:00Z", share: 40, advanceMode: "top", advanceCount: 5, priceMinor: 200 },
      { name: "Judges", mode: "judges", opensAt: "2026-12-21T09:00:00Z", closesAt: "2026-12-23T21:00:00Z", share: 30, advanceMode: "top", advanceCount: 5, priceMinor: null },
    ],
  },
  election: { type: "election", name: "Ridgeview College SRC Elections 2026", slug: "ridgeview-src", opensAt: "2026-11-28T08:00:00Z", closesAt: "2026-11-29T18:00:00Z" },
  nominations: { type: "nominations", name: "UG Campus Awards 2027", slug: "ugca27", opensAt: "2027-01-04T08:00:00Z", closesAt: "2027-01-31T23:59:00Z", nominationFeeMinor: 500 },
  tickets: { type: "tickets", name: "Asanteman Highlife Night 2026", slug: "highlife26", opensAt: "2026-12-19T19:00:00Z", closesAt: null, venue: "National Theatre, Accra" },
};

const draft = (sample: Sample, step: number): WizardDraft => ({
  id: "preview",
  type: "paid_voting",
  name: "",
  slug: "",
  opensAt: null,
  closesAt: null,
  venue: null,
  coverPath: null,
  coverUrl: null,
  accent: "#c2410c",
  showLiveResults: true,
  hideLastHours: 24,
  maxVotesPerPhone: null,
  voterSignIn: "member_id_email",
  allowBlankChoice: false,
  nominators: "anyone_code",
  nominationFeeMinor: null,
  allowSelfNomination: true,
  priceMinor: 100,
  quickPicks: [1, 10, 50, 100],
  defaultPick: 10,
  rounds: [],
  ...SAMPLES[sample],
  ...(step === 1 ? { name: "Untitled event", slug: "draft-preview" } : {}),
  step,
});
function publicSample() {
  const event: PublicEvent = {
    id: "e1",
    slug: "ama-2026",
    name: "Akoma Music Awards 2026",
    type: "paid_voting",
    status: "live",
    accent: "#c2410c",
    logoUrl: null,
    coverUrl: null,
    description: null,
    currency: "GHS",
    opensAt: "2026-11-06T08:00:00Z",
    closesAt: "2026-11-30T23:59:00Z",
    quickPicks: [1, 5, 10, 50],
    defaultPick: 10,
    showResults: true,
    show: { name: "Awards night", startsAt: "2026-12-06T18:00:00Z", endsAt: "2026-12-06T23:00:00Z", doorsAt: "2026-12-06T17:00:00Z", venue: "Akoma Arena", address: "Liberation Road, Accra" },
  };
  const categories: PublicCategory[] = CATS.map(([name, group, entries, , price], i) => ({ id: `c${i}`, name, group, entries, priceMinor: price ?? 100 }));
  categories.unshift(categories.splice(3, 1)[0]!);
  const contestants: PublicContestant[] = PEOPLE.slice(0, 6).map(([name, code, , , photoUrl], i) => ({ id: `k${i}`, name, code, photoUrl, categoryIds: ["c3"] }));
  const rows: ResultRow[] = PEOPLE.slice(0, 6).map(([name, code, , votes, photoUrl], i) => ({ contestantId: `k${i}`, name, code, photoUrl, votes }));
  return { event, categories, contestants, rows };
}

export default async function DevScreen({ params }: { params: Promise<{ screen: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { screen } = await params;
  const person = { email: "kofi@akomaevents.com", role: "Owner" };

  // Voter flow with sample data (no database): vote, results, live, receipt-paid / -pending / -failed.
  const pub = publicSample();
  if (screen === "free-vote" || screen === "free-vote-in")
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        <PublicHeader event={pub.event} back="#" backMobileOnly codeButton={false} />
        <div className="hidden lg:flex lg:flex-1" aria-hidden>
          <BrowserLayout sidebar={<CategoryList event={pub.event} categories={pub.categories} selectedId="c3" compact />}>
            <ContestantGrid event={pub.event} category={pub.categories[0]!} contestants={pub.contestants} activeCode="AMA-001" />
          </BrowserLayout>
        </div>
        <div className="flex flex-1 flex-col lg:fixed lg:inset-0 lg:z-40">
          <span className="vx-anim-overlay absolute inset-0 hidden bg-fg/40 lg:block" />
          <section className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-4 lg:absolute lg:inset-y-0 lg:right-0 lg:w-[min(600px,46vw)] lg:max-w-none xl:w-[600px] 2xl:w-[680px] lg:overflow-y-auto lg:bg-bg lg:px-8 lg:pt-3 lg:pb-8 lg:shadow-[-8px_0_32px_rgb(0_0_0/0.12)] lg:vx-anim-panel">
            <FreeVote
              slug="ama-2026"
              category={{ id: "c3", name: "Best Afrobeats Song" }}
              contestant={{ id: "k1", name: "Kobby Asiedu", code: "AMA-001", photoUrl: "/dev-samples/cover-1.png" }}
              blocked={null}
              closeHref="#"
              initial={screen === "free-vote-in" ? { signedIn: true, mask: "k•••@gmail.com", left: 2, limit: 3, perDay: true } : { signedIn: false, mask: null, left: null, limit: 3, perDay: true }}
            />
          </section>
        </div>
      </div>
    );
  if (screen === "activity-flags") {
    const entry = (id: string, text: string, who: string, time: string, reason: string | null, icon: "settings" | "check" | "wallet") => ({ id, kind: "changes" as const, icon, text, detail: null, reason, who, day: "Today", when: time, time, date: "2026-12-01" });
    return (
      <EventShell organisation={organiser.name} person={person} event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null, type: "paid_voting" }} active="activity">
        <ActivityView
          data={{
            entries: [
              entry("a1", 'Changed "What voters see" to Percentages only', "Adjoa Mensah", "20:41", "Sponsor asked to hide counts", "settings"),
              entry("a2", "Approved 1,000 offline votes for Esi Arthur", "Kofi Boateng", "19:05", null, "check"),
              entry("a3", "Set Artiste of the Year to GH₵ 2.00 a vote", "Kofi Boateng", "17:20", "Headline category, agreed with sponsor", "wallet"),
            ],
            total: 3,
            counts: { all: 3, voting: 0, money: 1, changes: 2 },
            filter: "all",
            shown: 50,
            maxShown: 1000,
            exportUrl: "#",
          }}
          flags={
            <FlagsPanel
              eventId="e1"
              flags={[
                { id: "f1", kind: "burst", level: "high", status: "open", title: "Burst of votes", summary: "412 votes for Yaw Darko in 3 minutes from 2 payers", time: "20:31", facts: [["Contestant", "Yaw Darko (AMA-005)"], ["Payments", "41"], ["Paid from", "024 ••• 118, 024 ••• 119"], ["Usual pace here", "About 30 votes a minute"]], canHold: true, heldVotes: 0, reviewed: null, transactionsHref: "#" },
                { id: "f2", kind: "velocity", level: "medium", status: "open", title: "One payer, many payments", summary: "055 ••• 902 paid 18 times in 10 minutes (180 votes)", time: "19:58", facts: [["Payer", "055 ••• 902"], ["Payments in 10 minutes", "18"], ["Votes", "180"]], canHold: true, heldVotes: 0, reviewed: null, transactionsHref: "#" },
                { id: "f3", kind: "failed_payments", level: "low", status: "fine", title: "Many failed payments", summary: "61% of payments failed in the last hour (37 of 61)", time: "17:05", facts: [], canHold: false, heldVotes: 0, reviewed: "Marked fine by You · 1 Dec 2026, 17:20 · MTN outage", transactionsHref: null },
              ]}
            />
          }
        />
      </EventShell>
    );
  }
  if (screen === "contestant-page")
    return (
      <ContestantPage
        statusLine="Voting closes Sun 20 Dec, 21:00"
        voteUrl="https://votex.eventpeepo.com/ama-2026/v/AMA-001"
        p={{
          id: "k1",
          name: "Kobby Asiedu",
          code: "AMA-001",
          subtitle: null,
          photoUrl: "/dev-samples/cover-1.png",
          event: { id: "e1", name: "Akoma Music Awards 2026", slug: "ama-2026", type: "paid_voting", status: "live", accent: "#c2410c", logoUrl: null, opensAt: null, closesAt: null, ussd: true, ussdDial: "*800*24#" },
          shareCards: true,
          categories: [{ id: "c3", name: "Best Afrobeats Song", votes: 5120, today: 340, rank: 1, of: 5 }],
        }}
      />
    );
  if (screen === "contestant-signin") return <SignInFlow variant="contestant" next="/me" />;
  if (screen === "share-cards")
    return (
      <ShareCards
        back="#"
        name="Kobby Asiedu"
        text="Vote for Kobby Asiedu"
        cards={[
          { key: "story", label: "Status", note: "WhatsApp status and Instagram stories", src: "/dev/card?f=story", w: 1080, h: 1920 },
          { key: "square", label: "Square", note: "Instagram and Facebook posts", src: "/dev/card?f=square", w: 1080, h: 1080 },
          { key: "wide", label: "Wide", note: "X, Facebook and link previews", src: "/dev/card?f=wide", w: 1200, h: 630 },
        ]}
      />
    );
  if (screen === "platform" || screen === "platform-settings") {
    const staff = { userId: "u1", email: "ama@votex.app", role: "owner" as const, scope: "All countries" };
    if (screen === "platform-settings")
      return (
        <PlatformShell staff={staff} active="settings">
          <PlatformSettingsForm initial={{ fee_basis_points: 800, require_verification: true, large_refund_minor: 200000, sms_bulk_limit: 50, ussd_base: "*800#", settlement_wait_hours: 24 }} />
        </PlatformShell>
      );
    return (
      <PlatformShell staff={staff} active="clients">
        <div className={platformPage}>
          <PageHead title="Clients" line="214 clients · 9 waiting for verification" />
          <section className="flex flex-col rounded-lg border border-border bg-bg p-4">
            {[
              ["Akoma Events Ltd", "verified"],
              ["Miss Volta Pageant", "waiting"],
            ].map(([n, v]) => (
              <div key={n} className="flex items-center justify-between border-b border-border py-3 last:border-0">
                <span className="vx-body-md-strong text-fg">{n}</span>
                <Pill tone={v === "verified" ? "success" : "warning"}>{v === "verified" ? "Verified" : "Waiting"}</Pill>
              </div>
            ))}
          </section>
        </div>
      </PlatformShell>
    );
  }
  if (screen === "portal")
    return (
      <EventShell organisation={organiser.name} person={person} event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null, type: "paid_voting" }} active="contestants">
        <PortalView
          eventId="e1"
          status="live"
          settings={{ portal_show_votes: true, portal_show_rank: false, portal_share_cards: true, portal_show_ussd: true }}
          counts={{ total: 96, withEmail: 81, invited: 60 }}
          previewSrc="/dev/card?f=story"
          canEdit
        />
      </EventShell>
    );
  if (screen === "offline")
    return (
      <EventShell organisation={organiser.name} person={person} event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null, type: "paid_voting" }} active="offline">
        <OfflineView
          event={{ id: "e1", tenantId: organiser.id, currency: "GHS", status: "live", free: false }}
          options={[
            { categoryId: "c1", category: "Best Female Vocalist", contestantId: "k3", name: "Esi Arthur", code: "AMA-012" },
            { categoryId: "c3", category: "Best Afrobeats Song", contestantId: "k1", name: "Kobby Asiedu", code: "AMA-001" },
          ]}
          approvers={["Adjoa Mensah"]}
          canManage
          openId={null}
          entries={[
            { id: "o1", date: "24 Nov", contestant: "Kobby Asiedu", code: "AMA-001", category: "Best Afrobeats Song", votes: 500, amountMinor: 50000, method: "cash", methodDetail: "launch event", proofName: "receipt-0098.jpg", proofUrl: null, note: null, status: "approved", by: "Kofi B.", addedAt: "24 Nov 2026, 18:02", mine: true, decidedBy: "Adjoa M.", decidedAt: "24 Nov 2026, 19:10", reason: null },
            { id: "o2", date: "24 Nov", contestant: "Ama Serwaa", code: "AMA-023", category: "Best Female Vocalist", votes: 200, amountMinor: 20000, method: "bank_transfer", methodDetail: null, proofName: "transfer.pdf", proofUrl: null, note: null, status: "approved", by: "Kofi B.", addedAt: "24 Nov 2026, 18:30", mine: true, decidedBy: "Adjoa M.", decidedAt: "24 Nov 2026, 19:12", reason: null },
            { id: "o3", date: "25 Nov", contestant: "Esi Arthur", code: "AMA-012", category: "Best Female Vocalist", votes: 1000, amountMinor: 100000, method: "sponsor", methodDetail: "GoldStar FM", proofName: "goldstar-cheque-0412.jpg", proofUrl: null, note: "Sponsor bought 1,000 votes at the launch", status: "pending", by: "Adjoa M.", addedAt: "25 Nov 2026, 10:12", mine: false, decidedBy: "", decidedAt: null, reason: null },
          ]}
        />
      </EventShell>
    );
  if (screen === "vote")
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        <PublicHeader event={pub.event} back="#" backMobileOnly codeButton={false} />
        <div className="hidden lg:flex lg:flex-1" aria-hidden>
          <BrowserLayout sidebar={<CategoryList event={pub.event} categories={pub.categories} selectedId="c3" compact />}>
            <ContestantGrid event={pub.event} category={pub.categories[0]!} contestants={pub.contestants} activeCode="AMA-001" />
          </BrowserLayout>
        </div>
        <div className="flex flex-1 flex-col lg:fixed lg:inset-0 lg:z-40">
          <span className="vx-anim-overlay absolute inset-0 hidden bg-fg/40 lg:block" />
          <section className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-4 lg:absolute lg:inset-y-0 lg:right-0 lg:w-[min(600px,46vw)] lg:max-w-none xl:w-[600px] 2xl:w-[680px] lg:overflow-y-auto lg:bg-bg lg:px-8 lg:pt-3 lg:pb-8 lg:shadow-[-8px_0_32px_rgb(0_0_0/0.12)] lg:vx-anim-panel">
            <VoteFlow slug="ama-2026" currency="GHS" quickPicks={[1, 5, 10, 50]} defaultPick={10} category={{ id: "c3", name: "Best Afrobeats Song", priceMinor: 100 }} contestant={{ id: "k1", name: "Kobby Asiedu", code: "AMA-001", photoUrl: "/dev-samples/cover-1.png" }} blocked={null} closeHref="#" />
          </section>
        </div>
      </div>
    );
  if (screen === "public")
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        <PublicHeader event={pub.event} />
        <BrowserLayout sidebar={<CategoryList event={pub.event} categories={pub.categories} selectedId="c3" compact />}>
          <div className="lg:hidden">
            <CategoryList event={pub.event} categories={pub.categories} />
          </div>
          <div className="max-lg:hidden">
            <ContestantGrid event={pub.event} category={pub.categories[0]!} contestants={pub.contestants} />
          </div>
        </BrowserLayout>
        <CodeBar slug="ama-2026" />
      </div>
    );
  const rc = /^receipt-(paid|pending|failed)$/.exec(screen);
  if (rc)
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        <PublicHeader event={pub.event} codeButton={false} />
        <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-5 pt-8 md:pt-14">
          <Receipt
            slug="ama-2026"
            showResults
            order={{ reference: "VX-3QF9D7K2", status: rc[1] as "paid", votes: 10, amountMinor: 1000, currency: "GHS", paidWith: "MTN MoMo · 024 ••• 318", paidAt: "2026-11-22T20:14:00Z", failureReason: "Declined", contestant: { name: "Kobby Asiedu", code: "AMA-001", photoUrl: "/dev-samples/cover-1.png" }, categoryId: "c3", categoryName: "Best Afrobeats Song" }}
          />
        </main>
      </div>
    );
  if (screen === "live")
    return <LiveScreen dark event={{ name: pub.event.name, accent: "#c2410c", logoUrl: null, status: "live", showResults: true }} category={{ name: "Best Afrobeats Song" }} rows={pub.rows} qr={await qrSvg("https://votex.eventpeepo.com/ama-2026")} link="votex.eventpeepo.com/ama-2026" />;
  if (screen === "results")
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        <PublicHeader event={pub.event} />
        <BrowserLayout sidebar={<ResultsSidebar slug="ama-2026" categories={pub.categories} selectedId="c3" />}>
          <div className="flex flex-col gap-6">
            <TopThree rows={pub.rows} total={pub.rows.reduce((a, r) => a + r.votes, 0)} className="lg:hidden" />
            <RankList rows={pub.rows} total={pub.rows.reduce((a, r) => a + r.votes, 0)} />
          </div>
        </BrowserLayout>
      </div>
    );

  // Elections (B7, O10) with sample data.
  const elEvent = { ...pub.event, name: "Ridgeview College SRC Elections 2026", slug: "rc-src-2026", type: "election", showResults: false };
  const positions = [
    { id: "p1", name: "President", candidates: PEOPLE.slice(0, 4).map(([name, , , , photoUrl], i) => ({ id: `k${i}`, name, subtitle: ["Level 300 · Computer Science", "Level 300 · Economics", "Level 200 · Nursing", "Level 400 · Law"][i]!, photoUrl: i === 3 ? null : photoUrl })) },
    { id: "p2", name: "General Secretary", candidates: PEOPLE.slice(4, 6).map(([name, , , , photoUrl], i) => ({ id: `s${i}`, name, subtitle: "Level 200", photoUrl })) },
    { id: "p3", name: "Treasurer", candidates: PEOPLE.slice(1, 3).map(([name, , , , photoUrl], i) => ({ id: `t${i}`, name, subtitle: null, photoUrl })) },
    { id: "p4", name: "Women's Commissioner", candidates: PEOPLE.slice(2, 4).map(([name, , , , photoUrl], i) => ({ id: `w${i}`, name, subtitle: null, photoUrl })) },
  ];
  const noop = async () => {
    "use server";
    return null;
  };
  if (screen === "election-verify")
    return (
      <ElectionPage event={elEvent}>
        <VerifyForm slug="rc-src-2026" label="Student ID" action={noop} />
      </ElectionPage>
    );
  if (screen === "election-code")
    return (
      <ElectionPage event={elEvent} back="#">
        <ConfirmCodeForm slug="rc-src-2026" label="Student ID" sentTo="a•••@ridgeview.edu.gh" confirm={noop} resend={noop} />
      </ElectionPage>
    );
  if (screen === "election-ballot")
    return (
      <ElectionPage event={elEvent} wide>
        <BallotFlow slug="rc-src-2026" positions={positions} allowSkip greeting="Abena" cast={noop} />
      </ElectionPage>
    );
  if (screen === "election-done")
    return (
      <ElectionPage event={elEvent}>
        <StateScreen tone="success" icon="check" title="Your vote is in" line="Thank you for voting. Your choices are secret.">
          <div className="-mt-6 flex justify-center">
            <ReceiptCard receipt="B7K2-9QX4" />
          </div>
          <ActionArea>
            <span className="h-14 w-full rounded-md bg-primary" />
          </ActionArea>
        </StateScreen>
      </ElectionPage>
    );
  if (screen === "register")
    return (
      <EventShell organisation="Adom Uni EC" person={person} event={{ id: "e1", name: "Adom University SRC Elections 2026", status: "live", accent: "#c2410c", logoUrl: null, type: "election" }} active="register">
        <RegisterView
          event={{ id: "e1", status: "live", statusLine: "Voting is open · closes Fri 4 Dec, 17:00" }}
          settings={{ label: "Student ID", groupLabel: "College", allowSkip: true }}
          totals={{ registered: 18420, voted: 9812, blocked: 12 }}
          groups={[
            { name: "Engineering", registered: 4100, voted: 2501, blocked: 2 },
            { name: "Science", registered: 3900, voted: 2145, blocked: 4 },
            { name: "Art and Built Environment", registered: 2200, voted: 1144, blocked: 1 },
            { name: "Humanities and Social Sciences", registered: 3600, voted: 1728, blocked: 3 },
            { name: "Health Sciences", registered: 2400, voted: 1056, blocked: 1 },
            { name: "Agriculture", registered: 2220, voted: 866, blocked: 1 },
          ]}
          voters={[
            ["AU/0281/22", "Abena Owusu-Ansah", "Engineering", "10:14", false],
            ["AU/1190/23", "Kofi Agyeman", "Science", null, false],
            ["AU/0473/21", "Esi Quansah", "Health Sciences", "09:52", false],
            ["AU/2045/24", "Yaw Boateng", "Agriculture", null, false],
            ["AU/0918/22", "Akua Sarpong", "Humanities", null, true],
            ["AU/1532/23", "Kwabena Asare", "Engineering", "11:03", false],
          ].map(([memberId, name, group, voted, blocked], i) => ({ id: `v${i}`, memberId: memberId as string, name: name as string, group: group as string, email: "x@adom.edu.gh", phone: null, voted: voted as string | null, blocked: blocked as boolean, blockedReason: blocked ? "Graduated" : null }))}
          count={18420}
          page={0}
          pageSize={200}
          query=""
          canEdit
          locked
        />
      </EventShell>
    );

  // Tickets (B8, O11) with sample data.
  const ttypes = [
    { id: "t1", name: "Regular", description: "General seating", priceMinor: 10000, left: 188, maxPerOrder: 10, votesIncluded: 0, showRemaining: false, state: "on_sale" as const, opensAt: null },
    { id: "t2", name: "VIP", description: "Front seats", priceMinor: 30000, left: 54, maxPerOrder: 4, votesIncluded: 50, showRemaining: true, state: "on_sale" as const, opensAt: null },
    { id: "t3", name: "Table for 8", description: "Reserved table near the stage", priceMinor: 200000, left: 8, maxPerOrder: 2, votesIncluded: 0, showRemaining: true, state: "on_sale" as const, opensAt: null },
    { id: "t4", name: "Early bird", description: null, priceMinor: 8000, left: 0, maxPerOrder: 4, votesIncluded: 0, showRemaining: false, state: "sold_out" as const, opensAt: null },
  ];
  const tEvent = { ...pub.event, description: "A night of music, awards and live performances, hosted at Akoma Arena.", coverUrl: "/dev-samples/cover-2.png" };
  if (screen === "tickets-event") return <TicketEventPage event={tEvent} types={ttypes} hasVoting />;
  if (screen === "tickets-shop")
    return (
      <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-5 pt-6">
        <TicketShop eventId="e1" slug="ama-2026" currency="GHS" subtitle="Awards night · Sat 6 Dec, 18:00" types={ttypes.map((t) => ({ ...t, opensLabel: null }))} />
      </div>
    );
  if (screen === "tickets-wallet") {
    const { qrSvg: q } = await import("@/lib/qr");
    const qr = await q("TK-4F8Q-21C9");
    return (
      <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-5 pt-6">
        <TicketWallet slug="ama-2026" eventName="Akoma Music Awards 2026" when="Awards night · Sat 6 Dec, 18:00 · Akoma Arena" buyer="Ama Owusu" status="paid" reference="TK-ABCDEF123456" failureReason={null} hasVoting
          tickets={[{ code: "TK-4F8Q-21C9", number: 1, of: 2, type: "Regular", votesLeft: 0, checkedInAt: null, qr }, { code: "TK-9A2B-77D0", number: 2, of: 2, type: "VIP", votesLeft: 50, checkedInAt: null, qr }]} />
      </div>
    );
  }
  if (screen === "tickets-admin")
    return (
      <EventShell organisation={organiser.name} person={person} event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null, type: "paid_voting" }} active="tickets">
        <TicketsView
          event={{ id: "e1", type: "paid_voting", currency: "GHS", status: "live", subtitle: "Awards night · Sun 27 Dec, 18:00 · Grand Arena, Accra", payoutReady: true, tz: "Africa/Accra" }}
          show={{ name: "Awards night", startsAt: "2026-12-27T18:00:00Z", endsAt: null, doorsAt: "2026-12-27T17:00:00Z", venue: "Grand Arena", address: "Accra", usesEventStart: false }}
          types={[
            ["Early bird", 10000, 200, 200, 10, "sold_out"],
            ["Regular", 15000, 800, 612, 10, "on_sale"],
            ["VIP", 50000, 150, 96, 50, "on_sale"],
            ["Table for 10", 450000, 20, 12, 500, "not_yet"],
          ].map(([name, price, qty, paid, votes, state], i) => ({ id: `t${i}`, name: name as string, description: null, priceMinor: price as number, quantity: qty as number, sold: paid as number, paid: paid as number, maxPerOrder: 4, salesOpenAt: null, salesCloseAt: null, votesIncluded: votes as number, showRemaining: false, visible: true, state: state as "on_sale", opensLabel: "Tue 1 Dec, 9:00" }))}
          totals={{ paid: 920, revenue: 21380000, checkedIn: 0, votes: 18920, capacity: 1170 }}
          canEdit
        />
      </EventShell>
    );
  if (screen === "scanner") return <Scanner eventId="e1" eventName="Akoma Music Awards 2026" live initial={{ paid: 920, checkedIn: 412 }} />;

  // Nominations (B6, O8) with sample data.
  const nf = [
    { id: "f1", categoryId: null, kind: "choice" as const, label: "Region", help: null, required: true, options: ["Ashanti", "Greater Accra", "Volta"] },
    { id: "f2", categoryId: null, kind: "short_text" as const, label: "Song or work", help: null, required: false, options: [] },
    { id: "f3", categoryId: null, kind: "photo" as const, label: "Photo", help: null, required: false, options: [] },
  ];
  if (screen === "nominate")
    return (
      <div className="flex min-h-dvh flex-col bg-bg">
        <PublicHeader event={{ ...pub.event, type: "nominations" }} codeButton={false} />
        <main className="mx-auto flex w-full max-w-[1040px] flex-1 flex-col px-5 pt-8 md:px-8 md:pt-12 lg:grid lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-16">
          <div className="flex flex-col">
            <h1 className="vx-heading-xl text-fg">Nominate someone</h1>
            <p className="mt-2 vx-body-lg text-muted">Tell us who deserves an award. It is free.</p>
            <div className="mt-8 hidden md:block">
              <NominationSteps steps={[{ title: "Nominate", line: "Free for everyone" }, { title: "Organiser shortlists", line: "After 5 Dec" }, { title: "Public votes", line: "6 Dec – 30 Dec" }]} />
            </div>
          </div>
          <div className="mt-6 flex flex-1 flex-col lg:mt-0">
            <NominateForm eventId="e1" categories={pub.categories} initialCategory="c3" defaultFields={nf} ownFields={{}} allowSelf feeLabel={null} invited={false} action={noop} card />
          </div>
        </main>
      </div>
    );
  if (screen === "nominations")
    return (
      <EventShell organisation={organiser.name} person={person} event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null, type: "paid_voting" }} active="nominations">
        <NominationsView
          eventId="e1"
          filter="to_review"
          query=""
          counts={{ toReview: 41, shortlisted: 58, rejected: 12, maybeSame: 6, total: 312 }}
          statusLine="Open until Wed 25 Nov, 23:59 · 312 received · 41 to review"
          items={[
            ["Ama Serwaa", "Best New Artiste", "14:05", 2],
            ["Kwesi Arthur Jnr", "Best Hiplife Song", "13:52", 0],
            ["Akosua Boateng", "Best Gospel Song", "13:40", 0],
            ["Ama Serwa", "Best New Artiste", "13:31", 2],
            ["Nana Yaw Boakye", "Best Male Vocalist", "13:12", 0],
          ].map(([name, cat, when, dupes], i) => ({ id: `n${i}`, reference: "NM-4F8Q21C9A0B1", name: name as string, category: cat as string, categoryId: "c1", status: "to_review" as const, when: when as string, by: "f•••@gmail.com · email checked", dupes: dupes as number, note: null, details: [{ label: "Region", value: "Ashanti", url: null, photo: false }, { label: "Song or work", value: "Odo Yewu (2026)", url: null, photo: false }, { label: "Social link", value: "instagram.com/amaserwaa.music", url: "https://instagram.com/amaserwaa.music", photo: false }] }))}
          count={41}
          page={0}
          pageSize={100}
          selected={null}
          canEdit
          notSetUp={false}
        />
      </EventShell>
    );
  if (screen === "nomination-form")
    return (
      <EventShell organisation={organiser.name} person={person} event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null, type: "paid_voting" }} active="nominations">
        <FormBuilder eventId="e1" currency="GHS" tz="Africa/Accra" tab="form" categories={pub.categories.map((c) => ({ id: c.id, name: c.name }))} initialScope={null} fields={nf} canEdit
          who={{ nominators: "anyone_code", allowlist: [], allowSelf: true, feeMinor: null, opensAt: null, closesAt: null, ownWindow: true, votingOpensAt: null }} />
      </EventShell>
    );

  if (screen === "organisation") return <OrganisationForm />;
  if (screen === "brand") return <BrandForm organiser={organiser} />;
  if (screen === "events") return <EventsView organisation={organiser.name} person={person} canCreate events={events} filter="all" />;
  if (screen === "categories")
    return (
      <EventShell
        organisation={organiser.name}
        person={person}
        event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null }}
        active="categories"
      >
        <CategoriesView event={{ id: "e1", tenantId: organiser.id, status: "draft", type: "paid_voting", currency: "GHS", priceMinor: 100 }} categories={categories} contestants={168} canEdit />
      </EventShell>
    );
  if (screen === "contestants" || screen === "contestants-cat")
    return (
      <EventShell
        organisation={organiser.name}
        person={person}
        event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null }}
        active="contestants"
        bare={screen === "contestants-cat"}
      >
        <ContestantsView
          event={{ id: "e1", tenantId: organiser.id, name: "Akoma Music Awards 2026" }}
          contestants={people}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          initialCategory={screen === "contestants-cat" ? "c3" : "all"}
          canEdit
        />
      </EventShell>
    );
  const im = /^import-([123])$/.exec(screen);
  if (im)
    return (
      <EventShell
        organisation={organiser.name}
        person={person}
        event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null }}
        active="contestants"
        bare="touch"
      >
        <ImportFlow
          event={{ id: "e1", tenantId: organiser.id }}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          sample={im[1] === "1" ? undefined : { step: Number(im[1]), file: "akoma-nominees.csv", rows: sampleRows() }}
        />
      </EventShell>
    );
  const ov = /^overview(?:-(draft|scheduled|paused|closed))?$/.exec(screen);
  if (ov) {
    const data = OVERVIEWS[ov[1] ?? "live"]!;
    return (
      <EventShell
        organisation={organiser.name}
        person={person}
        event={{ id: "e1", name: data.eventName, status: data.state.kind, accent: "#c2410c", logoUrl: null, type: "paid_voting" }}
        active="overview"
      >
        <OverviewView data={data} />
      </EventShell>
    );
  }

  // O9 / O9b · judges and the judge portal
  const jCrit = [
    { id: "k1", name: "Vocal ability", weightPct: 40 },
    { id: "k2", name: "Stage presence", weightPct: 30 },
    { id: "k3", name: "Song quality", weightPct: 30 },
  ];
  const jPeople: [string, string, Record<string, number>, boolean?][] = [
    ["Adwoa Mensima", "AMA-002", { k1: 8, k2: 8, k3: 9 }],
    ["Ama Serwaa", "AMA-023", { k1: 8, k2: 7, k3: 8 }],
    ["Esi Arthur", "AMA-012", { k1: 7, k2: 7, k3: 7 }],
    ["Efua Mensah", "AMA-017", { k1: 8, k2: 7 }],
    ["Akosua Boateng", "AMA-031", {}],
    ["Naa Ayeley Tetteh", "AMA-040", {}],
    ["Dzifa Agbeko", "AMA-044", {}],
    ["Abena Kyei", "AMA-006", {}],
  ];
  const jEntries = jPeople.map(([name, code, scores], i) => ({ id: `p${i}`, name, code, subtitle: i === 3 ? '"Me Do Wo" live' : null, photoUrl: null, skipped: false, scores }));
  const jAssign = (categoryName: string, entries: number, scored: number, submittedAt: string | null, categoryId: string) => ({
    judgeId: "j1", judgeName: "Ewurabena Quaye", eventId: "e1", eventName: "Akoma Music Awards 2026", eventSlug: "ama-2026", roundName: "Round 2",
    roundClosesAt: "2026-12-23T23:59:00Z", categoryId, categoryName, entries, scored, submittedAt, country: "GH",
  });
  const jRows = [
    { id: "a", name: "Ewurabena Quaye", email: "ewurabena@akomaevents.com", categoryIds: ["c1", "c2"], categories: "Female Vocalist, New Artiste", entries: 24, scored: 24, status: "submitted" as const },
    { id: "b", name: "Kwame Mensah", email: "k.mensah@gmail.com", categoryIds: ["c1", "c2"], categories: "Female Vocalist, New Artiste", entries: 24, scored: 17, status: "scoring" as const },
    { id: "c", name: "Dr. Abena Ofori", email: "aofori@ug.edu.gh", categoryIds: ["c3", "c4"], categories: "Gospel, Highlife", entries: 26, scored: 9, status: "scoring" as const },
    { id: "d", name: "Nii Armah", email: "nii@studio233.com", categoryIds: ["c3", "c4"], categories: "Gospel, Highlife", entries: 26, scored: 0, status: "invited" as const },
  ];
  const jCats = [
    { id: "c1", name: "Best Female Vocalist" },
    { id: "c2", name: "Best New Artiste" },
    { id: "c3", name: "Best Gospel Song" },
    { id: "c4", name: "Best Highlife Song" },
  ];
  if (screen === "judges" || screen === "judges-empty" || screen === "judges-released") {
    const released = screen === "judges-released";
    return (
      <EventShell organisation={organiser.name} person={person} event={{ id: "e1", name: "Akoma Music Awards 2026", status: "live", accent: "#c2410c", logoUrl: null, type: "paid_voting" }} active="judges">
        <JudgesView
          event={{ id: "e1", status: "live", tz: "Africa/Accra" }}
          round={screen === "judges-empty" ? null : { id: "r2", subtitle: "Round 2 · Mon 21 – Wed 23 Dec · judges count for 30% of the result", share: 30, closesAt: null, releasedLabel: released ? "24 Dec 2026, 10:12" : null }}
          publicShare={70}
          criteria={jCrit}
          judges={released ? jRows.map((j) => ({ ...j, scored: j.entries, status: "submitted" as const })) : jRows}
          categories={jCats}
          canManage
          canRelease
          results={
            released
              ? [{ id: "c1", name: "Best Female Vocalist", rows: [
                  { contestantId: "p0", name: "Adwoa Mensima", code: "AMA-002", votes: 18420, publicPct: 38.2, judges: 8.27, final: 51.55 },
                  { contestantId: "p1", name: "Ama Serwaa", code: "AMA-023", votes: 14210, publicPct: 29.5, judges: 7.7, final: 43.75 },
                  { contestantId: "p2", name: "Esi Arthur", code: "AMA-012", votes: 9310, publicPct: 19.3, judges: 7.0, final: 34.51 },
                ] }]
              : []
          }
        />
      </EventShell>
    );
  }
  if (screen === "judge-signin") return <SignInFlow variant="judge" next="/judge" />;
  if (screen === "judge-home")
    return <JudgeHomeView email="ewurabena@akomaevents.com" assignments={[jAssign("Best Female Vocalist", 8, 3, null, "c1"), jAssign("Best New Artiste", 10, 0, null, "c2"), jAssign("Best Gospel Song", 7, 7, "2026-12-22T19:00:00Z", "c3")]} />;
  if (screen === "judge-scoring")
    return <JudgeScoring judgeId="j1" categoryId="c1" judgeName="Ewurabena Quaye" context="Akoma Music Awards 2026 · Round 2" categoryName="Best Female Vocalist" criteria={jCrit} entries={jEntries} />;
  if (screen === "judge-submit") {
    const full = jEntries.map((e, i) => (i === 6 ? e : { ...e, scores: Object.keys(e.scores).length === 3 ? e.scores : { k1: 7, k2: 6, k3: 7 } }));
    return <JudgeSubmitView judge="j1" category="c1" data={{ assignment: jAssign("Best Female Vocalist", 8, 7, null, "c1"), roundLabel: "Round 2", criteria: jCrit, entries: full, locked: false }} />;
  }
  if (screen === "events-empty") return <EventsView organisation={organiser.name} person={person} canCreate events={[]} filter="all" />;
  // wizard-3 (awards), wizard-election-4, wizard-awards3-4 (three rounds), …
  const m = /^wizard-(?:(awards|awards3|election|nominations|tickets)-)?([1-7])$/.exec(screen);
  if (m) return <Wizard organiser={organiser} siteHost="votex.eventpeepo.com" draft={draft((m[1] as Sample) ?? "awards", Number(m[2]))} preview />;
  notFound();
}

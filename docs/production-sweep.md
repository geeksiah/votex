# Production sweep

Started 30 Nov 2026. Goal: a real event can run on Votex with real money, in every event type it needs.
Read with `docs/handoff.md` (what is built) and `docs/build-plan.md` (releases).

## 1. Where things really stand

The core is real, not a demo. Built and tested: organiser sign-in, onboarding, create event, categories,
contestants and CSV import, publish/pause/close, paid voting through Paystack hosted checkout, a signed
webhook plus a status check before any vote counts, an append-only vote ledger, receipts, results, the TV
screen, transactions, refunds, team, activity, share and embed. Data walls and money rules have database
tests.

Why it still feels like a demo:

1. **No payments are switched on.** No Paystack account and no keys, so every vote stops at
   "Payments are not set up yet". Nothing works end to end for a real voter.
2. **The live database does not match the code history.** Migrations were pasted into the SQL editor by
   hand, so Supabase has no record of them. One missed paste and production silently differs.
3. **Free plans everywhere.** Supabase free plan (pauses when idle, small limits), sign-in emails capped
   at 30 an hour and 100 a day. A busy show night or a team signing in at once hits these.
4. **Settings that do nothing.** "Max votes per phone" can be set but checkout ignores it.
5. **Big parts of the asked-for scope are not built:** free polls, elections, nominations, tickets and
   check-in, judges and rounds, contestant portal, USSD, SMS, platform admin, WordPress plugin.

## 2. Gaps found in the money path

| # | Gap | Risk | Status |
|---|---|---|---|
| M1 | No backstop for missed webhooks when the voter closed the page | Paid voters never get their votes | **Fixed**: `/api/cron/reconcile` + `.github/workflows/reconcile.yml` (every 5 min) |
| M2 | A webhook retry for a refunded order errors forever | Paystack retries, noise, hidden failures | **Fixed**: migration `20261130000001_credit_guard.sql` + test |
| M3 | No rate limit on starting orders | Anyone can flood checkout and Paystack | Next |
| M4 | Amount mismatch marks the order failed but money was taken | Voter paid, no votes, nobody alerted | Next: alert the owner and list it for refund |
| M5 | "Max votes per phone" not enforced | Organisers trust a rule that does nothing | Next: phone entered before checkout for MoMo, checked in `start_vote_order` |
| M6 | Results and TV screen re-render the whole page every 10 s per viewer | Show-night load on the database | Next: cached results endpoint, short revalidate, Realtime for the TV screen |
| M7 | No refund-status webhooks | Refunds shown done before Paystack finishes | Next |

## 2b. Progress log

**1 Dec 2026**
- WordPress plugin built (`integrations/wordpress/votex`): shortcode `[votex event="…"]`, a "Votex voting"
  block and a settings page. The zip organisers download is `public/downloads/votex-wordpress.zip`
  (rebuild with `pnpm wp-plugin`). Share & embed now offers the download instead of "coming soon".
- **Elections, end to end** (Flow F, Figma B7 and O10):
  - Database `20261201000001_elections.sql`: voter register with data walls, lock when voting opens
    (then only block/unblock with a logged reason), email codes (hashed, 10 minutes, 5 tries, resend
    limits), 30-minute ballot sessions, secret ballots (no voter, no session, no time stored), receipts,
    results only after close, turnout by group, elections can never take payments, publishing needs a
    register. Tests: `supabase/tests/elections.test.ts`.
  - Voters: `/{slug}` shows Verify for elections → code → one position per screen (desktop: ballot
    list beside it) → review → cast → secret receipt; already voted, not on the list, blocked, session
    ended, closed and paused states; `/{slug}/ballot/check` checks a receipt; results after close.
    Paid-vote pages redirect elections to the ballot; the embed opens the ballot in a new tab.
  - Organisers: "Voter register" in the event menu (turnout tiles, turnout by group, search, paging,
    add, edit, remove, block with reason, export CSV), CSV import with column matching and checks,
    register and ballot settings, overview shows turnout instead of money, "Line under the name" for
    candidates.
  - Needs `RESEND_API_KEY` and `BALLOT_SECRET` in Vercel for codes to send in production.

**2 Dec 2026 · Tickets and check-in, end to end** (Flow G, Figma B8 and O11)
- Database `20261202000001_tickets.sql`: ticket types on any event (price or free, stock, most per
  order, sales window, free votes, "show how many are left", hide), stock held while paying and given
  back after 30 minutes unpaid (pg_cron + the reconcile job), tickets issued once after a verified
  Paystack payment (same webhook and status check as votes, `TK-` references), unguessable ticket codes,
  one scan per ticket (valid / already used / wrong event / refunded / not valid), owner refunds,
  free votes spent with the ticket code into the vote ledger (channel "ticket"), show night (name,
  start, end, doors, venue, address), tickets-only events publish without a closing time.
  Tests: `supabase/tests/tickets.test.ts`.
- Buyers: tickets-only event page (cover, date with "Add to calendar", venue with "Get directions",
  price), "Get tickets" with steppers, sold-out and not-yet states, details and payment method,
  Paystack, confirming, "Your tickets" with one QR per ticket (swipe on phones), save/print and share.
  Voting events show a tickets card on their page; the vote screen offers "Use ticket votes".
- Organisers: "Tickets" in the event menu (numbers, types table, add/edit/delete panel, show night),
  Attendees (search by name, phone or code; check-in status; owner refund), and a full-screen scanner
  for any phone (camera QR via BarcodeDetector or jsQR, typed codes, gate name, vibration). The overview
  shows ticket sales; tickets-only events show sales and check-ins instead of votes. The create wizard
  now goes to the right next screen for every event type.

**3 Dec 2026 · Nominations with the form builder, end to end** (Flow E, Figma B6, B6b and O8)
- Database `20261203000001_nominations.sql`: nominations on nominations-only events (event dates) or
  as a round before voting (own window), form fields per event or per category (10 field types,
  required, help, choices), every answer checked on the server (types, choices, file paths), nominator
  email confirmed with a code (15 minutes, 5 tries), invited nominators (emails or @domains), optional
  self-nomination, optional fee through Paystack (`NM-` references, same webhook and checks), likely
  duplicates found by name in each category, review (shortlist, reject with a note, back to review,
  merge), shortlisting makes the contestant (or joins one with the same name) and copies the photo,
  private file bucket, unverified nominations cleaned up daily, every decision logged.
  Tests: `supabase/tests/nominations.test.ts`.
- Nominators: `/{slug}/nominate` (nominations-only events open straight on it; voting events show a
  "Nominations are open" card), the form built by the organiser, photo/file upload, steps to voting on
  desktop, email code, fee payment, sent, closed and not-yet-open states. The embed hands nominations
  and tickets to a new tab.
- Organisers: "Nominations" in the event menu: chips (To review, Shortlisted, Rejected, Maybe same),
  search, list beside the detail (phones: full screen with Shortlist pinned), bulk shortlist/reject,
  compare and merge, and the form builder (questions, order, editor, live preview, a category's own
  form) with "Who and when" (window, anyone or invited, self-nomination, fee, turn off).
- Needs `RESEND_API_KEY` for nominator codes, like elections.

## 3. Order of work

1. **Make it real (now).** Paystack account and keys (client). Supabase on a paid plan, migrations
   tracked (`supabase db push` from the repo, history baselined). Resend paid plan or own SMTP limits
   raised. CRON_SECRET in Vercel and GitHub. Then a real GH₵ 1 vote end to end on production.
2. **Close the money gaps** M3 to M7 above, each with a test.
3. **Show-night readiness.** Load test (300 payments a minute, 5,000 live viewers), error tracking and
   alerts on webhook failures, daily backups, day-of runbook.
4. **Every remaining feature, built in full:** elections (done 1 Dec) → tickets and check-in (done 2 Dec) →
   nominations with form builder (done 3 Dec) → judges, rounds and the judge portal (done 4 Dec) → free polls (done 5 Dec) → offline votes (done 5 Dec) → fraud flags and review (done 6 Dec) → contestant portal and share cards (done 7 Dec) → platform admin (done 8 Dec)
   with second approval → fraud flags and review → contestant portal and share cards → platform admin
   → SMS add-on. Each one: database + tests, voter screens, organiser screens, every state, matched
   to its Figma frames at 390 / 768 / 1280.
5. **USSD.** Needs a provider contract and shortcode first (Hubtel, Nalo or Hellio); weeks of lead time.
   Built behind its switch so voter and dashboard screens don't change.
6. **WordPress plugin** — done 1 Dec 2026.

7. **Judges and the judge portal** — done 4 Dec 2026. Migration `20261204000001_judges.sql`: criteria with
   weights, judges invited by email with their categories, scoring 0–10 (or "did not perform"), submit locks a
   category, scores hidden from everyone until an owner or admin releases them (all submitted, or a logged
   reason), final result = public vote share + judges' average by the rounds' shares (organiser page and the
   public results). Organiser page `/events/[id]/judges` (O9); judge portal `/judge` (O9b: sign in, home,
   scoring side by side on tablet and desktop, check and submit). Judges can score after public voting closes
   (the final night); the judges round's own closing time ends scoring.
8. **Flow and feel** — done 4 Dec 2026. Event pages share one frame (`events/[id]/layout.tsx`), so the menu
   stays while a section loads with a shimmer skeleton; a top progress bar starts on every tap; menu items show
   a spinner while their page loads. Overview drafts: Publish is never greyed out (it lists what is left),
   checklist actions are buttons, and "Set up" shortcuts replace empty charts. A draft's event page can be
   previewed by its team ("Preview" bar). Events list: "…" menu per event (continue setup, overview and
   publish, preview, share, settings, duplicate, delete draft). Empty money screens say what to do next.
   Desktop sign-in shows the product (approved O4 and B2 screens).

9. **Free polls and offline votes** — done 5 Dec 2026. Migration `20261205000001_free_polls_offline.sql`.
   Free polls: chosen in the wizard's Price step ("Free votes"); each person confirms their email with a
   6-digit code once (12-hour session on that device), then gets 1, 3, 5 or 10 free votes per category, once
   or every day. Contacts are stored only as keyed hashes plus a masked form; choices never reach the team.
   Votes go into the same ledger (web or embed). No payout account needed. Owners can block a voter.
   Offline votes (O13): owners or admins record cash, bank transfer, sponsor or paper-ballot votes with a
   photo or PDF proof; money must equal votes × price; another owner or admin (emailed) approves before the
   votes count ("offline" channel in the ledger); rejections need a reason; everything is in Activity.
   Sign-in: "Create an account" now switches the page to "Create your account" (same email code).

10. **Fraud flags** — done 6 Dec 2026. Migration `20261206000001_fraud.sql`. The database raises flags as
    votes and payments land: burst of votes (≥200 for one contestant in 3 minutes from ≤3 payers and 10× the
    usual pace), one payer with 15+ payments in 10 minutes, more than half of 20+ payments failing in an hour,
    and offline entries of 100+ votes that are a fifth of the category. Flags never stop voting. Activity shows
    "Needs a look" (O19): mark as fine, hold the paid votes (off the results until released; refunds while
    held are not counted twice) or refund from Transactions. The overview shows a red "needs a look" line;
    the payment re-check job emails owners and admins once per new flag. Event settings → Limits has the
    "Flag unusual voting" switch. Platform-wide review (P7) comes with platform admin.

11. **Contestant portal and share cards** — done 7 Dec 2026. Migration `20261207000001_contestant_portal.sql`.
    Organisers add a contestant's email on their entry; Contestants → Contestant portal (O17) sets what they
    see (own votes, place, share cards, USSD) and emails everyone a button that signs them in. Contestants
    sign in at /me with that email (code), and get their page (O17b): photo, votes, today, place, Share to
    WhatsApp, copy link and code, and share cards. Share cards are made on the fly at
    /{event}/card/{code}?f=story|square|wide (Familjen Grotesk, the event colour); the wide card is also the
    link preview for every contestant's vote page. Contestants never see money or other contestants' counts.

12. **Platform admin** — done 8 Dec 2026. Migration `20261208000001_platform.sql`. Votex staff at /platform
    (set `PLATFORM_OWNER_EMAILS`; the first of those to sign in becomes owner, owners invite the rest with a
    role: support, finance, compliance, operations, owner). Today (P8), Clients with search and chips (P1),
    one client (P2: money, agreed Votex fee, suspend/resume, account, events, staff changes), Verification
    (P3: organisers send business name, ID and documents from Settings → Verification; staff approve, ask for
    more or reject, owners are emailed), Payments across clients, Fraud review across clients (P7: mark fine
    or pause a client's payments), Platform settings (P4: default fee, require verification before paid
    events, SMS and USSD defaults), Staff (P5). A suspended client takes no new payments. Every staff change
    is in platform_audit. Not yet: disputes (needs Paystack dispute webhooks).

13. **USSD voting and SMS** — done 9 Dec 2026. Migration `20261209000001_ussd_sms.sql`. Each paid event with
    USSD on gets a short code when published (10, 11, …; kept until 30 days after voting closes), shown in
    Event settings → USSD, Share & embed and on contestant pages. Voters dial the platform number plus the
    code (`*800*24#`), or the number alone and then the code; enter a contestant's code (the digits alone
    work when they point to one contestant); choose a category when there are several; enter the votes;
    confirm; and approve the mobile money prompt (MTN, Telecel, AT through Paystack's direct charge, same
    split as the web; a network code is asked for when Paystack needs one). Votes are credited by the same
    webhook and re-check as web payments, on the USSD channel. Every screen fits 160 characters, and every
    wrong turn (unknown event or contestant, closed, paused, not started, web-only event) has its own
    message. Gateway callback: `/api/ussd/at?key=…` (Africa's Talking format) or `/api/ussd/arkesel?key=…`.
    SMS (Arkesel) is per client, switched on by Votex staff in Platform → client: election codes for voters
    with only a phone number, and ticket links after payment. Bulk messages stay on email. Each text is
    logged (number masked) and counted per client per month.

## 4. What the client must do

| What | Why | Lead time |
|---|---|---|
| Open a Paystack Ghana business account, submit KYC, turn on MoMo, card and subaccounts | No payments without it | Days to weeks — start today |
| Choose a USSD provider and request a shortcode; point its callback at `/api/ussd/at?key=…` | USSD voting | Weeks |
| Open an Arkesel account and register the sender name | SMS | Days |
| Upgrade Supabase to a paid plan | No pausing, backups, limits | Same day |
| Raise email limits (Resend paid plan) | Sign-in codes on busy days | Same day |
| Set the Votex fee % | Currently an example 10% | — |
| Event date and type for the first event | Decides what is built first | — |

## 5. Setting up the payment re-check

1. Make a random secret of 32+ characters.
2. Vercel → votex → Environment variables: `CRON_SECRET` = the secret. Redeploy.
3. GitHub → geeksiah/votex → Settings → Secrets → Actions: `CRON_SECRET` = the same secret,
   `RECONCILE_URL` = `https://votex.eventpeepo.com/api/cron/reconcile`.
4. Apply `supabase/migrations/20261130000001_credit_guard.sql` to the live database.

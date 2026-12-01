# Handoff: where things stand

Read this first when picking up the project in a new workspace.

## Read in this order
1. `AGENTS.md` — working rules (no AI-tool traces, no approval gates since 23 Nov 2026, adaptive design, plain language, bulk actions, gestures).
2. `docs/master-plan.md` — the product, every decision and its date.
3. `docs/build-plan.md` — releases R1–R3, order of work, what the client still has to provide.

## Status (22 Nov 2026)
- **Design: complete and approved** in Figma, file `T5E4ufcU3nSuqgyPJfKchN` (https://www.figma.com/design/T5E4ufcU3nSuqgyPJfKchN).
  - Components page — tokens (`vx · …` variables), text styles, components.
  - Screens / Web App — voter flows B1–B8, B6b.
  - Screens / Admin Dashboard — organiser O1–O19 (incl. O9b judge portal, O17b contestant page), Pattern · Bulk select.
  - Screens / Platform Admin — P1–P8.
  - Screens / States and Messages — edge states, emails, SMS add-on.
- **Build: R1 step 1 (foundations) done 23 Nov 2026; next is step 2 (organiser setup).** Done: Next.js app, `vx` tokens generated from Figma (`design/tokens.json`), core components, money and contrast helpers, database schema with row-level security and data-wall tests, email-code sign-in (O1 mobile and desktop), link-preview helper, CI checks. Live since 23 Nov 2026: Supabase project `votex` (ref `gheqqjqrbqtnwrszjqcl`, London, free plan; foundations migration applied by hand in the SQL editor, so it is not in Supabase's migration history) and Vercel project `votex` (team eventpeepo, deploys from `main`) at https://votex.eventpeepo.com (CNAME on Hostinger; also https://votex-pearl.vercel.app). `NEXT_PUBLIC_SITE_URL` and the Supabase Site URL are https://votex.eventpeepo.com; allowed redirects are localhost:3100, 127.0.0.1:3100, both production addresses and `votex-*-eventpeepo.vercel.app` previews.
- **Sign-in email (23 Nov 2026):** Supabase sends through Resend (`smtp.resend.com`, port 465, sender `Votex <no-reply@votex.eventpeepo.com>`, domain `votex.eventpeepo.com` verified with DNS on Hostinger). The Magic link and Confirm signup templates carry the 6-digit code (`{{ .Token }}`, also in the subject) plus a same-browser link handled by `/auth/callback`. Limit: 30 auth emails an hour (Supabase Rate Limits), Resend free plan 100 a day. The template wording is interim; match it to the approved email design in "Screens / States and Messages".
- **Design follow-ups:** new platform image for O1 sign-in (decided 22 Nov 2026, see master plan §2 "Images and link previews"); tablet O1 sign-in frame; muted-on-subtle text is 4.40:1 in light mode (below AA) on the Closed badge and empty search field.

## Status (23 Nov 2026, late): paid voting end to end
Built without approval gates (client decision, AGENTS.md rule 1):
- **Organiser:** event overview in every state (draft checklist and Publish, scheduled countdown, live, paused with reason, closed); publish/pause/open/close through `change_event_status` with Activity logging; categories and contestants with live vote counts; transactions with filters, export, detail sheet and owner-only refunds (`refund_vote_order`, ledger reversal); activity feed; share & embed (links, QR per category/contestant, printable QR sheets, embed widget at `/embed/{slug}` + `public/votex.js`); event settings with the Lock rule (changes after opening need a reason, logged); team and invites; organisation settings; payout account (`/settings/payout`, Paystack subaccount); finance.
- **Voters:** `/{slug}` event page, `/{slug}/c/{id}` category, `/{slug}/v/{CODE}` vote (panel on desktop), Paystack hosted checkout, `/{slug}/r/{reference}` confirming → receipt (polls and re-checks Paystack for late MoMo approvals), `/{slug}/code`, `/{slug}/results`, `/{slug}/live` TV screen (`?theme=light`), receipt lookup on the home page.
- **Money integrity:** price set in the database (`start_vote_order`); votes credited only by `credit_vote_order` (service role) after a signed webhook plus a Paystack status check; each payment credited once; append-only ledger; payers stored masked with a keyed hash (no full numbers).
- **Database:** migrations 000007–000011 applied to the live project by hand in the SQL editor on 23 Nov 2026; scheduled events open and finished events close every minute (pg_cron job `votex-event-status`).
- **Not built yet:** free polls (voting with phone codes), elections, nominations, tickets, judges, contestant portal, USSD, SMS, platform admin, payout account change with a second approver, refund status webhooks, per-phone vote limit at checkout.

## To go live with payments (client)
1. In Vercel → votex → Settings → Environment variables, add `PAYSTACK_SECRET_KEY` (test key first) and `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project settings → API). Add the same to `.env.local` for local runs.
2. In Paystack → Settings → API keys & webhooks, set the webhook URL to `https://votex.eventpeepo.com/api/paystack/webhook`.
3. Redeploy, add the payout account at `/settings/payout`, publish an event, vote.

## Waiting on the client
- Build plan approval.
- Paystack test keys as environment variables `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY` (never pasted in chat).
- Votex fee %, SMS prices, bulk limit.
- USSD deferred (no budget yet).

## Access the new workspace needs
- GitHub: read/write on `geeksiah/votex`.
- Figma: edit access to the file above.
- Supabase: the organisation that will hold the Votex project.

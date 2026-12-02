# Onboarding Dashboard

Next.js app in the same style as `analytics` / `rs-analytics`. Same environment:
Supabase Google sign-in (same project and `profiles` table) and the same HubSpot
private-app token.

## Env (`.env.local`)

- `HUBSPOT_ACCESS_TOKEN`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

## Tabs

- **Onboarding Trials**: a "Fix now" list at the top of new trials (in the date range) whose "Is this an Inbound Account?" doesn't match the rule or is blank. Below that, Onboarding 2 deals by AL/RS and inbound (its latest deal in the four sales/lead pipes created before the trial, found through the trial, its contact or its company, is an inbound lead deal; with no such deal, a WhatConverts phone call or web form from its phones or email; with neither, the rep's "Is this an Inbound Account?" stands), stage.
- **Trial Attribution**: each trial credited to the channel of its inbound lead deal, using the AL / RS
  Monthly Reporting rules (`lib/attribution/` — the classifiers are verbatim copies; keep them in sync).
- **Salesmen Performance**: trials, paid and days-to-pay by Sales Rep.
- **Sales Timeline**: paid accounts (by Date Paid), lead → trial → paid times, paid per rep per month.
- **Closed vs Opened**: inbound lead deals that went Closed - Won, the Onboarding 2 account each became,
  lead → closed → opened timing, and a monthly reconciliation of closed-won vs trials.
- **Sales Activity**: open inbound leads that have gone idle, where they sit, handoff by rep, win chance by
  lead age, which workflows send email, and a live feed of calls / meetings / notes / tasks (`lib/leads.ts`).
  Emails are missing from the feed until the HubSpot private app gets the sales-email read scope.
  Rep review: what each rep holds (Working stage, else Deal Owner, else last to touch it); only Scheduled Appt is allowed, Working-stage leads are flagged. Each deal's notes/calls expand inline, and "Summarize" asks Claude (ANTHROPIC_API_KEY) for a manager summary to copy or download; nothing is sent automatically.
- **Linking Rules**: how a trial is tied to its origin deal (`lib/rules.ts`) vs the "Is this an Inbound Account?" field, shown only for comparison.

Tab ids share `profiles.allowed_tabs` with the marketing dashboard; admins see every tab.

Run: `npm run dev` (port 3000, matching the Supabase redirect allow-list used by `analytics`).

## Export

The Fix-now list and the Trials table have **Export CSV**. Each row adds the Onboarding 2 deal ID, the account form's email and phone numbers (Main business phone, Phone number, SMS capable phone, Phone(s) forwarding to service, Phone to collect credit card), and WhatConverts leads found for those phones or that email in the 400 days before the trial. WhatConverts needs `WHATCONVERTS_API_TOKEN` and `WHATCONVERTS_API_SECRET`; without them the export skips that part. At most 1,000 trials per export are searched (WhatConverts allows 10,000 requests a day).

## Resolving Fix-now rows

A row on the Fix-now list can be marked **Resolve** (with an optional note) so it stops showing; **Resolved (N)** lists them with who resolved each and lets you unresolve. They're stored in the shared Supabase project: run `supabase/migrations/onboarding_0001_resolved.sql` once in Supabase's SQL Editor. Anyone with the Onboarding Trials tab (or an admin) can resolve.

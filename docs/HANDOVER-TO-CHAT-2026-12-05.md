# Handover to Chat (5 December 2026)

From the Claude Code sessions (24 Nov to 5 Dec 2026). It replaces the status
in `docs/HANDOVER-CHAT-2026-11-18.md`; where they disagree, this file wins. The
repo and `CLAUDE.md` are the source of truth for how things work.

## Corrections to the 5 Dec "Handover from chat"

- **Repo HEAD is not a93cfa2.** v3.4 is `8137a8b`; work after it (Microsoft
  sign-in and fixes, 5 Dec) is committed but not yet in a version.
- **Login is a 6-digit emailed code now, not a link.** Since v3.2 (30 Nov) the
  login email has no one-tap link at all. Company email scanners (Electrolux's
  IT) opened the link and used it up, and the code with it, because they share
  one token. The Microsoft plan's "floor staff keep the emailed code and link"
  should read "keep the emailed code". `CLAUDE.md`'s rule is already
  "Emailed login codes only" (see below).
- **UltraHuman is not placeholder.** It is a live client site (details below).
- **"No TypeScript tests"** is out of date: 12 Vitest files (120 tests) plus
  19 database test files (703 checks) run before every release.
- **Section 5 gaps:** rate limit on `/api/retest/start` is in the database;
  the `&apos;` bug is gone; S6 (reporting gap) is done (lead figure "completed
  but not proven"); S8 em dashes are gone from UI and email; "G'day" is gone
  (home page says "Welcome back"). S5 accessibility is mostly done: the video
  iframe has a title, progress bars have roles, quiz and quick check results
  are announced and focused. Still open from S5: video captions (Bunny, per
  video) and one remaining `text-gray-400`.

## Where things stand

| Site | Version | Notes |
|---|---|---|
| Octolab demo, lms.octolab.com.au | **v3.1** | Its database has every migration (to `20261201000200`). Deploy held: its `.env.local` has no `SUPABASE_ACCESS_TOKEN`, so its login email can't be switched to codes yet. |
| Ultrahuman, lms.ultrahumantraining.com | **v3.4** | Supabase Sydney, Vercel `ultrahumantraining`, Bunny library 819242. Ring Pro course. |
| Electrolux (EHP), lms.ehptraining.com.au | **v3.4** | Supabase Sydney "EHP Training", Vercel `electroluxtraining`. 700 Series and BUGG barbecue courses. |

Both client sites have the code login email live (checked 30 Nov). Neither has a
skill list yet.

## How releases work now

- Code is changed and tested only in `C:\Users\mick\LMS Build OUt` (the demo).
- `npm run release:mark -- --version vX.Y` runs every check, tags, pushes to
  every GitHub copy, then **lists each client folder** with its update commands.
- In each client folder: `npm run client:update -- --version vX.Y`. It applies
  database changes, redeploys email functions if they changed, deploys the
  site, then updates the login email settings **after** the deploy (so nobody is
  emailed a code the site can't take). Accepts "y" or "yes" (since v3.1).
- Client folders: `C:\Users\mick\UltraHuman LMS`, `C:\Users\mick\Electrolux LMS`.
  New client: `docs/NEW-CLIENT.md`.
- Mick's Vercel CLI login drops out every day or two ("Not authorized" during
  deploy): `npx vercel login`, then run the update again.

## What was built since the 18 Nov handover

- **Ultrahuman and Electrolux** set up as client sites, each with its own brand
  file (`brands/ultrahuman.ts`, `brands/electrolux.ts`), database, email
  domain, Bunny library and Vercel project.
- **Welcome page and Settings:** client front page with logo and wording,
  editable by admins on `/settings`.
- **Admins do training too:** "My training" for admins shows courses assigned to them.
- **Side menu** with sections, fold-away headings and optional drop-downs; name
  and role at the top. **Home page:** Welcome back, continue learning, quick
  checks, latest messages, my training.
- **Thumbnails:** from Bunny (upload or pick one of five frames); course cover
  pictures (bucket `course-covers`). Upright phone videos shown whole.
- **Quiz and quick check one question at a time**, marked straight away with
  the question maker's explanation. The database keeps the first answer to each
  question (`check_quiz_answer`, `check_retest_answer`).
- **Written answers can go to the manager** (tick per prompt).
- **Instant saves** for tick boxes and dropdowns; "Not saved yet" and a leave
  warning for text.
- **Mastery** (`20261201000100_mastery.sql`): one skill list per site, a skill
  per question (from the question maker's new optional `skill` field, spec in
  `docs/QUESTION-MAKER-SKILLS.md`, or in the builder). Scoring in the database:
  first answers only; quick check answers count 3, drills 2, quiz 1; weight
  halves every 60 days; at least 3 answers for a level. Staff see levels only
  (Learning, Getting there, Confident, Mastered); managers, viewers and admins
  see percentages on Reporting > Skills, for their scope only. 60-second drills
  (3 a day). Admin Skill list page. Home page skills card with a ring, radar and
  level bars; admins on a site with no skills see a labelled sample preview.
- **Login:** emailed 6-digit code, 2 hours; "I already have a code"; logged out
  after 28 days without use (`lib/idle.ts`, `proxy.ts`).
- **Email jobs** use a new-style secret key when set (`npm run functions:key`);
  Ultrahuman done.
- **Old addresses:** lms.kenshu.com.au and kenshu-lms.vercel.app redirect (308)
  to lms.octolab.com.au.
- **Handouts** in `docs/handouts/` (not committed): Ultrahuman admin guide, and
  "Training platform - Design and ideas" (light and dark PDFs).

## Microsoft sign-in (built 5 Dec, not yet in a version)

Built in the dev folder (commit `b9b8bc2`), not yet released or tested with a
real Microsoft account. The plan in the 5 Dec handover was followed, with these
adjustments:

- Floor staff keep the **emailed code** (there is no link any more).
- `npm run auth:setup -- --apply` already sets "sign-ups off" through the
  Management API, so step 4 is enforced by script on every client update. Still
  test it with a real account.
- The Azure provider settings are applied by `auth:setup` from `.env.local`
  (`MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`),
  not the dashboard. It refuses `common`/`organizations` tenants, requires an
  email from Microsoft, never prints the secret, and switches Microsoft off for
  any brand without `microsoftLogin`.
- A refused sign-in goes to `/login?error=microsoft` with the agreed wording
  (and "Ask for access" when sign-up is on). Someone signed in at Microsoft but
  not active on People is signed straight back out.
- Checklist: `docs/NEW-CLIENT.md` section 7b. `CLAUDE.md` rule updated.
- Needs from Mick before testing: a Microsoft test tenant, an Entra app with the
  redirect URI and the `xms_edov` claim, and the client secret's expiry date.

## Still to do

**Mick (accounts and checks)**
1. Demo: add a Supabase access token to `C:\Users\mick\LMS Build OUt\.env.local`,
   then the demo can go to v3.4 and its email switch to codes.
2. Electrolux: log in with a real work address and confirm the code email gets
   through their security, and how fast.
3. Set up a skill list on each client site, and add the `skill` field to the
   question maker's LMS lesson export.
4. Microsoft test tenant and Entra app (for Microsoft sign-in).
5. Ultrahuman and Electrolux: support email address, privacy and terms links.
6. Later: remove lms.kenshu.com.au from Vercel and DNS once nobody uses it.

**Code**
1. Done 5 Dec: Microsoft sign-in (needs a real-account test), the
   `seed:mastery` fix, `HANDOVER.md` and `EMAIL-SETUP.md` updated, the last
   light grey fixed. Captions are a Bunny setting (Mick).
2. SCORM (left for later): run an import end to end in the browser on the live project; put an
   exported zip through SCORM Cloud or Moodle before any customer gets one.
3. Release the above as the next version (v3.5).

**Ideas, not started**
- "Keep me logged in on this device" tick box for shared store computers.
- WhatsApp for course and message notices: start with a "Share to WhatsApp"
  button for managers; automatic WhatsApp later if it gets used.
- Course-aware tutor chatbot (backlog).

## Watch out for

- Supabase's live databases refuse `DELETE` or `UPDATE` without `WHERE`; the
  local PGlite tests don't. `tests/migrations.test.ts` catches `DELETE` without
  `WHERE`.
- Client databases are production with real staff: never email or change them
  without Mick, and never use their service keys for exploring.

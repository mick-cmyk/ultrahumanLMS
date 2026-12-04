# Handover from chat (18 Nov 2026, updated 5 Dec 2026)

Decisions and changes from Mick's chat sessions (23 Oct to 17 Nov) that are not in the code yet. Repo HEAD is still a93cfa2. Read with `docs/HANDOVER.md` and `CLAUDE.md`. Where this file disagrees with `lms-build-spec.md` or `docs/COWORK-BRIEF.md`, this file wins.

## Status at 5 Dec 2026 (read first)

Sections 1 to 5 were written on 18 Nov. Checked against `docs/HANDOVER.md` (21 Nov) and the repo on 5 Dec:

- **1. Rename to Octolab:** done. `brands/octolab.ts`, live at https://lms.octolab.com.au, email through `mail.octolab.com.au`, old Kenshu addresses 308 to the new domain. Leftovers are in `docs/HANDOVER.md` To do (2, 3, 4, 6).
- **2. SCORM:** built (import, player, export in the browser and as a CLI). Export checked by Mick in an online viewer on 24 Nov. Import not yet run end to end in a browser against the live project, and no exported zip has been through SCORM Cloud or Moodle yet (HANDOVER To do 5).
- **3. Supabase access:** resolved. The project sits in the Pro org of the test@mickrussell.com login and the MCP connector works again.
- **4. Deploy and magic-link template:** resolved; both live.
- **5. Known gaps:** migration drift repaired 19 Nov; `/api/retest/start` rate limit moved to the database (`20261118000200_rate_limit.sql`). Still open: UltraHuman, accessibility and wording fixes S5, S6, S8 and the `&apos;` bug (confirm whether fixed), end-to-end browser tests.
- **6. Sign in with Microsoft:** new, not started. Below.

## 1. Rename the brand: Kenshu to Octolab (decided 17 Nov)

Mick renamed the demo brand from Kenshu to Octolab. Nothing in the repo says Octolab yet.

**Blocker: the new domain is not decided.** Ask Mick before touching Vercel, Supabase URLs or email setup. `lms.octolab.com.au` is the likely guess, not a decision.

Code changes (safe to do now):
- `brands/kenshu.ts` becomes `brands/octolab.ts` (`id: 'octolab'`, name Octolab). Keep `primaryColor: '#ED4E05'`; the orange "Kenshu LMS" design system carries over unless Mick says otherwise. Register it in `brands/index.ts` and make it the default `NEXT_PUBLIC_BRAND`. Fix the awkward comment line above `primaryColor` while there.
- `links.website`, `supportEmail`, `emailFromName`, `voice.emailSignoff`: ask Mick for real values; do not invent addresses.
- `seed/kenshu.ts` and the `seed:*` scripts in `package.json`; Kenshu references in `scripts/brand-build.ts`, `scripts/email-setup.ts`, `scripts/login-link.ts`. Demo emails (`@kenshu-demo.invalid`) may stay or change; the DB only requires `.invalid`.
- Run `npm run brand:build` to regenerate `supabase/templates/magic_link*.html`, then `npm run typecheck`.
- Update `CLAUDE.md`, `docs/HANDOVER.md`, and the new-brand guide wording.

Mick's jobs once the domain is known (account access, not code): Vercel domain; Supabase Site URL, redirect URLs and the hosted magic-link template (Authentication > Emails > Templates); Resend domain and DNS; then `npm run email:setup -- --app-url https://<new domain>`.

## 2. SCORM import and export (agreed 29 Oct, nothing built)

This lifts the "No SCORM" v1 exclusion in `lms-build-spec.md` and `docs/COWORK-BRIEF.md`. Update both when the work lands.

Decisions:
- SCORM 1.2 first. SCORM 2004 only if a supplier asks.
- **Import:** a new lesson type `scorm`. An imported package's `passed` or `completed` counts as the lesson's pass. SCORM lessons skip the delayed re-test (re-test questions live in the LMS, not the package).
- **Export:** self-contained package (MP4s plus a built-in player and quiz in the zip), so a client's retail customer (e.g. JB Hi-Fi) can load it into their own LMS. No calls back to Octolab, so no launch tokens. Exported courses drop the re-test (a package cannot send email days later). Hosted-wrapper export can come later if needed.

Build order:
1. Migration: `scorm_packages`, `scorm_attempts`, lesson type field. Same privilege allowlist and function lockdown as `20261017001000_lockdown.sql`; new pgTAP tests.
2. Import runtime: signed direct upload to storage (Vercel request bodies cap near 4.5MB; Supabase free plan caps a file at 50MB), parse `imsmanifest.xml`, serve package files through a same-origin route (the SCORM API is found via `window.parent`, which fails cross-origin), SCORM 1.2 API shim, map status and score onto `lesson_progress` so reporting needs no change.
3. Export as a CLI, not a web route (zips with video are too big for a Vercel function): `npm run scorm:export -- --course <id>` writes a zip locally. Needs MP4 renditions enabled in the Bunny library (confirm).
4. Test the exported zip in a reference SCORM host (SCORM Cloud or Moodle) before it goes to a customer.

Related: ANVIL (Mick's SCORM 1.2 game harness) has an open "launch token design" item. Only relevant if games run hosted inside the LMS, not for the self-contained export.

## 3. Supabase project and access (24 Oct)

- LMS Demo V1 (ref `nfghpuwtdokoleobjekq`) was transferred to another Supabase account. The ref did not change, so env vars are unchanged.
- The old Learning-Map and default test projects were deleted.
- Since the move, the Supabase MCP connector gets "You do not have permission" on this project. DB tests cannot run through it until Mick restores access (add the connector's login to the new org, or reconnect it). Do not work around this.

## 4. Unconfirmed since 23 Oct (check, do not assume)

- Whether the orange brand (a93cfa2) was deployed with `npx vercel deploy --prod`.
- Whether the regenerated hosted magic-link template was pasted into Supabase.

## 5. Unchanged known gaps

See `docs/HANDOVER.md`: migration version drift (reconcile before UltraHuman's Sydney project), placeholder UltraHuman brand values, a11y and wording fixes S5, S6, S8 and the literal `&apos;` bug, in-memory rate limit on `/api/retest/start`, stale `docs/EMAIL-SETUP.md`, no TypeScript or end-to-end tests.

## 6. Sign in with Microsoft for supplier staff (decided 5 Dec 2026, not built)

Some suppliers run Microsoft 365. Their staff should be able to sign in with their work Microsoft account. Floor staff keep the emailed code and link exactly as now. Both methods end at the same People list, so roles, scopes, reporting and the developer lock don't change.

Decisions (Mick, 5 Dec):
- **Per brand, off by default.** Only a deployment whose brand file switches it on shows the button.
- **Option 1: locked to the supplier's own Microsoft directory.** Each brand deployment accepts Microsoft sign-ins from one company (the supplier) only, via Supabase's Azure "Tenant URL" (`https://login.microsoftonline.com/<tenant-id>`). Retail head office or anyone else with their own Microsoft account uses the email code instead. Widen only if a client asks.
- **Still invite-only.** A Microsoft sign-in only works for someone already on the People list (or approved through self sign-up). Supabase links the Microsoft identity to the existing user with the same email automatically. Never create accounts from a Microsoft sign-in.

Build:
1. `brands/types.ts`: optional `microsoftLogin?: { enabled: boolean; buttonLabel?: string }`. Off when absent. Leave `brands/octolab.ts` off until Mick has a test tenant.
2. `components/login-form.tsx`: a "Sign in with Microsoft" button above or below the email box when enabled: `supabase.auth.signInWithOAuth({ provider: 'azure', options: { scopes: 'email', redirectTo: `${origin}/auth/callback` } })`. Keep the email code path unchanged and first for floor staff. Also show it on the client welcome page login (`components/welcome`).
3. `app/auth/callback/route.ts` already exchanges `?code=` (PKCE), so the OAuth return lands there. Add a separate error for a refused Microsoft sign-in (`/login?error=microsoft`) with plain wording: "That Microsoft account isn't set up here. Use the email you were added with, or ask your manager." Don't reveal whether an email exists.
4. Confirm "Allow new users to sign up" stays OFF in Supabase Auth so an unknown Microsoft account cannot create a user. Test it (step 7); don't assume.
5. Self sign-up: if a Microsoft sign-in is refused and the general sign-up page is on, offer "Ask for access" the same way the email path does.
6. Docs: `docs/NEW-CLIENT.md` gets a "Microsoft sign-in" section; `CLAUDE.md` Rules: "Magic links only" becomes "Email code or link for everyone; Sign in with Microsoft per brand, locked to the supplier's tenant; no passwords".
7. Tests (with a real Microsoft work account in a test tenant):
   - an existing user signs in with Microsoft and lands with their normal role;
   - the same person can still use the email code;
   - a Microsoft account from the right tenant whose email is NOT on the People list is refused and no `auth.users` or `public.users` row is created;
   - an account from another tenant (or a personal Outlook account) is refused at Microsoft;
   - a deactivated user is refused;
   - a brand with the setting off shows no button.

Mick's jobs (account access, not code; dashboard changes are his):
- Register an app in Microsoft Entra ID (free): single tenant in the supplier's directory, or in Mick's test tenant first. Redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`.
- Turn on the optional `xms_edov` claim on that app (Supabase's recommendation, so unverified Microsoft emails can't be used to take over an existing user).
- In Supabase, Authentication, Sign In / Providers, Azure: client ID, secret, and the Tenant URL for that supplier.
- The supplier's IT admin may need to grant admin consent once before staff can use it. Put this in the onboarding checklist.
- The client secret expires (Entra sets 6 to 24 months). Note the date and renew it, or Microsoft sign-in stops.

Known support issue: the email must match exactly. If someone was added as `jsmith@` and Microsoft reports `john.smith@`, they're refused. Fix by correcting the email on People.

Later, not now: full SAML SSO with automatic staff sync. The demo org is now on Supabase Pro, so it's possible per project, but only when a large client asks.

References: https://supabase.com/docs/guides/auth/social-sign-in/auth-azure and https://supabase.com/docs/guides/auth/auth-identity-linking

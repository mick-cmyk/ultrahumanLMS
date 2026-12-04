# Email setup (Resend)

These emails leave the platform:

| Email | Sent by | Through |
|---|---|---|
| Login code (6 digits, no link) | Supabase Auth | Resend **SMTP** |
| Quick check + one reminder | `retest-dispatch` edge function (hourly cron, Sydney send window) | Resend **API** |
| Weekly manager summary | `weekly-digest` edge function (hourly cron, acts Mondays) | Resend **API** |
| New course, updates and message emails | `course-notify` edge function (every 10 minutes, hourly limit) | Resend **API** |
| Welcome, sign-up and approval emails | the app (`lib/email.ts`) | Resend **API** |

The login email never carries a one-tap link: company email scanners open
links and use them up, and the code with them (they share one token).

The brand file (`brands/<brand>.ts`) decides the sender name, logo, colours
and sign-off. Each deployment has its own Supabase project, Vercel project and
sending subdomain.

## Current setup: Octolab demo

| Setting | Value |
|---|---|
| App | `https://lms.octolab.com.au` (Vercel project `kenshu-lms`) |
| Supabase project | LMS Demo V1, `nfghpuwtdokoleobjekq` |
| Resend domain | `mail.octolab.com.au` (region Tokyo, verified 19 Nov 2026) |
| Sender | `LMS Demo by Octolab <training@mail.octolab.com.au>` |
| Login email subject | `Your LMS Demo by Octolab` (the demo still sends the older one-tap link until it gets an access token; client sites send codes) |

## 1. Resend account and domain (~15 min + DNS wait)

1. Sign up at resend.com.
2. **Domains, Add domain.** Use a sending subdomain, e.g. `mail.octolab.com.au`
   (a subdomain keeps this traffic off the main domain's reputation).
3. Resend shows the DNS records (DKIM TXT, plus MX/SPF for the bounce
   subdomain). Add them at the DNS host and click **Verify**. Usually minutes,
   can be a few hours.
4. **API Keys, Create.** Permission: *Sending access*, restricted to that
   domain. Copy it; Resend only shows it once.

Until the domain verifies, Resend only lets you send to your own signup
address.

## 2. Prove it works from your machine

In `.env.local` set `RESEND_API_KEY`, `EMAIL_FROM` (e.g.
`LMS Demo by Octolab <training@mail.octolab.com.au>`) and `APP_URL`, then:

```bash
npm run email:preview
```

Writes `email-previews/*.html` to look at.

```bash
npm run email:send -- you@yourdomain.com
```

Two emails marked `[TEST]` should land. Check them on your phone and check
they're not in spam.

## 3. Turn on the scheduled emails

One-time on this machine:

```bash
npx supabase login
```

Then one command does the rest:

```bash
npm run email:setup -- --live
```

It makes a fresh `CRON_SECRET`, sets the edge function secrets from the brand
file and `.env.local`, deploys `retest-dispatch` and `weekly-digest`, and
schedules the two hourly jobs. The project comes from
`NEXT_PUBLIC_SUPABASE_URL`, so there is nothing to link. Safe to re-run; run
it again after changing the brand file or `EMAIL_FROM`. Without `--live` the
functions only log what they would send.

## 4. Login emails through Resend

Supabase's built-in mailer is capped at a few emails an hour, so Auth sends
through Resend's SMTP. One command sets all of it, from the brand file and
`.env.local` (`RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL` and
`SUPABASE_ACCESS_TOKEN`; secrets are never printed):

```powershell
npm run auth:setup -- --apply
```

It sets the site URL and redirect list, sign-ups off, Resend SMTP, 100 emails
an hour, the brand's login code email (6 digits, 2 hours) and its subject, and
Sign in with Microsoft (on only for a brand that switches it on). It waits
until the live site can take a code (`/auth/code-ready`), so deploy first.
`npm run auth:setup` on its own shows the current settings. `client:update`
runs it after the deploy whenever the brand or email template changed.

## Safety rails already built in

- **No key = dry run.** Every send is logged, nothing goes out. `EMAIL_DRY_RUN=1`
  forces that even with a key.
- **Demo addresses are never emailed.** Anything ending `.invalid` is skipped
  by the edge functions, and the login form refuses it before asking Supabase.
- **Idempotency keys** on every send, so a cron that fires twice can't email a
  learner twice.
- **Retries** on Resend rate limits and outages; bad addresses fail fast.
- Each unit's `brand_color` and `logo_url` style its staff's re-test emails,
  with automatic dark or light button text.

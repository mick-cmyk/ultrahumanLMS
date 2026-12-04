// Set a hosted Supabase project's sign-in settings for this deployment, through
// the Management API. Run from the deployment's own folder:
//
//   npm run auth:setup            show the current settings
//   npm run auth:setup -- --apply set them
//
// --apply sets: site URL and redirect allow list (APP_URL), sign-ups off
// (accounts are only made by admins, managers or approved requests), Resend as
// the mail server, the brand's login email (a 6-digit code, 2 hours) and
// subject, 100 login emails an hour, and Sign in with Microsoft (on and locked
// to the supplier's directory only when the brand switches it on). It waits until the live site can take
// a code (/auth/code-ready), so deploy first.
//
// Needs in .env.local: NEXT_PUBLIC_SUPABASE_URL, APP_URL, NEXT_PUBLIC_BRAND,
// RESEND_API_KEY, EMAIL_FROM and SUPABASE_ACCESS_TOKEN (a personal access
// token with Project Settings read-write). Secrets are never printed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { getBrand } from '../brands';
import { die, parseArgs } from './db';
import { azureSettings } from '../lib/microsoft';

const env = process.env;
const ref = env.NEXT_PUBLIC_SUPABASE_URL?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
if (!ref) die('NEXT_PUBLIC_SUPABASE_URL in .env.local must look like https://<ref>.supabase.co');
if (!env.SUPABASE_ACCESS_TOKEN) die('Add SUPABASE_ACCESS_TOKEN to .env.local (see docs/NEW-CLIENT.md).');
const api = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const headers = { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' };
const hide = (s: string) =>
  [env.RESEND_API_KEY, env.MICROSOFT_CLIENT_SECRET].reduce<string>((out, secret) => (secret ? out.split(secret).join("<hidden>") : out), s);

const SHOW = ['site_url', 'uri_allow_list', 'disable_signup', 'smtp_host', 'smtp_port', 'smtp_user',
  'smtp_admin_email', 'smtp_sender_name', 'mailer_subjects_magic_link', 'mailer_otp_length', 'mailer_otp_exp', 'rate_limit_email_sent', 'external_azure_enabled', 'external_azure_url'];

async function show() {
  const res = await fetch(api, { headers });
  if (!res.ok) die(`Could not read the settings (${res.status}): ${hide(await res.text())}`);
  const cfg = await res.json();
  const out: Record<string, unknown> = {};
  for (const k of SHOW) out[k] = cfg[k];
  out.smtp_password_set = Boolean(cfg.smtp_pass);
  console.log(JSON.stringify(out, null, 2));
}

async function apply() {
  const brand = getBrand();
  const appUrl = (env.APP_URL ?? '').replace(/\/$/, '');
  if (!appUrl.startsWith('https://')) die('APP_URL in .env.local must be the real https:// site address.');
  const from = (env.EMAIL_FROM ?? '').match(/^(.*?)\s*<([^>]+)>$/);
  if (!from) die('EMAIL_FROM in .env.local must look like: Name <address@your-domain>');
  if (!env.RESEND_API_KEY) die('Add RESEND_API_KEY to .env.local.');

  // Never email codes before the live site has a box to type them in.
  const ready = await fetch(`${appUrl}/auth/code-ready`, { redirect: 'manual' }).catch(() => null);
  if (!ready || ready.status !== 200 || (await ready.text()) !== 'login-code') {
    console.log(`\nNOT CHANGED: ${appUrl} can't take login codes yet. Deploy the site first, then run:\n  npm run auth:setup -- --apply\n`);
    return;
  }

  // The brand's email template, generated fresh, then the tracked files put
  // back so this folder stays clean for updates.
  const build = spawnSync(`npx tsx scripts/brand-build.ts --brand ${brand.id}`, { shell: true, encoding: 'utf8' });
  if (build.status !== 0) die(`brand-build failed:\n${build.stderr}`);
  const template = readFileSync(join(process.cwd(), 'supabase', 'templates', 'magic_link_hosted.html'), 'utf8');
  spawnSync('git checkout -- supabase/templates', { shell: true });

  // Sign in with Microsoft: on, and locked to the supplier's directory, only
  // for a brand that switches it on; otherwise always off.
  const azure = azureSettings(brand, env);
  if (!azure.ok) die(azure.problem);

  const body = {
    site_url: appUrl,
    uri_allow_list: `${appUrl}/**`,
    disable_signup: true,
    smtp_host: 'smtp.resend.com',
    smtp_port: '465',
    smtp_user: 'resend',
    smtp_pass: env.RESEND_API_KEY,
    smtp_admin_email: from[2],
    smtp_sender_name: from[1],
    rate_limit_email_sent: 100,
    mailer_subjects_magic_link: `Your ${brand.name} login code`,
    mailer_otp_length: 6,
    mailer_otp_exp: 7200,
    mailer_templates_magic_link_content: template,
    ...azure.settings,
  };
  const res = await fetch(api, { method: 'PATCH', headers, body: JSON.stringify(body) });
  if (!res.ok) die(`Could not save the settings (${res.status}): ${hide(await res.text())}`);
  console.log(`Sign-in settings saved for ${brand.name} (${ref}).`);
  await show();
}

const { flags } = parseArgs(process.argv.slice(2));
(flags.has('apply') ? apply() : show()).catch((e) => die(hide(String(e))));

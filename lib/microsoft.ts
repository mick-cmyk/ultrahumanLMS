// Sign in with Microsoft, for a supplier's own staff. Per brand and off by
// default (brands/<id>.ts microsoftLogin). Locked to one Microsoft directory
// (the supplier's tenant), and invite-only: Supabase links a Microsoft sign-in
// to the existing login with the same email, and never creates an account
// because sign-ups stay off (scripts/auth-setup.ts sets disable_signup).

import type { BrandConfig } from '@/brands/types';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MICROSOFT_ENV = ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'MICROSOFT_TENANT_ID'] as const;

/**
 * The Supabase sign-in settings for Microsoft (the Management API's Azure
 * provider fields) for this brand and .env.local, or a plain-English problem.
 * A brand with Microsoft off always gets it switched off.
 */
export function azureSettings(
  brand: Pick<BrandConfig, 'microsoftLogin'>,
  env: Record<string, string | undefined>
): { ok: true; settings: Record<string, string | boolean> } | { ok: false; problem: string } {
  if (!brand.microsoftLogin?.enabled) return { ok: true, settings: { external_azure_enabled: false } };
  const missing = MICROSOFT_ENV.filter((k) => !env[k]?.trim());
  if (missing.length) return { ok: false, problem: `Microsoft sign-in is on for this brand. Add to .env.local: ${missing.join(', ')}.` };
  const tenant = env.MICROSOFT_TENANT_ID!.trim();
  // Only one company's directory: never "common" or "organizations", which
  // would let any Microsoft account through to the people check.
  if (!GUID.test(tenant)) return { ok: false, problem: 'MICROSOFT_TENANT_ID must be the directory (tenant) ID, a long code like 1a2b3c4d-....' };
  if (!GUID.test(env.MICROSOFT_CLIENT_ID!.trim())) return { ok: false, problem: 'MICROSOFT_CLIENT_ID must be the app (client) ID, a long code like 1a2b3c4d-....' };
  return {
    ok: true,
    settings: {
      external_azure_enabled: true,
      external_azure_client_id: env.MICROSOFT_CLIENT_ID!.trim(),
      external_azure_secret: env.MICROSOFT_CLIENT_SECRET!.trim(),
      external_azure_url: `https://login.microsoftonline.com/${tenant}`,
      // People are matched by email, so Microsoft must always send one.
      external_azure_email_optional: false,
    },
  };
}

/** The words on the button. */
export const microsoftLabel = (brand: Pick<BrandConfig, 'microsoftLogin'>) =>
  brand.microsoftLogin?.buttonLabel?.trim() || 'Sign in with Microsoft';

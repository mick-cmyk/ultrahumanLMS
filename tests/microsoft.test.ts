import { describe, expect, it } from 'vitest';
import { azureSettings, microsoftLabel } from '@/lib/microsoft';

const on = { microsoftLogin: { enabled: true } };
const ids = {
  MICROSOFT_CLIENT_ID: '11111111-2222-3333-4444-555555555555',
  MICROSOFT_CLIENT_SECRET: 'secret',
  MICROSOFT_TENANT_ID: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
};

describe('azureSettings', () => {
  it('switches Microsoft off for a brand without it', () => {
    expect(azureSettings({}, ids)).toEqual({ ok: true, settings: { external_azure_enabled: false } });
    expect(azureSettings({ microsoftLogin: { enabled: false } }, ids)).toEqual({ ok: true, settings: { external_azure_enabled: false } });
  });
  it("locks it to the supplier's own directory and needs an email", () => {
    const r = azureSettings(on, ids);
    expect(r.ok && r.settings).toMatchObject({
      external_azure_enabled: true,
      external_azure_url: 'https://login.microsoftonline.com/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      external_azure_email_optional: false,
    });
  });
  it('refuses "any Microsoft account" tenants and missing settings', () => {
    for (const t of ['common', 'organizations', 'consumers', '']) {
      expect(azureSettings(on, { ...ids, MICROSOFT_TENANT_ID: t }).ok).toBe(false);
    }
    expect(azureSettings(on, { ...ids, MICROSOFT_CLIENT_SECRET: undefined })).toMatchObject({ ok: false });
  });
  it('has a sensible button label', () => {
    expect(microsoftLabel(on)).toBe('Sign in with Microsoft');
    expect(microsoftLabel({ microsoftLogin: { enabled: true, buttonLabel: 'Electrolux staff' } })).toBe('Electrolux staff');
  });
});

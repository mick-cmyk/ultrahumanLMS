import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { IDLE_DAYS, idleState } from '@/lib/idle';

const now = Date.UTC(2026, 10, 30);
const ago = (days: number) => String(now - days * 86400_000);

describe('idleState', () => {
  it('starts the clock when there is no usable time', () => {
    for (const v of [undefined, '', 'abc', '-1', String(now + 86400_000)]) expect(idleState(v, now)).toBe('stamp');
  });
  it('keeps people in up to the limit, and signs out after it', () => {
    expect(idleState(ago(IDLE_DAYS - 0.01), now)).toBe('stamp');
    expect(idleState(ago(IDLE_DAYS + 0.01), now)).toBe('expired');
  });
  it('does not rewrite the cookie on every click', () => {
    expect(idleState(String(now - 60_000), now)).toBe('ok');
  });
});

describe('login email', () => {
  it.each(['magic_link.html', 'magic_link_hosted.html'])('%s has a code and nothing a scanner can use up', (f) => {
    const html = readFileSync(`supabase/templates/${f}`, 'utf8');
    expect(html).toContain('{{ .Token }}');
    expect(html).not.toMatch(/ConfirmationURL|TokenHash|token=/);
  });
});

import { describe, expect, it } from 'vitest';
import { pageOf } from '@/lib/track';

const ID = '6f1c2b3a-1111-4c4c-9d9d-123456789abc';

describe('pageOf', () => {
  it('keeps the kind of page and the id separately', () => {
    expect(pageOf(`/lessons/${ID}`)).toEqual({ page: '/lessons/[id]', ref: ID });
    expect(pageOf(`/build/${ID}/check`)).toEqual({ page: '/build/[id]/check', ref: ID });
    expect(pageOf('/')).toEqual({ page: '/', ref: null });
    expect(pageOf('/reports/skills')).toEqual({ page: '/reports/skills', ref: null });
  });
  it('never keeps tokens, emails, query strings or typed text', () => {
    expect(pageOf('/retest/abcDEF123456789xyz')).toEqual({ page: '/retest/[x]', ref: null });
    expect(pageOf('/register/someone@example.com')).toEqual({ page: '/register/[x]', ref: null });
    expect(pageOf('/people?search=jane smith#top')).toEqual({ page: '/people', ref: null });
  });
  it('always matches what the database accepts', () => {
    for (const p of [`/lessons/${ID}`, '/', '/retest/x_y', '/A/B C', '/a'.repeat(60)]) {
      expect(pageOf(p).page).toMatch(/^\/[a-z0-9/_[\]-]{0,80}$/);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Supabase's databases refuse DELETE and UPDATE without a WHERE clause (the
// safe-update guard). The local PGlite test database doesn't, so catch it here.
const dir = join(__dirname, '..', 'supabase', 'migrations');

describe('migrations', () => {
  it('never DELETE without a WHERE clause', () => {
    const bad: string[] = [];
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql'))) {
      const sql = readFileSync(join(dir, f), 'utf8').replace(/--.*$/gm, '');
      for (const m of sql.matchAll(/\bdelete\s+from\s+[\w."]+\s*;/gi)) bad.push(`${f}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });
});

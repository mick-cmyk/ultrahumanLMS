import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { LEVELS, levelOf, type Level } from '@/lib/mastery';

export const metadata = { title: 'Skills report' };

type Row = {
  user_id: string;
  full_name: string | null;
  email: string;
  unit_id: string | null;
  unit_name: string | null;
  ancestors: { id: string; name: string; kind: string; depth: number }[] | null;
  skill_id: string;
  skill_name: string;
  answers: number;
  pct: number | null;
  level: string;
  fading: boolean;
};

const ORDER: Level[] = ['learning', 'getting_there', 'confident', 'mastered'];

// Mastery for managers, viewers and admins: percentages for each person in
// their scope (the database decides the scope in skills_report). Staff only
// ever see levels.
export default async function SkillsReportPage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const profile = await requireRole(['admin', 'viewer', 'manager']);
  const { unit } = await searchParams;
  const supabase = await createClient();
  const [{ data, error }, { data: skillList }] = await Promise.all([
    supabase.rpc('skills_report'),
    supabase.from('skills').select('id, name').order('sort_order').order('name'),
  ]);
  if (error) throw new Error(`Failed to load the skills report: ${error.message}`);
  const all = (data ?? []) as Row[];

  // Group filter: any unit above the people in this report (retail brand,
  // region, store...), whatever the site calls those levels.
  const groups = new Map<string, string>();
  for (const r of all) for (const a of r.ancestors ?? []) if (a.depth > 0) groups.set(a.id, a.name);
  const rows = unit ? all.filter((r) => (r.ancestors ?? []).some((a) => a.id === unit)) : all;

  const skills = ((skillList ?? []) as { id: string; name: string }[]).filter((s) => rows.some((r) => r.skill_id === s.id));
  const people = [...new Map(rows.map((r) => [r.user_id, r])).values()].sort((a, b) =>
    (a.full_name ?? a.email).localeCompare(b.full_name ?? b.email)
  );
  const cell = new Map(rows.map((r) => [`${r.user_id}:${r.skill_id}`, r]));

  const summary = skills.map((s) => {
    const measured = rows.filter((r) => r.skill_id === s.id && levelOf(r.level) !== 'not_enough');
    const avg = measured.length ? Math.round(measured.reduce((t, r) => t + (r.pct ?? 0), 0) / measured.length) : null;
    const byLevel = Object.fromEntries(ORDER.map((l) => [l, measured.filter((r) => r.level === l).length])) as Record<Level, number>;
    return { ...s, measured: measured.length, avg, byLevel, fading: measured.filter((r) => r.fading).length };
  });

  return (
    <div className="space-y-6">
      <div>
        <Link href="/reports" className="text-sm text-gray-500 underline">
          &larr; Reporting
        </Link>
        <h1 className="mt-2 text-xl font-semibold">Skills report</h1>
        <p className="text-gray-600">
          How well {profile.role === 'admin' ? 'everyone' : 'the people you look after'} knows each skill, from every
          answer they&apos;ve given. Quick check answers count most, because they prove it was remembered days later.
          Staff see the level only; you also see the percentage.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {ORDER.map((l) => (
          <span key={l} className={`rounded-full px-2 py-0.5 font-semibold ${LEVELS[l].chip}`}>
            {LEVELS[l].label}
          </span>
        ))}
        <span className="text-gray-600">
          Under 50%, 50 to 79%, 80% or more, then 80% or more confirmed by a quick check. Needs 3 answers for a level.
        </span>
      </div>

      {groups.size > 1 && (
        <form className="flex flex-wrap items-center gap-2" action="/reports/skills">
          <label htmlFor="unit" className="text-sm font-medium">
            Show
          </label>
          <select id="unit" name="unit" defaultValue={unit ?? ''} className="rounded border border-gray-300 bg-surface px-3 py-2 text-sm">
            <option value="">Everyone</option>
            {[...groups.entries()]
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
          <button type="submit" className="min-h-11 rounded border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50">
            Show
          </button>
        </form>
      )}

      {skills.length === 0 ? (
        <p className="rounded-xl border border-gray-200 p-4 text-gray-600">
          No skill results yet. They appear once questions have skills and people have answered them.
          {profile.role === 'admin' && (
            <>
              {' '}
              Set up the{' '}
              <Link href="/skills" className="underline">
                Skill list
              </Link>
              .
            </>
          )}
        </p>
      ) : (
        <>
          <section className="space-y-3" aria-labelledby="by-skill">
            <h2 id="by-skill" className="font-semibold">
              By skill
            </h2>
            <ul className="grid gap-3 md:grid-cols-2">
              {summary.map((s) => (
                <li key={s.id} className="space-y-2 rounded-xl border border-gray-200 p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{s.name}</span>
                    <span className="text-2xl font-bold">{s.avg === null ? '–' : `${s.avg}%`}</span>
                  </div>
                  <div className="flex h-2 overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
                    {ORDER.map((l) =>
                      s.byLevel[l] ? (
                        <span key={l} className={LEVELS[l].bar} style={{ width: `${(s.byLevel[l] / Math.max(1, s.measured)) * 100}%` }} />
                      ) : null
                    )}
                  </div>
                  <p className="text-xs text-gray-600">
                    {s.measured} {s.measured === 1 ? 'person' : 'people'} with a level
                    {s.measured > 0 && ': ' + ORDER.filter((l) => s.byLevel[l]).map((l) => `${s.byLevel[l]} ${LEVELS[l].label.toLowerCase()}`).join(', ')}
                    {s.fading > 0 && `. ${s.fading} fading.`}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-3" aria-labelledby="by-person">
            <h2 id="by-person" className="font-semibold">
              By person
            </h2>
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 text-left">
                  <tr>
                    <th scope="col" className="p-3 font-medium">
                      Person
                    </th>
                    {skills.map((s) => (
                      <th key={s.id} scope="col" className="p-3 font-medium">
                        {s.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {people.map((p) => (
                    <tr key={p.user_id}>
                      <th scope="row" className="p-3 text-left font-normal">
                        <span className="block font-medium">{p.full_name ?? p.email}</span>
                        {p.unit_name && <span className="block text-xs text-gray-500">{p.unit_name}</span>}
                      </th>
                      {skills.map((s) => {
                        const c = cell.get(`${p.user_id}:${s.id}`);
                        const level = levelOf(c?.level);
                        return (
                          <td key={s.id} className="p-3">
                            {!c ? (
                              <span className="text-gray-500">
                                <span aria-hidden="true">–</span>
                                <span className="sr-only">No answers yet</span>
                              </span>
                            ) : level === 'not_enough' ? (
                              <span className="text-xs text-gray-500" title={`${c.answers} answer${c.answers === 1 ? '' : 's'} so far`}>
                                Not enough yet
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5">
                                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${LEVELS[level].chip}`}>{c.pct}%</span>
                                {c.fading && (
                                  <span className="text-xs text-amber-800" title="Fading: not answered lately, or recent answers were weak">
                                    fading
                                  </span>
                                )}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

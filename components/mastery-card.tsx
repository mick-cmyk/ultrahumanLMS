import Link from 'next/link';
import { LEVELS, LEVEL_HELP, levelOf, type Level } from '@/lib/mastery';

export type MyMastery = {
  overall: string;
  skills: { skill_id: string; name: string; level: string; fading: boolean }[];
  drills_today: number;
};

// Four short segments, one per level: staff see how far along a skill is
// without a percentage.
function LevelBar({ level }: { level: Level }) {
  const { step, bar } = LEVELS[level];
  return (
    <span className="flex gap-1" aria-hidden="true">
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? bar : 'bg-gray-200'}`} />
      ))}
    </span>
  );
}

// The overall level as a ring that fills a quarter per level.
function Ring({ level }: { level: Level }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const filled = (LEVELS[level].step / 4) * c;
  return (
    <svg width="68" height="68" viewBox="0 0 68 68" aria-hidden="true" className="shrink-0">
      <circle cx="34" cy="34" r={r} fill="none" strokeWidth="7" className="stroke-gray-200" />
      <circle
        cx="34"
        cy="34"
        r={r}
        fill="none"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${filled} ${c}`}
        transform="rotate(-90 34 34)"
        className="stroke-brand"
      />
    </svg>
  );
}

const PER_DAY = 3;

// Home page card for staff: overall level, each skill's level, what's fading,
// and the 60-second drill. Levels only; percentages are for managers.
export function MasteryCard({ data }: { data: MyMastery }) {
  const overall = levelOf(data.overall);
  const skills = data.skills.map((s) => ({ ...s, level: levelOf(s.level) }));
  const fading = skills.filter((s) => s.fading);
  const drillsLeft = Math.max(0, PER_DAY - data.drills_today);

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 p-5" aria-labelledby="mastery-heading">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-brand-ink">
        <span aria-hidden="true" className="h-px w-5 bg-current" />
        <span id="mastery-heading">My skills</span>
      </p>

      {skills.length === 0 ? (
        <p className="text-gray-600">
          Your skill levels show here once you&apos;ve answered a few questions. Every quiz and quick check
          counts.
        </p>
      ) : (
        <>
          <div className="flex items-center gap-4 rounded-lg border border-gray-200 p-3">
            <Ring level={overall} />
            <div>
              <p className="text-lg font-semibold">{LEVELS[overall].label}</p>
              <p className="text-sm text-gray-600">{LEVEL_HELP}</p>
            </div>
          </div>

          {fading.length > 0 && (
            <div className="space-y-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 p-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-900">
                <span aria-hidden="true">⚠ </span>Fading soon
              </p>
              <ul className="space-y-2">
                {fading.map((s) => (
                  <li key={s.skill_id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-medium text-amber-900">{s.name}</span>
                      <span className="text-xs text-amber-900">{LEVELS[s.level].label}</span>
                    </div>
                    <LevelBar level={s.level} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {skills
              .filter((s) => !s.fading)
              .map((s) => (
                <li key={s.skill_id} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">{s.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${LEVELS[s.level].chip}`}>
                      {LEVELS[s.level].label}
                    </span>
                  </div>
                  <LevelBar level={s.level} />
                </li>
              ))}
          </ul>
        </>
      )}

      {drillsLeft > 0 ? (
        <Link
          href="/drill"
          className="block rounded-xl bg-brand px-5 py-4 text-center text-brand-fg shadow-sm hover:opacity-90"
        >
          <span className="block text-xs font-semibold uppercase tracking-[0.14em] opacity-80">Ready now</span>
          <span className="block text-lg font-semibold">
            Start a 60-second drill <span aria-hidden="true">&rarr;</span>
          </span>
        </Link>
      ) : (
        <p className="rounded-lg bg-gray-50 p-3 text-center text-sm text-gray-600">
          That&apos;s your {PER_DAY} drills for today. Back tomorrow.
        </p>
      )}
    </section>
  );
}

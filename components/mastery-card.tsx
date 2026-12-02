import Link from 'next/link';
import { LEVEL_HELP, levelOf, type Level } from '@/lib/mastery';
import { SkillHud } from '@/components/skill-hud';

export type MyMastery = {
  overall: string;
  skills: { skill_id: string; name: string; level: string; fading: boolean }[];
  drills_today: number;
};

const PER_DAY = 3;

// Made-up levels for the admin preview, so a site can see the display before
// it has a skill list. Never shown to staff, and never stored.
const SAMPLE: MyMastery = {
  overall: 'confident',
  drills_today: 0,
  skills: [
    { skill_id: 's1', name: 'Asking questions first', level: 'mastered', fading: false },
    { skill_id: 's2', name: 'Product knowledge', level: 'confident', fading: false },
    { skill_id: 's3', name: 'Demonstrating', level: 'confident', fading: false },
    { skill_id: 's4', name: 'Handling objections', level: 'getting_there', fading: true },
    { skill_id: 's5', name: 'Closing the sale', level: 'getting_there', fading: false },
    { skill_id: 's6', name: 'Care and warranty', level: 'learning', fading: true },
  ],
};

// Home page card: overall level, each skill's level and what's fading, as a
// heads-up display, then the 60-second drill. Levels only; percentages are for
// managers. `preview` shows sample levels to an admin on a site with no skills.
export function MasteryCard({ data, preview = false }: { data?: MyMastery; preview?: boolean }) {
  const shown = preview ? SAMPLE : (data ?? SAMPLE);
  const skills = shown.skills.map((s) => ({ id: s.skill_id, name: s.name, level: levelOf(s.level) as Level, fading: s.fading }));
  const drillsLeft = Math.max(0, PER_DAY - shown.drills_today);

  return (
    <section className="space-y-3 rounded-xl border border-gray-200 p-4" aria-labelledby="mastery-heading">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-brand-ink">
        <span aria-hidden="true" className="h-px w-5 bg-current" />
        <span id="mastery-heading">My skills</span>
      </p>

      {preview && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Preview with sample skills.</strong> Only admins see this. Staff see their own levels here once you add
          skills on the{' '}
          <Link href="/skills" className="underline">
            Skill list
          </Link>{' '}
          and they have answered a few questions.
        </p>
      )}

      {skills.length === 0 ? (
        <p className="text-gray-600">
          Your skill levels show here once you&apos;ve answered a few questions. Every quiz and quick check counts.
        </p>
      ) : (
        <>
          <SkillHud overall={levelOf(shown.overall)} skills={skills} sample={preview} />
          <p className="text-xs text-gray-500">{LEVEL_HELP}</p>
        </>
      )}

      {preview ? null : drillsLeft > 0 ? (
        <Link href="/drill" className="flex items-center justify-between gap-3 rounded-lg bg-brand px-4 py-3 text-brand-fg shadow-sm hover:opacity-90">
          <span className="font-semibold">Start a 60-second drill</span>
          <span className="text-xs font-semibold uppercase tracking-[0.14em] opacity-80">
            Ready now <span aria-hidden="true">&rarr;</span>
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

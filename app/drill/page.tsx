import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { DrillPlayer, type DrillQuestion } from './drill-player';

export const metadata = { title: '60-second drill' };

const DRILLS_PER_DAY = 3;

// Three quick questions on the skill that most needs it, from lessons already
// done. Up to three a day.
export default async function DrillPage() {
  await requireRole(['learner', 'manager', 'admin']);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('build_my_drill', { p_per_day: DRILLS_PER_DAY });
  const built = (data ?? {}) as {
    valid?: boolean;
    reason?: string;
    drill_id?: string;
    skill_name?: string | null;
    questions?: DrillQuestion[];
    answered?: Record<string, { chosen: number; correct: boolean }>;
  };

  if (error || !built.valid) {
    const message =
      built.reason === 'daily_limit'
        ? `That's your ${DRILLS_PER_DAY} drills for today. Come back tomorrow: a little often is what makes it stick.`
        : built.reason === 'nothing_yet'
          ? 'Nothing to drill yet. Once you have done a few lessons, drills will ask you about them.'
          : 'A drill is not available right now.';
    return (
      <div className="mx-auto max-w-lg space-y-3 py-6">
        <h1 className="text-xl font-semibold">60-second drill</h1>
        <p className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-gray-700">{message}</p>
        <Link href="/" className="text-sm underline">
          Back home
        </Link>
      </div>
    );
  }

  return (
    <DrillPlayer
      drillId={built.drill_id!}
      skillName={built.skill_name ?? null}
      questions={built.questions ?? []}
      answered={built.answered ?? {}}
      perDay={DRILLS_PER_DAY}
    />
  );
}

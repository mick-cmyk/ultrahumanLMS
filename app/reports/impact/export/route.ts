import { requireRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { toCsv } from '@/lib/csv';
import { inGroup, loadImpact, pct, periodOf } from '@/lib/impact';

// One row per person for the period, scoped by impact_people.
export async function GET(request: Request) {
  await requireRole(['admin', 'viewer', 'manager']);
  const url = new URL(request.url);
  const period = periodOf(url.searchParams.get('period') ?? undefined);
  const group = url.searchParams.get('group') ?? undefined;
  const supabase = await createClient();
  const data = await loadImpact(supabase, period);
  const people = data.people.filter((p) => inGroup(p, group));

  const csv = toCsv(
    [
      'Name', 'Email', 'Unit', 'Path', 'First seen', 'Last seen', 'Days active', 'Pages opened', 'Pages on a phone',
      'Active minutes', 'Video minutes', 'Videos finished', 'Quizzes passed', 'Quiz answers', 'Quiz right first time',
      'Quiz first-time %', 'Drills', 'Drill answers', 'Drill right', 'Quick check answers', 'Quick check right',
      'Quick checks taken', 'Quick checks passed', 'Passed first time', 'Missed first time', 'Put right later',
    ],
    people.map((p) => [
      p.full_name ?? '',
      p.email,
      p.unit_name ?? '',
      (p.ancestors ?? []).filter((a) => a.depth >= 1).sort((a, b) => a.depth - b.depth).map((a) => a.name).join(' > '),
      p.first_seen ?? '',
      p.last_seen ?? '',
      p.active_days,
      p.page_views,
      p.mobile_views,
      Math.round(p.active_seconds / 60),
      Math.round(p.video_seconds / 60),
      p.lessons_watched,
      p.quizzes_passed,
      p.quiz_answers,
      p.quiz_correct,
      pct(p.quiz_correct, p.quiz_answers),
      p.drills,
      p.drill_answers,
      p.drill_correct,
      p.check_answers,
      p.check_correct,
      p.checks_taken,
      p.checks_passed,
      p.checks_passed_first,
      p.missed,
      p.recovered,
    ])
  );
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="impact-${data.from}-to-${data.to}.csv"`,
    },
  });
}

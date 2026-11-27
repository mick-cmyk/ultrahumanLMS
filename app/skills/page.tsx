import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { SkillList } from './skill-list';

export const metadata = { title: 'Skill list' };

// The site's one skill list for Mastery, how many questions test each skill,
// and which courses still have questions without a skill.
export default async function SkillsPage() {
  await requireRole(['admin']);
  const supabase = await createClient();

  const [{ data: skills }, { data: tags }, { data: quizzes }] = await Promise.all([
    supabase.from('skills').select('id, name, description').order('sort_order').order('name'),
    supabase.from('question_skills').select('lesson_id, question_id, skill_id'),
    supabase.from('quizzes').select('lesson_id, questions, lessons(modules(courses(id, title)))'),
  ]);

  const counts = new Map<string, number>();
  const tagged = new Set<string>();
  for (const t of tags ?? []) {
    counts.set(t.skill_id, (counts.get(t.skill_id) ?? 0) + 1);
    tagged.add(`${t.lesson_id}:${t.question_id}`);
  }

  // Questions with no skill yet, by course.
  type Q = { lesson_id: string; questions: { id: string }[]; lessons: unknown };
  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const untagged = new Map<string, { title: string; n: number; total: number }>();
  for (const q of (quizzes ?? []) as Q[]) {
    const course = one(one(one(q.lessons as { modules: unknown })?.modules as { courses: unknown })?.courses as {
      id: string;
      title: string;
    } | null);
    if (!course) continue;
    const row = untagged.get(course.id) ?? { title: course.title, n: 0, total: 0 };
    for (const question of q.questions ?? []) {
      row.total += 1;
      if (!tagged.has(`${q.lesson_id}:${question.id}`)) row.n += 1;
    }
    untagged.set(course.id, row);
  }
  const gaps = [...untagged.entries()].filter(([, r]) => r.n > 0).sort((a, b) => a[1].title.localeCompare(b[1].title));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Skill list</h1>
        <p className="text-gray-600">
          The skills staff build up across all your training. Each question tests one skill, and every answer counts
          towards that skill: staff see a level, managers see a percentage on the{' '}
          <Link href="/reports/skills" className="underline">
            Skills report
          </Link>
          .
        </p>
      </div>

      <SkillList
        skills={(skills ?? []).map((s) => ({ ...s, questions: counts.get(s.id) ?? 0 }))}
      />

      <section className="space-y-2 rounded-xl border border-gray-200 p-4">
        <h2 className="font-semibold">Questions without a skill</h2>
        {gaps.length === 0 ? (
          <p className="text-sm text-gray-600">Every question has a skill.</p>
        ) : (
          <>
            <p className="text-sm text-gray-600">
              These questions don&apos;t count towards any skill yet. Open the course and pick a skill under each
              question, or import the lesson file again from the question maker with skills filled in.
            </p>
            <ul className="divide-y divide-gray-100 rounded border border-gray-200">
              {gaps.map(([id, r]) => (
                <li key={id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <Link href={`/build/${id}`} className="font-medium underline">
                    {r.title}
                  </Link>
                  <span className="text-gray-600">
                    {r.n} of {r.total} questions
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

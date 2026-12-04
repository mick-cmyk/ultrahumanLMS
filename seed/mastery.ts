// Demo only: a skill list for the Octolab demo, skills on the demo courses'
// questions, and a believable history of answers for demo staff who have done
// those lessons, so the mastery card, drills and Skills report have something
// to show.
//
//   npm run seed:mastery
//
// Refuses unless the database is in demo mode. Safe to run again: skills and
// tags are matched by name; answer history is only added for people who have
// none yet, and quick check history only for rounds already finished (never
// the open one, where it would stand in for the person's own first answers). The answers belong to demo users, so `npm run seed:purge` removes
// them with the users.

import { adminClient, die, getEnvironment, must } from '../scripts/db';

const SKILL_FOR_COURSE: Record<string, string> = {
  'Manual handling refresher': 'Safe lifting',
  'Fatigue management for drivers': 'Driving safely',
  'Forklift and pedestrian safety': 'Site safety',
  'Ethical Upselling': 'Upselling the right way',
};

// Each demo person gets a steady "how sharp they are" from their email, so the
// report shows a spread of levels that stays the same every run.
function sharpness(email: string): number {
  let h = 0;
  for (const ch of email) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 0.45 + (h % 50) / 100; // 0.45 to 0.94
}
function chance(seed: string): number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (h % 1000) / 1000;
}

async function main() {
  const db = adminClient();
  if ((await getEnvironment(db)) !== 'demo') die('This only runs on a demo database.');

  // Skills.
  const names = [...new Set(Object.values(SKILL_FOR_COURSE))];
  const existing = (await must(db.from('skills').select('id, name'), 'Reading skills')) as { id: string; name: string }[];
  const byName = new Map(existing.map((s) => [s.name.toLowerCase(), s.id]));
  for (const [i, name] of names.entries()) {
    if (byName.has(name.toLowerCase())) continue;
    const row = (await must(db.from('skills').insert({ name, sort_order: i + 1 }).select('id').single(), 'Adding a skill')) as { id: string };
    byName.set(name.toLowerCase(), row.id);
  }

  // Tags on the demo courses' questions.
  type QuizRow = { lesson_id: string; questions: { id: string; correct_index: number; options: string[] }[]; lessons: unknown };
  const quizzes = (await must(
    db.from('quizzes').select('lesson_id, questions, lessons(module_id, modules(id, course_id, courses(title)))'),
    'Reading quizzes'
  )) as QuizRow[];
  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const tags: { lesson_id: string; question_id: string; skill_id: string }[] = [];
  const questionsByLesson = new Map<string, QuizRow['questions']>();
  const moduleOfLesson = new Map<string, string>();
  for (const q of quizzes) {
    const lesson = one(q.lessons as { module_id: string; modules: unknown });
    const course = one(one(lesson?.modules as { courses: unknown })?.courses as { title: string } | null);
    const skill = course ? SKILL_FOR_COURSE[course.title] : undefined;
    if (!skill || !lesson) continue;
    questionsByLesson.set(q.lesson_id, q.questions);
    moduleOfLesson.set(q.lesson_id, lesson.module_id);
    for (const question of q.questions) tags.push({ lesson_id: q.lesson_id, question_id: question.id, skill_id: byName.get(skill.toLowerCase())! });
  }
  if (tags.length) await must(db.from('question_skills').upsert(tags, { onConflict: 'lesson_id,question_id' }), 'Tagging questions');

  // Answer history for demo staff who have done those lessons and have none yet.
  const progress = (await must(
    db
      .from('lesson_progress')
      .select('user_id, lesson_id, watched_at, quiz_passed_at, users!inner(email, demo_tag)')
      .not('users.demo_tag', 'is', null)
      .in('lesson_id', [...questionsByLesson.keys()]),
    'Reading progress'
  )) as { user_id: string; lesson_id: string; watched_at: string | null; quiz_passed_at: string | null; users: unknown }[];
  const already = new Set(
    ((await must(db.from('quiz_answers').select('user_id').range(0, 49999), 'Reading answers')) as { user_id: string }[]).map((r) => r.user_id)
  );

  const quizRows: Record<string, unknown>[] = [];
  const retestRows: { user_id: string; module_id: string; when: string; answers: { lesson_id: string; question_id: string; chosen: number; correct: boolean }[] }[] = [];
  const now = Date.now();
  for (const p of progress) {
    if (already.has(p.user_id) || !(p.watched_at || p.quiz_passed_at)) continue;
    const email = (one(p.users as { email: string }) ?? { email: '' }).email;
    const sharp = sharpness(email);
    const when = new Date(p.quiz_passed_at ?? p.watched_at!).getTime();
    for (const q of questionsByLesson.get(p.lesson_id) ?? []) {
      const correct = chance(`${email}:${q.id}:quiz`) < sharp + 0.1;
      quizRows.push({
        user_id: p.user_id,
        lesson_id: p.lesson_id,
        attempt: 0,
        question_id: q.id,
        chosen: correct ? q.correct_index : (q.correct_index + 1) % q.options.length,
        correct,
        answered_at: new Date(when).toISOString(),
      });
    }
    // Some people also had a quick check a few days later.
    if (chance(`${email}:${p.lesson_id}:check`) < 0.6) {
      const moduleId = moduleOfLesson.get(p.lesson_id)!;
      const at = Math.min(now - 3600_000, when + 5 * 86400_000);
      retestRows.push({
        user_id: p.user_id,
        module_id: moduleId,
        when: new Date(at).toISOString(),
        answers: (questionsByLesson.get(p.lesson_id) ?? []).map((q) => {
          const correct = chance(`${email}:${q.id}:check`) < sharp;
          return { lesson_id: p.lesson_id, question_id: q.id, chosen: correct ? q.correct_index : (q.correct_index + 1) % q.options.length, correct };
        }),
      });
    }
  }
  for (let i = 0; i < quizRows.length; i += 500) {
    await must(db.from('quiz_answers').upsert(quizRows.slice(i, i + 500), { onConflict: 'user_id,lesson_id,attempt,question_id', ignoreDuplicates: true }), 'Adding quiz answers');
  }

  // Quick check answers hang off the person's retest for that module.
  let checks = 0;
  for (const r of retestRows) {
    const retest = (await must(
      db.from('retests').select('id, attempts').eq('user_id', r.user_id).eq('module_id', r.module_id).maybeSingle(),
      'Reading a quick check'
    )) as { id: string; attempts: number } | null;
    // Only rounds that have already finished. Answers stored against the round
    // that is still open would count as that person's first answers when they
    // take it (the first answer stands), so never touch it.
    if (!retest || retest.attempts === 0) continue;
    await must(
      db.from('retest_answers').upsert(
        r.answers.map((a) => ({ retest_id: retest.id, attempt: retest.attempts - 1, ...a, answered_at: r.when })),
        { onConflict: 'retest_id,attempt,question_id', ignoreDuplicates: true }
      ),
      'Adding quick check answers'
    );
    checks += 1;
  }

  console.log(
    `Skills: ${names.join(', ')}.\nTagged ${tags.length} questions. Added ${quizRows.length} quiz answers and ${checks} quick checks of history.`
  );
}

main().catch((e) => die(String(e)));

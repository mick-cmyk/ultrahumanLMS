import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata = { title: 'Questions report' };

type Row = {
  course_id: string;
  course_title: string;
  course_published: boolean;
  module_title: string;
  lesson_id: string;
  lesson_title: string;
  question_id: string;
  question_text: string;
  question_no: number;
  has_explanation: boolean;
  has_hint: boolean;
  first_answers: number;
  first_correct: number;
  top_wrong_text: string | null;
  top_wrong_count: number | null;
  check_answers: number;
  check_correct: number;
};

// Flags only once there are enough first answers to mean something.
const MIN_FOR_FLAG = 10;
const MIN_FOR_EASY = 20;

const pct = (ok: number, n: number) => (n ? Math.round((ok / n) * 100) : null);
const short = (t: string, n = 110) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

function flagFor(r: Row): { label: string; cls: string } | null {
  const p = pct(r.first_correct, r.first_answers);
  if (p === null || r.first_answers < MIN_FOR_FLAG) return null;
  if (p < 70) return { label: 'Check this question', cls: 'bg-red-50 text-red-800' };
  if (p > 95 && r.first_answers >= MIN_FOR_EASY) return { label: 'Very easy', cls: 'bg-amber-50 text-amber-900' };
  return null;
}

// How each question does on the first try, across everyone (admins only).
// First answers only: a second go after seeing the answer says nothing about
// the question. Low scores usually mean a confusing question, or something the
// video doesn't cover. The database works it out (question_first_try_report).
export default async function QuestionsReportPage({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  await requireRole(['admin']);
  const { course } = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('question_first_try_report');
  if (error) throw new Error(`Failed to load the questions report: ${error.message}`);
  const all = (data ?? []) as Row[];

  const courses = [...new Map(all.map((r) => [r.course_id, r.course_title])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const rows = (course ? all.filter((r) => r.course_id === course) : all).slice().sort((a, b) => {
    const pa = pct(a.first_correct, a.first_answers);
    const pb = pct(b.first_correct, b.first_answers);
    if (pa === null || pb === null) return pa === null ? (pb === null ? 0 : 1) : -1;
    return pa - pb || b.first_answers - a.first_answers;
  });
  const unexplained = all.filter((r) => r.course_published && !r.has_explanation);
  const flagged = rows.filter((r) => flagFor(r)?.label === 'Check this question').length;
  const href = (r: Row) => `/build/${r.course_id}/check#lesson-${r.lesson_id}`;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/reports" className="text-sm text-gray-500 underline">
          &larr; Reporting
        </Link>
        <h1 className="mt-2 text-xl font-semibold">Questions report</h1>
        <p className="text-gray-600">
          How many people get each question right first time, lowest first. A question under 70% is worth a look: it may
          be confusing, or the video may not cover it. Flags show once a question has {MIN_FOR_FLAG} or more answers.
        </p>
      </div>

      {unexplained.length > 0 && (
        <details className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <summary className="cursor-pointer font-semibold">
            {unexplained.length} live question{unexplained.length === 1 ? ' has' : 's have'} no explanation
          </summary>
          <p className="mt-2">
            Staff see the explanation after they answer, right or wrong. It&apos;s the part that makes the answer stick.
            New questions can&apos;t go live without one.
          </p>
          <ul className="mt-2 list-inside list-disc space-y-1">
            {unexplained.map((r) => (
              <li key={`${r.lesson_id}:${r.question_id}`}>
                <Link href={href(r)} className="underline">
                  {r.course_title}: {r.lesson_title}, question {r.question_no}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}

      <form className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Course</span>
          <select name="course" defaultValue={course ?? ''} className="min-h-11 rounded border border-gray-300 bg-surface px-3 py-2">
            <option value="">All courses</option>
            {courses.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="min-h-11 rounded border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50">
          Show
        </button>
        <p className="text-sm text-gray-600" role="status">
          {rows.length} question{rows.length === 1 ? '' : 's'}
          {flagged > 0 && `, ${flagged} to check`}
        </p>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-gray-200 p-4 text-gray-600">No questions yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
              <tr>
                <th scope="col" className="p-3">Question</th>
                <th scope="col" className="p-3 text-right">First try</th>
                <th scope="col" className="p-3 text-right">Answers</th>
                <th scope="col" className="p-3">Most-picked wrong answer</th>
                <th scope="col" className="p-3 text-right">Quick check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => {
                const p = pct(r.first_correct, r.first_answers);
                const cp = pct(r.check_correct, r.check_answers);
                const flag = flagFor(r);
                return (
                  <tr key={`${r.lesson_id}:${r.question_id}`} className="align-top">
                    <td className="p-3">
                      <p className="text-xs text-gray-500">
                        {r.course_title} · {r.lesson_title} · Q{r.question_no}
                        {!r.course_published && ' · not live'}
                      </p>
                      <Link href={href(r)} className="font-medium underline-offset-2 hover:underline">
                        {short(r.question_text)}
                      </Link>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {flag && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${flag.cls}`}>{flag.label}</span>}
                        {!r.has_explanation && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">No explanation</span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-right font-semibold tabular-nums">
                      {p === null ? <Dash /> : `${p}%`}
                    </td>
                    <td className="p-3 text-right tabular-nums">{r.first_answers}</td>
                    <td className="p-3">
                      {r.top_wrong_text ? (
                        <>
                          {short(r.top_wrong_text, 70)}
                          <span className="text-gray-500"> ({r.top_wrong_count})</span>
                        </>
                      ) : (
                        <Dash />
                      )}
                    </td>
                    <td className="p-3 text-right tabular-nums">
                      {cp === null ? (
                        <Dash />
                      ) : (
                        <>
                          {cp}%<span className="block text-xs text-gray-500">of {r.check_answers}</span>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Dash() {
  return (
    <>
      <span aria-hidden="true" className="text-gray-400">
        –
      </span>
      <span className="sr-only">No answers yet</span>
    </>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { QuestionStep, stepButton, type StepMark, type StepRetry } from '@/components/question-step';
import { LEVELS, levelOf } from '@/lib/mastery';

export type DrillQuestion = { id: string; text: string; options: string[]; lesson_id: string };
type Finished = { correct_count: number; total: number; skill_name: string | null; level: string };

// The 60-second drill: the same one-question-at-a-time card as the quiz,
// with the same one hint and one retry after a wrong first answer. Questions
// missed recently come first (the database orders them).
// Picking it up again after a reload starts at the first unanswered question.
export function DrillPlayer({
  drillId,
  skillName,
  questions,
  answered,
  perDay,
}: {
  drillId: string;
  skillName: string | null;
  questions: DrillQuestion[];
  answered: Record<string, { chosen: number; correct: boolean }>;
  perDay: number;
}) {
  const firstOpen = questions.findIndex((q) => !answered[q.id]);
  const [step, setStep] = useState(firstOpen === -1 ? Math.max(0, questions.length - 1) : firstOpen);
  const [marked, setMarked] = useState<Record<string, StepMark>>({});
  const [retries, setRetries] = useState<Record<string, StepRetry>>({});
  const [checking, setChecking] = useState<number | null>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (finished) resultRef.current?.focus();
  }, [finished]);

  const current = questions[step];
  const mark = current ? marked[current.id] : undefined;
  const last = step === questions.length - 1;

  async function call(body: object) {
    const res = await fetch('/api/drill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drill_id: drillId, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? 'Something went wrong.');
    return data;
  }

  async function choose(oi: number) {
    if (!current || mark || checking !== null) return;
    setChecking(oi);
    setError('');
    try {
      const m = (await call({ action: 'check', question_id: current.id, chosen: oi, hints: true })) as
        | (StepMark & { stage?: 'reveal' })
        | (StepRetry & { stage: 'retry' });
      if (m.stage === 'retry') setRetries((all) => ({ ...all, [current.id]: m }));
      else setMarked((all) => ({ ...all, [current.id]: m as StepMark }));
    } catch {
      setError('Could not check that answer. Try again.');
    } finally {
      setChecking(null);
    }
  }

  async function finish() {
    setBusy(true);
    setError('');
    try {
      setFinished((await call({ action: 'finish' })) as Finished);
    } catch {
      setError('Could not save the drill. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (finished) {
    const level = LEVELS[levelOf(finished.level)];
    return (
      <div ref={resultRef} tabIndex={-1} aria-live="polite" className="mx-auto max-w-lg space-y-4 py-6 outline-none">
        <h1 className="text-xl font-semibold">Drill done</h1>
        <div className="space-y-2 rounded-lg border border-gray-200 p-4">
          <p className="text-lg font-semibold">
            {finished.correct_count} of {finished.total} right.
          </p>
          {finished.skill_name && (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span>{finished.skill_name}:</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${level.chip}`}>{level.label}</span>
            </p>
          )}
          <p className="text-sm text-gray-600">
            A minute here and there keeps it fresh. You can do up to {perDay} drills a day.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/drill" className={stepButton}>
            Another drill
          </Link>
          <Link href="/" className="inline-flex min-h-12 items-center rounded-lg border border-gray-300 px-5 text-sm hover:bg-gray-50">
            Back home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-5 py-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-brand-ink">60-second drill</p>
        <h1 className="text-xl font-semibold">{skillName ?? 'Quick practice'}</h1>
        <p className="mt-1 text-gray-600">Three quick questions from lessons you&apos;ve done. Your first answer counts.</p>
      </div>
      {current && (
        <QuestionStep
          step={step}
          progress={questions.map((q) =>
            marked[q.id] ? marked[q.id].correct : answered[q.id] ? answered[q.id].correct : null
          )}
          text={current.text}
          options={current.options}
          mark={mark}
          retry={current ? retries[current.id] : undefined}
          checking={checking}
          onChoose={choose}
          error={error}
          nextLabel={last ? (busy ? 'Saving…' : 'See how I went') : 'Next question'}
          onNext={last ? finish : () => setStep((s) => s + 1)}
          busy={busy}
        />
      )}
    </div>
  );
}

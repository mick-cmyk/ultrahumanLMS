'use client';

import { useEffect, useRef, useState } from 'react';
import { QuestionStep, type StepMark, type StepRetry } from '@/components/question-step';

export type VideoQuestion = { id: string; text: string; options: string[]; pop_at: number };

/** Sent when a question is answered during the video, so the quiz below can skip it. */
export const VIDEO_ANSWERED_EVENT = 'lms:video-answered';

type Checked = (StepMark & { id: string; stage?: 'reveal' }) | (StepRetry & { id: string; stage: 'retry' });

// A question that slides up from the bottom of the screen while the video is
// paused. Same as the quiz: marked straight away, one hint and one retry after
// a wrong first answer, then the explanation. The first answer is stored as
// the quiz answer (check_quiz_answer), so the quiz at the end skips it.
export function VideoQuestionSheet({
  lessonId,
  question,
  number,
  total,
  onDone,
}: {
  lessonId: string;
  question: VideoQuestion;
  /** 0-based, among this lesson's pop-up questions. */
  number: number;
  total: number;
  onDone: () => void;
}) {
  const [mark, setMark] = useState<StepMark | undefined>();
  const [retry, setRetry] = useState<StepRetry | undefined>();
  const [checking, setChecking] = useState<number | null>(null);
  const [error, setError] = useState('');
  const headingRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [question.id]);

  async function choose(oi: number) {
    if (mark || checking !== null) return;
    setChecking(oi);
    setError('');
    try {
      const res = await fetch('/api/quiz/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lesson_id: lessonId, question_id: question.id, chosen: oi, hints: true }),
      });
      const body: Checked & { error?: string } = await res.json();
      if (!res.ok) {
        setError(body.error ?? 'Could not check that answer. Try again.');
        return;
      }
      if (body.stage === 'retry') {
        setRetry(body);
      } else {
        setMark(body as StepMark);
        window.dispatchEvent(new CustomEvent(VIDEO_ANSWERED_EVENT, { detail: question.id }));
      }
    } catch {
      setError('Could not check that answer. Check your connection and try again.');
    } finally {
      setChecking(null);
    }
  }

  const progress = Array.from({ length: total }, (_, i) => (i < number ? true : i === number && mark ? mark.correct : null));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={`vq-${question.id}`}
      className="vq-sheet fixed inset-x-0 bottom-0 z-50 max-h-[75svh] overflow-y-auto rounded-t-2xl border-t-4 border-brand bg-surface p-4 shadow-2xl sm:mx-auto sm:max-w-2xl sm:p-5"
    >
      <p
        id={`vq-${question.id}`}
        ref={headingRef}
        tabIndex={-1}
        className="mb-2 text-sm font-semibold text-brand-ink"
        style={{ outline: "none" }}
      >
        Quick question {total > 1 ? `${number + 1} of ${total}` : ''}
        <span className="block text-xs font-normal text-gray-600">The video is paused. Your answer counts towards the quiz.</span>
      </p>
      <QuestionStep
        step={0}
        progress={total > 1 ? progress : [mark ? mark.correct : null]}
        text={question.text}
        options={question.options}
        mark={mark}
        retry={retry}
        checking={checking}
        onChoose={choose}
        error={error}
        nextLabel="Back to the video"
        onNext={onDone}
      />
    </div>
  );
}

'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { NextButton, type NextStep } from './next-button';
import { QuestionStep, stepButton as primary, type StepMark, type StepRetry } from '@/components/question-step';
import { VIDEO_ANSWERED_EVENT } from './video-question';

type Question = { id: string; text: string; options: string[]; during_video?: boolean };
type Quiz = { pass_mark: number; questions: Question[] };
type Marked = StepMark & { id: string };
type Checked = (Marked & { stage?: 'reveal' }) | (StepRetry & { id: string; stage: 'retry' });
// The practice round on missed questions: answer order shuffled (perm maps
// what's on screen to the real answer), marked here because the answer has
// already been shown. Nothing is sent or stored.
type Practice = { q: Question; perm: number[]; tries: number };
type AttemptResult = {
  score: number;
  correct_count: number;
  total: number;
  pass_mark: number;
  passed: boolean;
};

// Retrieval practice, one question at a time. The quiz unlocks once the video
// is watched. Pick an answer and it's marked straight away, with the question
// maker's explanation whether right or wrong (the error moment is the learning
// moment), then on to the next. A wrong first answer gets one hint and one
// more try before the answer is shown. The first answer to each question is
// the one that counts. At the end the attempt is scored and saved, then the
// missed questions come back once more as practice (no effect on the score),
// then the result. Fail and you can go again with the questions reshuffled.
export function Quiz({
  lessonId,
  unlocked,
  alreadyPassed,
  next,
}: {
  lessonId: string;
  unlocked: boolean;
  alreadyPassed: boolean;
  /** Where to go once passed: the next lesson, or back to the course. */
  next?: NextStep;
}) {
  const router = useRouter();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [order, setOrder] = useState<Question[]>([]);
  const [step, setStep] = useState(0);
  const [marked, setMarked] = useState<Record<string, Marked>>({});
  const [retries, setRetries] = useState<Record<string, StepRetry>>({});
  const [practice, setPractice] = useState<Practice[] | null>(null);
  const [pStep, setPStep] = useState(0);
  const [pMark, setPMark] = useState<StepMark | undefined>(undefined);
  const [pResults, setPResults] = useState<(boolean | null)[]>([]);
  const [checking, setChecking] = useState<number | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [passed, setPassed] = useState(alreadyPassed);
  // Someone who has already passed sees that first, with the option to go again.
  const [taking, setTaking] = useState(!alreadyPassed);
  const [loading, setLoading] = useState(unlocked);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState('');
  // Answered during the video this time round: already counted, not asked again.
  const [fromVideo, setFromVideo] = useState<string[]>([]);

  // The result is focused when it appears, so it's announced.
  const resultRef = useRef<HTMLDivElement>(null);
  const current = order[step];
  const mark = current ? marked[current.id] : undefined;
  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  const shuffle = useCallback((qs: Question[]) => {
    const a = [...qs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/quiz?lesson_id=${lessonId}`);
        const body = await res.json();
        if (cancelled) return;
        if (body.quiz) {
          const qs = body.quiz.questions as Question[];
          setQuiz(body.quiz);
          setFromVideo(qs.filter((q) => q.during_video).map((q) => q.id));
          setOrder(shuffle(qs.filter((q) => !q.during_video)));
        }
      } catch {
        if (!cancelled) setError('Could not load the quiz. Refresh to try again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [unlocked, lessonId, shuffle]);

  // A question answered in the video after the quiz had loaded: drop it if
  // it hasn't come up yet.
  useEffect(() => {
    const onAnswered = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      setFromVideo((f) => (f.includes(id) ? f : [...f, id]));
      setOrder((o) => {
        const at = o.findIndex((q) => q.id === id);
        return at > step ? o.filter((q) => q.id !== id) : o;
      });
    };
    window.addEventListener(VIDEO_ANSWERED_EVENT, onAnswered);
    return () => window.removeEventListener(VIDEO_ANSWERED_EVENT, onAnswered);
  }, [step]);

  async function choose(oi: number) {
    if (!current || mark || checking !== null) return;
    setChecking(oi);
    setError('');
    try {
      const res = await fetch('/api/quiz/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lesson_id: lessonId, question_id: current.id, chosen: oi, hints: true }),
      });
      const body: Checked & { error?: string } = await res.json();
      if (!res.ok) {
        setError(body.error ?? 'Could not check that answer. Try again.');
        return;
      }
      if (body.stage === 'retry') {
        setRetries((r) => ({ ...r, [current.id]: body }));
      } else {
        setMarked((m) => ({ ...m, [current.id]: body as Marked }));
      }
    } catch {
      setError('Could not check that answer. Check your connection and try again.');
    } finally {
      setChecking(null);
    }
  }

  async function finish() {
    setFinishing(true);
    setError('');
    const answers = Object.fromEntries(Object.values(marked).map((m) => [m.id, m.chosen]));
    try {
      const res = await fetch('/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lesson_id: lessonId, answers }),
      });
      const body: AttemptResult & { error?: string } = await res.json();
      if (!res.ok) {
        setError(body.error ?? 'Something went wrong saving your answers.');
        return;
      }
      const missed = order.filter((q) => marked[q.id] && !marked[q.id].correct);
      if (missed.length) {
        setPractice(shuffle(missed).map((q) => ({ q, perm: shuffledPerm(q.options.length), tries: 1 })));
        setPStep(0);
        setPMark(undefined);
        setPResults([]);
      }
      setResult(body);
      if (body.passed) {
        setPassed(true);
        // Refresh so the course and lesson watched and passed states update.
        router.refresh();
      }
    } catch {
      setError('Something went wrong saving your answers. Try again.');
    } finally {
      setFinishing(false);
    }
  }

  function goNext() {
    setStep((s) => s + 1);
  }

  // Practice round: mark on the spot against the answer already revealed.
  function practiceChoose(oi: number) {
    const item = practice?.[pStep];
    if (!item || pMark) return;
    const real = marked[item.q.id];
    const right = item.perm[oi] === real.correct_index;
    setPMark({ chosen: oi, correct: right, correct_index: item.perm.indexOf(real.correct_index), explanation: real.explanation });
    setPResults((r) => {
      const next = [...r];
      next[pStep] = right;
      return next;
    });
    // Wrong again: it comes back at the end, at most twice more in all.
    if (!right && item.tries < 2) {
      setPractice((p) => p && [...p, { q: item.q, perm: shuffledPerm(item.q.options.length), tries: item.tries + 1 }]);
    }
  }

  function practiceNext() {
    setPMark(undefined);
    if (practice && pStep + 1 < practice.length) setPStep((s) => s + 1);
    else setPractice(null);
  }

  function startAgain() {
    setResult(null);
    setPractice(null);
    setRetries({});
    setMarked({});
    setStep(0);
    setTaking(true);
    setFromVideo([]);
    if (quiz) setOrder(shuffle(quiz.questions));
  }

  if (!unlocked && !passed) {
    return (
      <section className="rounded border border-gray-200 p-4 text-gray-600">
        <h2 className="font-medium text-gray-900">Quiz</h2>
        <p className="mt-1 text-sm">Watch the video to unlock the quiz.</p>
      </section>
    );
  }

  if (loading) {
    return <section className="rounded border border-gray-200 p-4 text-gray-600">Loading quiz…</section>;
  }

  // Unlocked but no quiz payload: a watch-only lesson. Once it's watched,
  // the way on is all that's needed.
  if (!quiz && !passed) {
    if (error) {
      return (
        <section role="alert" className="rounded border border-gray-200 p-4 text-sm text-red-700">
          {error}
        </section>
      );
    }
    return next ? (
      <section className="rounded border border-gray-200 p-4">
        <p className="text-sm text-gray-600">No quiz for this one.</p>
        <NextButton next={next} />
      </section>
    ) : null;
  }

  const total = order.length;
  const last = step === total - 1;

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 p-4 sm:p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">Quiz</h2>
        {passed && (
          <span className="text-sm font-medium text-green-700">
            <span aria-hidden="true">✓ </span>Passed
          </span>
        )}
      </div>

      {/* Missed questions once more, before the result. Practice only. */}
      {result && practice && practice[pStep] && (
        <div className="space-y-3">
          <div className="rounded-lg bg-brand-soft p-3 text-sm text-brand-ink">
            <p className="font-semibold">Let&apos;s try the ones you missed again.</p>
            <p>Just practice: these don&apos;t change your score.</p>
          </div>
          <QuestionStep
            step={pStep}
            progress={practice.map((_, i) => pResults[i] ?? null)}
            text={practice[pStep].q.text}
            options={practice[pStep].perm.map((i) => practice[pStep].q.options[i])}
            mark={pMark}
            checking={null}
            onChoose={practiceChoose}
            error=""
            nextLabel={pStep + 1 < practice.length ? 'Next question' : 'See my result'}
            onNext={practiceNext}
          />
          <button type="button" onClick={() => setPractice(null)} className="text-sm underline">
            Skip to my result
          </button>
        </div>
      )}

      {/* The result, once the last question is done. */}
      {result && !practice && (
        <div ref={resultRef} tabIndex={-1} aria-live="polite" className="space-y-3 outline-none">
          <div className={`rounded-lg p-4 ${result.passed ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-900'}`}>
            <p className="text-lg font-semibold">
              You got {result.correct_count} of {result.total} right.
            </p>
            <p className="text-sm">
              {result.passed
                ? 'Nice work. That counts as passed.'
                : passed
                  ? `You need ${Math.round(result.pass_mark * 100)}% to pass this time. Your earlier pass still counts.`
                  : `You need ${Math.round(result.pass_mark * 100)}% to pass. Have another go: the questions come in a new order.`}
            </p>
            {result.passed && next && <NextButton next={next} />}
          </div>
          {!result.passed && (
            <button type="button" onClick={startAgain} className={primary}>
              Try again
            </button>
          )}
        </div>
      )}

      {/* Already passed, before going again. */}
      {!result && !taking && passed && (
        <div className="space-y-3">
          <div className="rounded-lg bg-green-50 p-4 text-sm text-green-900">
            You&apos;ve passed this one.
            {next && <NextButton next={next} />}
          </div>
          {quiz && (
            <button
              type="button"
              onClick={startAgain}
              className="min-h-11 rounded border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
            >
              Do the quiz again
            </button>
          )}
        </div>
      )}

      {!result && taking && fromVideo.length > 0 && (
        <p className="rounded-lg bg-brand-soft p-3 text-sm text-brand-ink">
          You answered {fromVideo.length} {fromVideo.length === 1 ? 'question' : 'questions'} during the video. Your
          answers there count here.
          {order.length > 0 && ` ${order.length} more to go.`}
        </p>
      )}

      {/* Everything was asked during the video: straight to the result. */}
      {!result && taking && quiz && order.length === 0 && fromVideo.length > 0 && (
        <button type="button" onClick={finish} disabled={finishing} className={primary}>
          {finishing ? 'Saving…' : 'See my result'}
        </button>
      )}

      {/* One question at a time. */}
      {!result && taking && current && (
        <QuestionStep
          step={step}
          progress={order.map((q) => (marked[q.id] ? marked[q.id].correct : null))}
          text={current.text}
          options={current.options}
          mark={mark}
          retry={current ? retries[current.id] : undefined}
          checking={checking}
          onChoose={choose}
          error={error}
          nextLabel={last ? (finishing ? 'Saving…' : 'See my result') : 'Next question'}
          onNext={last ? finish : goNext}
          busy={finishing}
        />
      )}
    </section>
  );
}

function shuffledPerm(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

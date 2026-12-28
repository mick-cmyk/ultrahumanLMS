// The Impact report's figures, shared by the page and its CSV download. The
// database decides who is in scope and works out each person's figures
// (impact_* functions, first answers only); this file only adds them up.

import type { SupabaseClient } from '@supabase/supabase-js';

export const PERIODS = { '30': 'Last 30 days', '90': 'Last 90 days', '365': 'Last 12 months' } as const;
export type PeriodKey = keyof typeof PERIODS;

export type Ancestor = { id: string; name: string; kind: string; depth: number };

export type PersonRow = {
  user_id: string;
  full_name: string | null;
  email: string;
  unit_name: string | null;
  ancestors: Ancestor[] | null;
  first_seen: string | null;
  last_seen: string | null;
  active_days: number;
  page_views: number;
  mobile_views: number;
  active_seconds: number;
  video_seconds: number;
  lessons_watched: number;
  quizzes_passed: number;
  quiz_answers: number;
  quiz_correct: number;
  drill_answers: number;
  drill_correct: number;
  drills: number;
  check_answers: number;
  check_correct: number;
  checks_taken: number;
  checks_passed: number;
  checks_passed_first: number;
  missed: number;
  recovered: number;
};

export type WeekRow = {
  week_start: string;
  active_people: number;
  page_views: number;
  active_seconds: number;
  video_seconds: number;
  lessons_watched: number;
  answers: number;
  correct: number;
  checks_passed: number;
  drills: number;
};

export type HourRow = { dow: number; hour: number; views: number };

export type LessonRow = {
  course_title: string;
  lesson_id: string;
  lesson_title: string;
  viewers: number;
  views: number;
  watched: number;
  video_seconds: number;
  answers: number;
  correct: number;
};

export function periodOf(v: string | undefined): PeriodKey {
  return v && v in PERIODS ? (v as PeriodKey) : '30';
}

/** Sydney dates for the period, both ends included. */
export function rangeOf(period: PeriodKey, now = new Date()): { from: string; to: string } {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(now);
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (Number(period) - 1));
  return { from: d.toISOString().slice(0, 10), to: today };
}

export function pct(n: number, d: number): number | null {
  return d > 0 ? Math.round((n / d) * 100) : null;
}

export function hours(seconds: number): string {
  const h = seconds / 3600;
  return h >= 10 ? Math.round(h).toLocaleString('en-AU') : h.toFixed(1);
}

export function inGroup(p: { ancestors: Ancestor[] | null }, group: string | undefined) {
  return !group || (p.ancestors ?? []).some((a) => a.id === group);
}

export type Totals = ReturnType<typeof totalsOf>;

export function totalsOf(people: PersonRow[]) {
  const sum = (k: keyof PersonRow) => people.reduce((t, p) => t + (Number(p[k]) || 0), 0);
  const active = people.filter((p) => p.active_days > 0);
  return {
    people: people.length,
    active: active.length,
    everSeen: people.filter((p) => p.first_seen).length,
    activeDays: sum('active_days'),
    pageViews: sum('page_views'),
    mobileViews: sum('mobile_views'),
    activeSeconds: sum('active_seconds'),
    videoSeconds: sum('video_seconds'),
    lessonsWatched: sum('lessons_watched'),
    quizzesPassed: sum('quizzes_passed'),
    quizAnswers: sum('quiz_answers'),
    quizCorrect: sum('quiz_correct'),
    drillAnswers: sum('drill_answers'),
    drillCorrect: sum('drill_correct'),
    drills: sum('drills'),
    checkAnswers: sum('check_answers'),
    checkCorrect: sum('check_correct'),
    checksTaken: sum('checks_taken'),
    checksPassed: sum('checks_passed'),
    checksPassedFirst: sum('checks_passed_first'),
    missed: sum('missed'),
    recovered: sum('recovered'),
  };
}

export async function loadImpact(supabase: SupabaseClient, period: PeriodKey) {
  const { from, to } = rangeOf(period);
  const weeks = period === '30' ? 8 : period === '90' ? 13 : 52;
  const [people, wk, hrs, lessons] = await Promise.all([
    supabase.rpc('impact_people', { p_from: from, p_to: to }),
    supabase.rpc('impact_weeks', { p_weeks: weeks }),
    supabase.rpc('impact_hours', { p_from: from, p_to: to }),
    supabase.rpc('impact_lessons', { p_from: from, p_to: to }),
  ]);
  const err = people.error ?? wk.error ?? hrs.error ?? lessons.error;
  if (err) throw new Error(`Failed to load the Impact report: ${err.message}`);
  return {
    from,
    to,
    people: (people.data ?? []) as PersonRow[],
    weeks: (wk.data ?? []) as WeekRow[],
    hours: (hrs.data ?? []) as HourRow[],
    lessons: (lessons.data ?? []) as LessonRow[],
  };
}

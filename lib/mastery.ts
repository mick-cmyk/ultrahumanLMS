// Mastery levels, as the database names them (20261201000100_mastery.sql),
// with the words and colours the site shows. Staff see the level; managers
// also see the percentage.

export type Level = 'not_enough' | 'learning' | 'getting_there' | 'confident' | 'mastered';

export const LEVELS: Record<Level, { label: string; step: number; bar: string; chip: string }> = {
  not_enough: { label: 'Not enough yet', step: 0, bar: 'bg-gray-300', chip: 'border border-gray-300 text-gray-600' },
  learning: { label: 'Learning', step: 1, bar: 'bg-red-600', chip: 'bg-red-50 text-red-800' },
  getting_there: { label: 'Getting there', step: 2, bar: 'bg-amber-500', chip: 'bg-amber-50 text-amber-900' },
  confident: { label: 'Confident', step: 3, bar: 'bg-green-600', chip: 'bg-green-50 text-green-800' },
  mastered: { label: 'Mastered', step: 4, bar: 'bg-brand', chip: 'bg-brand text-brand-fg' },
};

export const levelOf = (v: unknown): Level => (typeof v === 'string' && v in LEVELS ? (v as Level) : 'not_enough');

/** One line on what each level means, for staff. */
export const LEVEL_HELP =
  'Learning, Getting there, Confident, then Mastered once a quick check proves it stuck. Answer a few questions on a skill to get a level.';

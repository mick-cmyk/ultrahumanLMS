import { describe, expect, it } from 'vitest';
import { formatTime, parseQuestionsCsv, parseTime, questionsProblem, questionsToCsv, type QuizQuestion } from '@/lib/quiz-csv';

describe('pop-up times', () => {
  it('reads times the way people write them', () => {
    expect(parseTime('1:20')).toBe(80);
    expect(parseTime('80')).toBe(80);
    expect(parseTime(' 0:05 ')).toBe(5);
    expect(parseTime('1:02:03')).toBe(3723);
    expect(parseTime('')).toBeNull();
    expect(parseTime('1:75')).toBeNull();
    expect(parseTime('soon')).toBeNull();
    expect(parseTime('-5')).toBeNull();
    expect(parseTime('99:00:00')).toBeNull();
  });
  it('writes them back', () => {
    expect(formatTime(80)).toBe('1:20');
    expect(formatTime(5)).toBe('0:05');
    expect(formatTime(3723)).toBe('1:02:03');
  });
  it('round-trips through the CSV', () => {
    const qs: QuizQuestion[] = [
      { id: 'a', text: 'One?', options: ['x', 'y'], correct_index: 0, explanation: 'Because.', pop_at: 80 },
      { id: 'b', text: 'Two?', options: ['x', 'y'], correct_index: 1, explanation: 'Because.' },
    ];
    const back = parseQuestionsCsv(questionsToCsv(qs), qs);
    expect(back.errors).toEqual([]);
    expect(back.questions.map((q) => q.pop_at)).toEqual([80, undefined]);
  });
  it('refuses a bad time in the CSV and from the browser', () => {
    const csv = 'question,answer_a,answer_b,correct,explanation,pop_at\nOne?,x,y,A,Because.,later';
    expect(parseQuestionsCsv(csv, []).errors[0]).toMatch(/pop_at/);
    expect(questionsProblem([{ id: 'a', text: 'One?', options: ['x', 'y'], correct_index: 0, pop_at: 1.5 }])).toMatch(/pop-up/);
    expect(questionsProblem([{ id: 'a', text: 'One?', options: ['x', 'y'], correct_index: 0, pop_at: 20 }])).toBeNull();
  });
});

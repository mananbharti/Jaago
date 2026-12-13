import { describe, it, expect } from 'vitest';
import { AlarmFields, MissionSchema, checkQuizAnswer, quizOrder, quizDisplayAnswer, seededRng, normalizeQuiz } from '../src/index.js';

describe('quiz mission', () => {
  it('accepts sloppy but correct answers', () => {
    expect(checkQuizAnswer('F = ma', 'f=ma')).toBe(true);
    expect(checkQuizAnswer('F = ma', 'F = m × a')).toBe(true);
    expect(checkQuizAnswer('F = ma', ' F=m*a ')).toBe(true);
    expect(checkQuizAnswer('Newton’s second law', 'newtons second law')).toBe(true);
    expect(checkQuizAnswer('Café', 'cafe')).toBe(true);
    expect(checkQuizAnswer('9.8', '9.80')).toBe(true);
    expect(checkQuizAnswer('9.8|9.81', '9.81')).toBe(true);
  });
  it('rejects wrong or empty answers', () => {
    expect(checkQuizAnswer('F = ma', 'F = mv')).toBe(false);
    expect(checkQuizAnswer('9.8', '98')).toBe(false);
    expect(checkQuizAnswer('9.8', '')).toBe(false);
    expect(checkQuizAnswer('9.8', '...')).toBe(false);
    expect(checkQuizAnswer('|', 'x')).toBe(false);
    expect(normalizeQuiz('E = mc²')).toBe('emc2');
  });
  it('shows the first accepted answer', () => {
    expect(quizDisplayAnswer(' 9.8 | 9.81')).toBe('9.8');
  });
  it('asks every question once before repeating', () => {
    const order = quizOrder(6, seededRng(3));
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(quizOrder(0, seededRng(1))).toEqual([]);
  });
  it('a quiz needs questions, and no more asks than questions', () => {
    const q = { q: 'Unit of force?', a: 'newton|N' };
    expect(MissionSchema.safeParse({ type: 'quiz', amount: 1, questions: [] }).success).toBe(false);
    expect(MissionSchema.safeParse({ type: 'quiz', amount: 2, questions: [q] }).success).toBe(false);
    expect(MissionSchema.safeParse({ type: 'quiz', amount: 1, questions: [q] }).success).toBe(true);
    expect(MissionSchema.safeParse({ type: 'quiz', amount: 1, questions: [{ q: ' ', a: 'x' }] }).success).toBe(false);
  });
  it('older alarms without questions still load', () => {
    const a = AlarmFields.parse({ time: '07:00', tz: 'Asia/Kolkata', missions: [{ type: 'math' }] });
    expect(a.missions[0]!.questions).toBeUndefined();
    expect(a.missions[0]!.type).toBe('math');
  });
});

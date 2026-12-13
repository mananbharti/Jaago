import { type Rng, randInt, pick } from './rng.js';

export interface MathProblem { kind: 'math'; question: string; answer: number }
export interface TypingProblem { kind: 'typing'; phrase: string }
export interface MemoryProblem { kind: 'memory'; size: number; sequence: number[] }
export type Problem = MathProblem | TypingProblem | MemoryProblem;

/** Difficulty 1 (easy) … 4 (brutal). Answers are always non-negative integers. */
export function mathProblem(difficulty: number, rng: Rng): MathProblem {
  switch (Math.min(4, Math.max(1, difficulty))) {
    case 1: {
      const a = randInt(rng, 2, 20), b = randInt(rng, 2, 20);
      return { kind: 'math', question: `${a} + ${b}`, answer: a + b };
    }
    case 2: {
      const a = randInt(rng, 11, 49), b = randInt(rng, 11, 49), c = randInt(rng, 2, 30);
      return { kind: 'math', question: `${a} + ${b} + ${c}`, answer: a + b + c };
    }
    case 3: {
      const a = randInt(rng, 12, 29), b = randInt(rng, 3, 9), c = randInt(rng, 10, 99);
      return { kind: 'math', question: `${a} × ${b} + ${c}`, answer: a * b + c };
    }
    default: {
      const a = randInt(rng, 12, 39), b = randInt(rng, 12, 39), c = randInt(rng, 3, 9), d = randInt(rng, 11, 49);
      return { kind: 'math', question: `${a} × ${b} + ${c} × ${d}`, answer: a * b + c * d };
    }
  }
}

export const TYPING_PHRASES: Record<number, readonly string[]> = {
  1: ['I am awake now', 'Good morning to me', 'Time to get up', 'Open your eyes'],
  2: ['I will not go back to sleep today', 'Drink a glass of water right now', 'My bed can wait until tonight'],
  3: ['Discipline is choosing what I want most over what I want now', 'Every morning I wake up early, I win the day'],
  4: ['The quick brown fox jumps over 13 lazy dogs, then makes chai at 6:45!', 'Sleeping in costs more than it pays; get up, wash your face, and start.'],
};

export function typingProblem(difficulty: number, rng: Rng): TypingProblem {
  const d = Math.min(4, Math.max(1, difficulty));
  return { kind: 'typing', phrase: pick(rng, TYPING_PHRASES[d] ?? TYPING_PHRASES[1]!) };
}

export function memoryProblem(difficulty: number, rng: Rng): MemoryProblem {
  const d = Math.min(4, Math.max(1, difficulty));
  const size = d <= 2 ? 3 : 4;
  const length = 2 + d * 1 + (d >= 3 ? 1 : 0); // 3,4,6,7
  const cells = size * size;
  const sequence: number[] = [];
  while (sequence.length < length) {
    const c = randInt(rng, 0, cells - 1);
    if (sequence[sequence.length - 1] !== c) sequence.push(c);
  }
  return { kind: 'memory', size, sequence };
}

export type PuzzleType = 'math' | 'typing' | 'memory';

export function makeProblem(type: PuzzleType, difficulty: number, rng: Rng): Problem {
  if (type === 'math') return mathProblem(difficulty, rng);
  if (type === 'typing') return typingProblem(difficulty, rng);
  return memoryProblem(difficulty, rng);
}

export function normalizeTyping(s: string): string {
  return s.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
}

/** Returns true if `answer` solves `p`. Memory answers are the tapped cell indexes. */
export function checkAnswer(p: Problem, answer: string | number[]): boolean {
  if (p.kind === 'math') {
    if (typeof answer !== 'string') return false;
    const t = answer.trim();
    return /^-?\d+$/.test(t) && parseInt(t, 10) === p.answer;
  }
  if (p.kind === 'typing') {
    return typeof answer === 'string' && normalizeTyping(answer) === normalizeTyping(p.phrase);
  }
  return Array.isArray(answer) && answer.length === p.sequence.length && answer.every((v, i) => v === p.sequence[i]);
}

/** For the typing mission: how many leading characters are right (drives the progress bar). */
export function typingProgress(p: TypingProblem, typed: string): number {
  const want = p.phrase;
  let i = 0;
  while (i < typed.length && i < want.length && typed[i] === want[i]) i++;
  return i / want.length;
}

/** Odd-tile mission (our own take on colour-tile puzzles): find the one tile with a different shade. */
export interface TilesProblem { kind: 'tiles'; size: number; odd: number; hue: number; base: number; delta: number }

export function tilesProblem(difficulty: number, rng: Rng): TilesProblem {
  const d = Math.min(4, Math.max(1, difficulty));
  const size = [3, 4, 5, 6][d - 1]!;
  const delta = [22, 14, 9, 6][d - 1]!;
  return { kind: 'tiles', size, odd: randInt(rng, 0, size * size - 1), hue: randInt(rng, 0, 359), base: randInt(rng, 38, 58), delta };
}

export function tileColor(p: TilesProblem, i: number): string {
  const light = i === p.odd ? p.base + p.delta : p.base;
  return `hsl(${p.hue} 70% ${light}%)`;
}

export function checkTile(p: TilesProblem, tapped: number): boolean {
  return tapped === p.odd;
}

// ---------- Quiz: the person's own questions ----------

/** Lower case, no accents, no punctuation or spaces, so "F = m·a" and "f=ma" match. Digits and letters only. */
export function normalizeQuiz(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/×|\*|·|⋅/g, '').replace(/[^\p{L}\p{N}.]+/gu, '').replace(/\.(?!\d)/g, '');
}

/** True if the reply matches any accepted answer ("|" separates them). Numbers compare by value, so 9.80 = 9.8. */
export function checkQuizAnswer(answer: string, reply: string): boolean {
  const r = normalizeQuiz(reply);
  if (!r) return false;
  return answer.split('|').some((alt) => {
    const a = normalizeQuiz(alt);
    if (!a) return false;
    if (a === r) return true;
    const na = Number(a), nr = Number(r);
    return /^-?\d*\.?\d+$/.test(a) && /^-?\d*\.?\d+$/.test(r) && Number.isFinite(na) && na === nr;
  });
}

/** Question order for one ring: every question once before any repeats, no immediate repeat. */
export function quizOrder(count: number, rng: Rng): number[] {
  const idx = Array.from({ length: count }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = randInt(rng, 0, i);
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  return idx;
}

/** The first accepted answer, for showing after a wrong reply. */
export function quizDisplayAnswer(answer: string): string {
  return answer.split('|')[0]!.trim();
}

import { describe, it, expect } from 'vitest';
import { seededRng, mathProblem, typingProblem, memoryProblem, tilesProblem, checkAnswer, checkTile, typingProgress, tileColor, ShakeCounter, StepCounter, SquatCounter, G, fingerprint, similarity, PHOTO_MATCH_THRESHOLD } from '../src/index.js';

describe('puzzles', () => {
  it('math answers check out at every difficulty', () => {
    const rng = seededRng(42);
    for (let d = 1; d <= 4; d++) {
      for (let i = 0; i < 200; i++) {
        const p = mathProblem(d, rng);
        const expr = p.question.replace(/×/g, '*');
        expect(Function(`return ${expr}`)()).toBe(p.answer);
        expect(checkAnswer(p, String(p.answer))).toBe(true);
        expect(checkAnswer(p, ` ${p.answer} `)).toBe(true);
        expect(checkAnswer(p, String(p.answer + 1))).toBe(false);
        expect(checkAnswer(p, '12abc')).toBe(false);
      }
    }
  });
  it('typing is exact apart from spaces and curly quotes', () => {
    const p = typingProblem(1, seededRng(1));
    expect(checkAnswer(p, p.phrase)).toBe(true);
    expect(checkAnswer(p, `  ${p.phrase.replace(/ /g, '   ')} `)).toBe(true);
    expect(checkAnswer(p, p.phrase.toLowerCase() + 'x')).toBe(false);
    expect(typingProgress(p, p.phrase.slice(0, 4))).toBeCloseTo(4 / p.phrase.length);
  });
  it('memory sequences never repeat a cell twice in a row and grow with difficulty', () => {
    const rng = seededRng(7);
    const lengths = [1, 2, 3, 4].map((d) => memoryProblem(d, rng).sequence.length);
    expect(lengths).toEqual([3, 4, 6, 7]);
    const p = memoryProblem(4, rng);
    for (let i = 1; i < p.sequence.length; i++) expect(p.sequence[i]).not.toBe(p.sequence[i - 1]);
    expect(checkAnswer(p, p.sequence)).toBe(true);
    expect(checkAnswer(p, p.sequence.slice(1))).toBe(false);
  });
  it('tiles: exactly one tile differs', () => {
    const p = tilesProblem(3, seededRng(3));
    const colors = Array.from({ length: p.size * p.size }, (_, i) => tileColor(p, i));
    expect(new Set(colors).size).toBe(2);
    expect(checkTile(p, p.odd)).toBe(true);
    expect(checkTile(p, (p.odd + 1) % (p.size * p.size))).toBe(false);
  });
});

function wave(fn: (t: number) => number, ms: number, hz = 50) {
  const out = [];
  for (let t = 0; t <= ms; t += 1000 / hz) out.push({ t, x: 0, y: 0, z: fn(t) });
  return out;
}

describe('motion', () => {
  it('counts shakes and ignores a phone lying still', () => {
    const still = new ShakeCounter(11);
    for (const s of wave(() => G, 3000)) still.push(s);
    expect(still.count).toBe(0);
    const c = new ShakeCounter(11);
    // 4 Hz jolts of ±2.2 g for 2.5 s → about 10 shakes
    for (const s of wave((t) => G + 22 * Math.sin((2 * Math.PI * 4 * t) / 1000), 2500)) c.push(s);
    expect(c.count).toBeGreaterThanOrEqual(8);
    expect(c.count).toBeLessThanOrEqual(14);
  });
  it('counts walking steps at about 2 per second', () => {
    const c = new StepCounter();
    for (const s of wave((t) => G + 3.5 * Math.sin((2 * Math.PI * 2 * t) / 1000), 5000)) c.push(s);
    expect(c.count).toBeGreaterThanOrEqual(8);
    expect(c.count).toBeLessThanOrEqual(11);
    const still = new StepCounter();
    for (const s of wave(() => G + 0.2, 5000)) still.push(s);
    expect(still.count).toBe(0);
  });
  it('counts squats as a dip then a push', () => {
    const c = new SquatCounter();
    // each squat: 1 s down (0.6 g), 1 s up (1.4 g), 0.5 s still
    const one = (t: number) => (t % 2500 < 1000 ? G * 0.6 : t % 2500 < 2000 ? G * 1.4 : G);
    for (const s of wave(one, 2500 * 5 - 1)) c.push(s);
    expect(c.count).toBe(5);
  });
});

describe('photo match', () => {
  function img(w: number, h: number, f: (x: number, y: number) => [number, number, number]) {
    const a = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = f(x, y); const i = (y * w + x) * 4; a[i] = r; a[i + 1] = g; a[i + 2] = b; a[i + 3] = 255; }
    return a;
  }
  const sink = (dx: number, light: number) => (x: number, y: number): [number, number, number] => {
    const inBowl = (x - 64 - dx) ** 2 + (y - 70) ** 2 < 900;
    const v = inBowl ? 235 : 90 + (y > 100 ? 40 : 0);
    return [Math.min(255, v * light), Math.min(255, v * light * 0.95), Math.min(255, v * light * 0.9)];
  };
  it('matches the same scene under different light and a small shift', () => {
    const ref = fingerprint(img(128, 128, sink(0, 1)), 128, 128);
    const again = fingerprint(img(128, 128, sink(4, 0.8)), 128, 128);
    expect(similarity(ref, again)).toBeGreaterThan(PHOTO_MATCH_THRESHOLD);
  });
  it('rejects a different scene', () => {
    const ref = fingerprint(img(128, 128, sink(0, 1)), 128, 128);
    const other = fingerprint(img(128, 128, (x, y) => [x * 2 % 256, 30, (x * y) % 256]), 128, 128);
    expect(similarity(ref, other)).toBeLessThan(PHOTO_MATCH_THRESHOLD);
  });
});

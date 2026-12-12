// Synthesizes Jaago's built-in alarm sounds. Every sound is generated from
// math here, so the files are ours and released under CC0 (see LICENSE).
// Usage: node sounds/generate.mjs  → sounds/out/<id>.wav
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SR = 44100;
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');
const TAU = Math.PI * 2;

function buf(seconds) { return new Float32Array(Math.round(seconds * SR)); }
const saw = (p) => 2 * (p - Math.floor(p + 0.5));
const sq = (p) => (p % 1 < 0.5 ? 1 : -1);
const softclip = (x, k = 2.5) => Math.tanh(k * x) / Math.tanh(k);
const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));

/** Adds a tone with phase-accumulated frequency f(t) and wave shape. */
function tone(b, start, dur, freq, amp, shape = Math.sin, envFn = () => 1) {
  let ph = 0;
  const s0 = Math.round(start * SR), n = Math.round(dur * SR);
  for (let i = 0; i < n && s0 + i < b.length; i++) {
    const t = i / SR;
    const f = typeof freq === 'function' ? freq(t) : freq;
    ph += f / SR;
    const v = shape === Math.sin ? Math.sin(TAU * ph) : shape(ph);
    b[s0 + i] += v * amp * envFn(t, dur);
  }
}

/** Short fade at every edge of a burst to avoid clicks. */
const edge = (ms = 4) => (t, dur) => Math.min(1, t / (ms / 1000), (dur - t) / (ms / 1000));

function bellStrike(b, start, f, amp, decay = 0.9) {
  const partials = [[1, 1], [2.76, 0.6], [5.4, 0.35], [8.93, 0.2]];
  for (const [m, a] of partials) tone(b, start, decay * 4, f * m, amp * a, Math.sin, (t) => env(t, 0.002, decay / m ** 0.5));
}

function normalize(b, peak = 0.92) {
  let m = 0;
  for (const v of b) m = Math.max(m, Math.abs(v));
  const g = m ? peak / m : 1;
  for (let i = 0; i < b.length; i++) b[i] *= g;
  // loop seam: 8 ms fade in/out
  const f = Math.round(0.008 * SR);
  for (let i = 0; i < f; i++) { b[i] *= i / f; b[b.length - 1 - i] *= i / f; }
  return b;
}

const sounds = {
  klaxon() {
    const b = buf(6);
    for (let k = 0; k < 12; k++) {
      const f = k % 2 ? 698 : 523;
      tone(b, k * 0.5, 0.48, f, 0.5, saw, edge(6));
      tone(b, k * 0.5, 0.48, f * 1.006, 0.35, sq, edge(6));
      tone(b, k * 0.5, 0.48, f / 2, 0.3, saw, edge(6));
    }
    for (let i = 0; i < b.length; i++) b[i] = softclip(b[i] * 1.4, 3);
    return b;
  },
  nuclear() {
    const b = buf(4.8);
    for (let k = 0; k < 4; k++) tone(b, k * 1.2, 1.2, (t) => 380 + 820 * (t / 1.2) ** 0.7, 0.6, sq, edge(5));
    for (let i = 0; i < b.length; i++) b[i] = softclip(b[i] * (0.6 + 0.4 * (Math.sin(TAU * 28 * i / SR) > 0 ? 1 : 0.25)), 2);
    return b;
  },
  buzzer() {
    const b = buf(4.4);
    for (let k = 0; k < 8; k++) {
      tone(b, k * 0.55, 0.4, 155, 0.6, sq, edge(3));
      tone(b, k * 0.55, 0.4, 311, 0.3, sq, edge(3));
      tone(b, k * 0.55, 0.4, 233, 0.25, saw, edge(3));
    }
    for (let i = 0; i < b.length; i++) b[i] = softclip(b[i], 1.8);
    return b;
  },
  digital() {
    const b = buf(4);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
      const s = r * 1 + k * 0.125;
      tone(b, s, 0.07, 2730, 0.7, Math.sin, edge(2));
      tone(b, s, 0.07, 2730 * 3, 0.15, Math.sin, edge(2));
    }
    return b;
  },
  siren() {
    const b = buf(6);
    tone(b, 0, 6, (t) => 900 + 450 * Math.sin(TAU * t / 3 - Math.PI / 2), 0.6, Math.sin);
    tone(b, 0, 6, (t) => 2 * (900 + 450 * Math.sin(TAU * t / 3 - Math.PI / 2)), 0.18, Math.sin);
    return b;
  },
  bell() {
    const b = buf(5);
    for (let t = 0; t < 4.6; t += 1 / 19) bellStrike(b, t, 1350 + (Math.random() - 0.5) * 6, 0.22, 0.12);
    return b;
  },
  chirp() {
    const b = buf(4);
    const group = (s) => { for (let k = 0; k < 3; k++) tone(b, s + k * 0.11, 0.08, (t) => 4200 - 22000 * t, 0.6, Math.sin, (t, d) => Math.sin(Math.PI * t / d)); };
    group(0); group(0.9); group(1.5); group(2.4); group(3.0);
    return b;
  },
  chime() {
    const b = buf(6);
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => bellStrike(b, i * 0.32, f, 0.35 + i * 0.05, 0.6));
    notes.forEach((f, i) => bellStrike(b, 3 + i * 0.32, f, 0.45 + i * 0.05, 0.6));
    return b;
  },
  sunrise() {
    const b = buf(8);
    const chord = [220, 277.18, 329.63, 415.3, 554.37];
    for (const f of chord) for (const d of [-0.6, 0.6]) tone(b, 0, 8, f + d, 0.12, Math.sin, (t) => Math.sin(Math.PI * t / 8) ** 1.5);
    // a soft rising shimmer
    tone(b, 0, 8, (t) => 880 + 40 * t, 0.04, Math.sin, (t) => Math.sin(Math.PI * t / 8) ** 3);
    return b;
  },
  marimba() {
    const b = buf(4.8);
    const seq = [392, 523.25, 587.33, 659.25, 587.33, 523.25, 659.25, 783.99, 659.25, 587.33, 523.25, 440];
    seq.forEach((f, i) => {
      const s = i * 0.4;
      tone(b, s, 0.7, f, 0.55, Math.sin, (t) => env(t, 0.003, 0.18));
      tone(b, s, 0.2, f * 4, 0.18, Math.sin, (t) => env(t, 0.001, 0.03));
    });
    return b;
  },
};

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

// Deterministic: seed Math.random for the bell's tiny detune.
let seed = 1234567;
Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

mkdirSync(OUT, { recursive: true });
for (const [id, make] of Object.entries(sounds)) {
  const b = normalize(make());
  writeFileSync(join(OUT, `${id}.wav`), wav(b));
  console.log(`${id}.wav  ${(b.length / SR).toFixed(1)} s`);
}

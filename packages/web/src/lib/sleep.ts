/**
 * Sleep sounds, made on the fly (no files, no licences to worry about), and
 * the night recorder that logs how loud the room was and keeps short clips of
 * loud moments (snoring, talking). It never claims to measure sleep stages.
 */
import { audioContext, unlockAudio } from './audio';
import { idb } from './storage';

export const SLEEP_SOUNDS = [
  { id: 'rain', name: 'Rain', hint: 'Steady rain on a window' },
  { id: 'brown', name: 'Brown noise', hint: 'Deep, even rumble' },
  { id: 'ocean', name: 'Ocean', hint: 'Slow waves, about 8 a minute' },
  { id: 'fan', name: 'Fan', hint: 'Soft whoosh with a low hum' },
  { id: 'stream', name: 'Stream', hint: 'Bright moving water' },
] as const;
export type SleepSoundId = (typeof SLEEP_SOUNDS)[number]['id'];

function noise(c: AudioContext, seconds: number, color: 'white' | 'pink' | 'brown'): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (color === 'white') d[i] = w * 0.5;
      else if (color === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      }
    }
    // Crossfade the loop seam.
    const fade = Math.floor(c.sampleRate * 0.5);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      d[i] = d[i]! * t + d[len - fade + i]! * (1 - t);
    }
  }
  return buf;
}

export class SleepSoundPlayer {
  private nodes: AudioNode[] = [];
  private master: GainNode | null = null;
  private timer: number | null = null;
  private stopTimer: number | null = null;
  playing: SleepSoundId | null = null;
  endsAt: number | null = null;

  async play(id: SleepSoundId, volume: number, minutes: number | null): Promise<void> {
    this.stop(0.4);
    await unlockAudio();
    const c = audioContext();
    const master = c.createGain();
    master.gain.value = 0;
    master.connect(c.destination);
    this.master = master;
    const src = (color: 'white' | 'pink' | 'brown') => {
      const s = c.createBufferSource();
      s.buffer = noise(c, 6, color);
      s.loop = true;
      s.start();
      this.nodes.push(s);
      return s;
    };
    const lfo = (hz: number, depth: number, target: AudioParam, offset: number) => {
      const o = c.createOscillator();
      o.frequency.value = hz;
      const g = c.createGain();
      g.gain.value = depth;
      o.connect(g).connect(target);
      target.value = offset;
      o.start();
      this.nodes.push(o, g);
    };
    const chain = (...ns: AudioNode[]) => {
      for (let i = 0; i < ns.length - 1; i++) ns[i]!.connect(ns[i + 1]!);
      ns[ns.length - 1]!.connect(master);
      this.nodes.push(...ns);
    };
    const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
      const b = c.createBiquadFilter();
      b.type = type; b.frequency.value = f; b.Q.value = q;
      return b;
    };

    if (id === 'brown') {
      chain(src('brown'), filter('lowpass', 900));
    } else if (id === 'rain') {
      const g = c.createGain(); g.gain.value = 0.55;
      chain(src('pink'), filter('highpass', 400), filter('lowpass', 6500), g);
      // Patter: white noise through a fast, irregular gate.
      const pg = c.createGain(); pg.gain.value = 0;
      chain(src('white'), filter('bandpass', 3200, 1.2), pg);
      lfo(13.7, 0.12, pg.gain, 0.08);
      lfo(7.3, 0.06, pg.gain, 0.08);
    } else if (id === 'ocean') {
      const g = c.createGain();
      const lp = filter('lowpass', 700);
      chain(src('pink'), lp, g);
      lfo(0.13, 0.42, g.gain, 0.5);
      lfo(0.13, 500, lp.frequency, 900);
    } else if (id === 'fan') {
      const g = c.createGain(); g.gain.value = 0.7;
      chain(src('pink'), filter('lowpass', 1400), filter('highpass', 90), g);
      const hum = c.createOscillator(); hum.frequency.value = 98;
      const hg = c.createGain(); hg.gain.value = 0.018;
      hum.start();
      chain(hum, hg);
    } else {
      const bp = filter('bandpass', 1800, 0.6);
      const g = c.createGain(); g.gain.value = 0.6;
      chain(src('white'), bp, filter('lowpass', 5000), g);
      lfo(0.31, 600, bp.frequency, 1800);
      lfo(1.7, 0.1, g.gain, 0.6);
    }
    master.gain.linearRampToValueAtTime(volume, c.currentTime + 2.5);
    this.playing = id;
    if (minutes) {
      this.endsAt = Date.now() + minutes * 60_000;
      // Fade over the last 60 seconds so the silence doesn't wake you.
      this.timer = window.setTimeout(() => this.stop(60), Math.max(0, minutes * 60_000 - 60_000));
    } else this.endsAt = null;
  }

  setVolume(v: number): void {
    if (!this.master) return;
    const c = audioContext();
    this.master.gain.cancelScheduledValues(c.currentTime);
    this.master.gain.setTargetAtTime(v, c.currentTime, 0.2);
  }

  stop(fadeSeconds = 0.6): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.stopTimer) clearTimeout(this.stopTimer);
    this.timer = null;
    const nodes = this.nodes, master = this.master;
    this.nodes = [];
    this.master = null;
    this.playing = null;
    this.endsAt = null;
    if (!master) return;
    const c = audioContext();
    master.gain.cancelScheduledValues(c.currentTime);
    master.gain.setValueAtTime(master.gain.value, c.currentTime);
    master.gain.linearRampToValueAtTime(0, c.currentTime + fadeSeconds);
    this.stopTimer = window.setTimeout(() => {
      for (const n of nodes) {
        try { (n as AudioScheduledSourceNode).stop?.(); } catch { /* not a source */ }
        n.disconnect();
      }
      master.disconnect();
    }, fadeSeconds * 1000 + 100);
  }
}

export const sleepPlayer = new SleepSoundPlayer();

// ---------- Night recorder ----------
export interface NightLog {
  id: string;
  startedAt: number;
  endedAt: number | null;
  /** Loudness per minute in dBFS-ish (−100 … 0). */
  levels: number[];
  clips: { at: number; key: string; seconds: number; peak: number }[];
}

export class NightRecorder {
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private timer: number | null = null;
  private minute: number[] = [];
  private rec: MediaRecorder | null = null;
  private clipStart = 0;
  private quietSince = 0;
  log: NightLog | null = null;
  onChange: (() => void) | null = null;

  static supported(): boolean {
    return !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const c = audioContext();
    await c.resume().catch(() => undefined);
    const src = c.createMediaStreamSource(this.stream);
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 2048;
    src.connect(this.analyser);
    this.log = { id: `n_${Date.now().toString(36)}`, startedAt: Date.now(), endedAt: null, levels: [], clips: [] };
    const buf = new Float32Array(this.analyser.fftSize);
    let tick = 0;
    this.timer = window.setInterval(() => {
      if (!this.analyser || !this.log) return;
      this.analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const db = Math.max(-100, 20 * Math.log10(Math.sqrt(sum / buf.length) || 1e-5));
      this.minute.push(db);
      const now = Date.now();
      // A loud moment: more than 22 dB over the night's quiet floor.
      const floor = this.floor();
      if (db > floor + 22 && db > -50) {
        this.quietSince = 0;
        if (!this.rec && this.log.clips.length < 40) this.startClip();
      } else if (this.rec) {
        if (!this.quietSince) this.quietSince = now;
        if (now - this.quietSince > 4000 || now - this.clipStart > 20_000) this.stopClip(Math.max(...this.minute.slice(-40)));
      }
      if (++tick % 120 === 0) {
        // Every minute (120 × 500 ms)
        const avg = this.minute.reduce((s, v) => s + v, 0) / this.minute.length;
        this.log.levels.push(Math.round(avg));
        this.minute = [];
        this.save();
        this.onChange?.();
      }
    }, 500);
  }

  private floor(): number {
    const l = this.log?.levels ?? [];
    if (l.length < 3) return Math.min(-60, ...this.minute.slice(0, 20));
    const sorted = [...l].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length * 0.2)]!;
  }

  private startClip(): void {
    if (!this.stream) return;
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(this.stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const at = Date.now();
    rec.onstop = async () => {
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      const key = `${this.log?.id}:${at}`;
      await idb.put('recordings', key, blob);
      this.log?.clips.push({ at, key, seconds: Math.round((Date.now() - at) / 1000), peak: 0 });
      this.save();
      this.onChange?.();
    };
    rec.start();
    this.rec = rec;
    this.clipStart = at;
  }

  private stopClip(peak: number): void {
    const rec = this.rec;
    this.rec = null;
    if (rec && rec.state !== 'inactive') rec.stop();
    void peak;
  }

  private save(): void {
    if (!this.log) return;
    const logs = nightLogs().filter((l) => l.id !== this.log!.id);
    logs.unshift(this.log);
    localStorage.setItem('jaago:nights', JSON.stringify(logs.slice(0, 14)));
  }

  stop(): NightLog | null {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopClip(0);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.analyser = null;
    if (this.log) {
      if (this.minute.length) this.log.levels.push(Math.round(this.minute.reduce((s, v) => s + v, 0) / this.minute.length));
      this.log.endedAt = Date.now();
      this.save();
    }
    const l = this.log;
    this.log = null;
    this.minute = [];
    return l;
  }

  get running(): boolean {
    return !!this.timer;
  }
}

export function nightLogs(): NightLog[] {
  try { return JSON.parse(localStorage.getItem('jaago:nights') ?? '[]') as NightLog[]; } catch { return []; }
}

export async function deleteNight(id: string): Promise<void> {
  const logs = nightLogs();
  const l = logs.find((x) => x.id === id);
  for (const c of l?.clips ?? []) await idb.del('recordings', c.key).catch(() => undefined);
  localStorage.setItem('jaago:nights', JSON.stringify(logs.filter((x) => x.id !== id)));
}

export const nightRecorder = new NightRecorder();

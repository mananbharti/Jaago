/**
 * In-app audio: alarm playback with a smooth gain ramp, sound previews, and
 * procedural sleep sounds. On the laptop and Android apps the real alarm is
 * played natively (it must survive a frozen web view); this engine still does
 * previews and sleep sounds there.
 */
import { idb } from './storage';

let ctx: AudioContext | null = null;
const cache = new Map<string, AudioBuffer>();

export function audioContext(): AudioContext {
  if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  return ctx;
}

/** Browsers start audio muted until a tap. Call this from any tap handler. */
export async function unlockAudio(): Promise<boolean> {
  const c = audioContext();
  if (c.state !== 'running') {
    try { await c.resume(); } catch { /* ignored */ }
  }
  // A one-sample silent buffer completes the unlock on iOS Safari.
  const b = c.createBuffer(1, 1, 22050);
  const s = c.createBufferSource();
  s.buffer = b;
  s.connect(c.destination);
  s.start(0);
  return c.state === 'running';
}

export function audioUnlocked(): boolean {
  return !!ctx && ctx.state === 'running';
}

export async function soundBuffer(id: string): Promise<AudioBuffer> {
  const hit = cache.get(id);
  if (hit) return hit;
  let data: ArrayBuffer;
  if (id.startsWith('custom:')) {
    const rec = await idb.get<{ name: string; data: ArrayBuffer }>('sounds', id);
    if (!rec) return soundBuffer('klaxon');
    data = rec.data.slice(0);
  } else {
    const res = await fetch(`./sounds/${encodeURIComponent(id)}.mp3`);
    if (!res.ok) return id === 'klaxon' ? Promise.reject(new Error('Sound files are missing')) : soundBuffer('klaxon');
    data = await res.arrayBuffer();
  }
  const buf = await audioContext().decodeAudioData(data);
  cache.set(id, buf);
  return buf;
}

export class LoopPlayer {
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private stopped = false;

  async start(sound: string, level: number): Promise<void> {
    const c = audioContext();
    if (c.state !== 'running') await c.resume().catch(() => undefined);
    const buf = await soundBuffer(sound);
    if (this.stopped) return;
    this.gain = c.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(c.destination);
    this.src = c.createBufferSource();
    this.src.buffer = buf;
    this.src.loop = true;
    this.src.connect(this.gain);
    this.src.start();
    this.level(level, 0.05);
  }

  /** Set loudness 0..1, gliding over `seconds` to avoid clicks. */
  level(v: number, seconds = 0.25): void {
    if (!this.gain) return;
    const c = audioContext();
    const g = this.gain.gain;
    g.cancelScheduledValues(c.currentTime);
    g.setValueAtTime(g.value, c.currentTime);
    // Perceived loudness is closer to a square law than linear.
    g.linearRampToValueAtTime(Math.max(0, Math.min(1, v)) ** 2, c.currentTime + seconds);
  }

  stop(fadeSeconds = 0.15): void {
    this.stopped = true;
    const src = this.src, gain = this.gain;
    this.src = null;
    this.gain = null;
    if (!src || !gain) return;
    const c = audioContext();
    gain.gain.cancelScheduledValues(c.currentTime);
    gain.gain.setValueAtTime(gain.gain.value, c.currentTime);
    gain.gain.linearRampToValueAtTime(0, c.currentTime + fadeSeconds);
    src.stop(c.currentTime + fadeSeconds + 0.02);
    setTimeout(() => gain.disconnect(), (fadeSeconds + 0.1) * 1000);
  }
}

let previewing: { player: LoopPlayer; timer: number; id: string } | null = null;

/** Plays a sound for a few seconds. Returns false if it was already playing (and stops it). */
export async function preview(sound: string, volume = 0.8, seconds = 4): Promise<boolean> {
  const same = previewing?.id === sound;
  stopPreview();
  if (same) return false;
  await unlockAudio();
  const player = new LoopPlayer();
  const timer = window.setTimeout(stopPreview, seconds * 1000);
  previewing = { player, timer, id: sound };
  await player.start(sound, volume);
  return true;
}

export function stopPreview(): void {
  if (!previewing) return;
  clearTimeout(previewing.timer);
  previewing.player.stop(0.3);
  previewing = null;
  listeners.forEach((l) => l());
}
const listeners = new Set<() => void>();
export function onPreviewStop(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function previewingId(): string | null {
  return previewing?.id ?? null;
}

/** Store an uploaded sound. Max 8 MB; decoded once to check it is real audio. */
export async function addCustomSound(file: File): Promise<{ id: string; name: string }> {
  if (file.size > 8 * 1024 * 1024) throw new Error('That file is over 8 MB. Pick a shorter sound.');
  const data = await file.arrayBuffer();
  try {
    await audioContext().decodeAudioData(data.slice(0));
  } catch {
    throw new Error("That file isn't audio this device can play. Try an MP3 or WAV.");
  }
  const id = `custom:${Date.now().toString(36)}`;
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'My sound';
  await idb.put('sounds', id, { name, data });
  return { id, name };
}

export async function customSounds(): Promise<{ id: string; name: string }[]> {
  try {
    const keys = await idb.keys('sounds');
    const out: { id: string; name: string }[] = [];
    for (const k of keys) {
      const r = await idb.get<{ name: string }>('sounds', k);
      if (r) out.push({ id: k, name: r.name });
    }
    return out;
  } catch {
    return [];
  }
}

export async function deleteCustomSound(id: string): Promise<void> {
  cache.delete(id);
  await idb.del('sounds', id);
}

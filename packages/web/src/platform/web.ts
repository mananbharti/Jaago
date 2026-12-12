import { LoopPlayer, unlockAudio } from '../lib/audio';
import type { NativeRing, Platform } from './types';

/** Browser / installed PWA. Alarms ring only while the page is open (see Nightstand mode). */
export class WebPlatform implements Platform {
  kind = 'web' as const;
  name = 'this browser';
  caps = { background: false, overrideVolume: false, wakeFromSleep: false, hardMode: false, vibrate: 'vibrate' in navigator };
  private player: LoopPlayer | null = null;
  private ring: NativeRing | null = null;
  private rampTimer: number | null = null;
  private vibeTimer: number | null = null;
  private lock: WakeLockSentinel | null = null;

  async init(): Promise<void> {
    const unlock = () => void unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true, capture: true });
    window.addEventListener('keydown', unlock, { once: true, capture: true });
  }

  async setPlan(): Promise<void> { /* the in-page scheduler reads alarms directly */ }

  async ringStart(r: NativeRing): Promise<void> {
    await this.ringStop();
    this.ring = r;
    this.player = new LoopPlayer();
    try {
      await this.player.start(r.sound, 0.2 * r.volume);
    } catch {
      await this.player.start('klaxon', 0.2 * r.volume).catch(() => undefined);
    }
    this.ramp();
    if (r.vibrate && this.caps.vibrate) {
      const v = () => navigator.vibrate?.([700, 300, 700, 300, 1200]);
      v();
      this.vibeTimer = window.setInterval(v, 3300);
    }
    try { this.lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed */ }
  }

  private ramp(): void {
    if (this.rampTimer) clearInterval(this.rampTimer);
    const r = this.ring;
    if (!r || !this.player) return;
    const start = Date.now();
    const step = () => {
      const f = r.rampSeconds <= 0 ? 1 : Math.min(1, (Date.now() - start) / (r.rampSeconds * 1000));
      this.player?.level(r.volume * (0.2 + 0.8 * f), 0.4);
      if (f >= 1 && this.rampTimer) { clearInterval(this.rampTimer); this.rampTimer = null; }
    };
    step();
    this.rampTimer = window.setInterval(step, 400);
  }

  ringQuiet(quiet: boolean): void {
    if (!this.player) return;
    if (quiet) {
      if (this.rampTimer) clearInterval(this.rampTimer);
      this.rampTimer = null;
      this.player.level(0, 0.4);
      navigator.vibrate?.(0);
    } else this.ramp();
  }

  async ringStop(): Promise<void> {
    if (this.rampTimer) clearInterval(this.rampTimer);
    if (this.vibeTimer) clearInterval(this.vibeTimer);
    this.rampTimer = this.vibeTimer = null;
    navigator.vibrate?.(0);
    this.player?.stop(0.3);
    this.player = null;
    this.ring = null;
    await this.lock?.release().catch(() => undefined);
    this.lock = null;
  }
}

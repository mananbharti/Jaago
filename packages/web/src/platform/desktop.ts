import type { DesktopSettings, NativeRing, Platform, SystemCheck } from './types';

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

/** Laptop app (Tauri). The Rust side owns timing, sound, volume override and power. */
export class DesktopPlatform implements Platform {
  kind = 'desktop' as const;
  name = /Mac OS X|Macintosh/.test(navigator.userAgent) ? 'this Mac' : 'this laptop';
  caps = { background: true, overrideVolume: true, wakeFromSleep: true, hardMode: true, vibrate: false };
  private invoke: Invoke = async () => { throw new Error('Not ready'); };

  async init(onNativeRing: (r: NativeRing) => void): Promise<void> {
    const core = await import('@tauri-apps/api/core');
    const event = await import('@tauri-apps/api/event');
    this.invoke = core.invoke as Invoke;
    await event.listen<NativeRing>('ring', (e) => onNativeRing(e.payload));
    // A ring may already be going (fired before this page finished loading, or after a crash).
    const active = await this.invoke<NativeRing | null>('active_ring');
    if (active) onNativeRing(active);
  }

  setPlan(plan: NativeRing[]): Promise<void> {
    return this.invoke('set_plan', { plan });
  }

  ringStart(r: NativeRing): Promise<void> {
    return this.invoke('ring_start', { ring: r });
  }

  ringQuiet(quiet: boolean): void {
    void this.invoke('ring_quiet', { quiet });
  }

  ringStop(key: string): Promise<void> {
    return this.invoke('ring_stop', { key });
  }

  storeSound(id: string, data: ArrayBuffer): Promise<void> {
    return this.invoke('store_sound', { id, data: Array.from(new Uint8Array(data)) });
  }

  desktop = {
    get: () => this.invoke<DesktopSettings>('get_settings'),
    set: (s: DesktopSettings) => this.invoke<DesktopSettings>('set_settings', { settings: s }),
  };

  checks(): Promise<SystemCheck[]> {
    return this.invoke<SystemCheck[]>('system_checks');
  }

  fixCheck(id: string): Promise<void> {
    return this.invoke('fix_check', { id });
  }
}

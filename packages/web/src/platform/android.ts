import type { NativeRing, Platform, SystemCheck } from './types';
import type { StrictStatus } from '../lib/strict';

interface JaagoAlarmPlugin {
  setPlan(o: { plan: NativeRing[] }): Promise<void>;
  ringStart(o: { ring: NativeRing }): Promise<void>;
  ringQuiet(o: { quiet: boolean }): Promise<void>;
  ringStop(o: { key: string }): Promise<void>;
  activeRing(): Promise<{ ring: NativeRing | null }>;
  storeSound(o: { id: string; base64: string }): Promise<void>;
  checks(): Promise<{ checks: SystemCheck[] }>;
  fixCheck(o: { id: string }): Promise<void>;
  setCloud(o: { server: string; token: string | null }): Promise<void>;
  strictStatus(): Promise<StrictStatus>;
  strictOn(): Promise<void>;
  strictOff(): Promise<void>;
  addListener(ev: 'ring', fn: (r: NativeRing) => void): Promise<unknown>;
}

function plugin(): JaagoAlarmPlugin {
  const cap = (window as any).Capacitor;
  return cap.registerPlugin ? cap.registerPlugin('JaagoAlarm') : cap.Plugins.JaagoAlarm;
}

/** Android app (Capacitor shell + Kotlin alarm engine with AlarmManager and a full-screen ring). */
export class AndroidPlatform implements Platform {
  kind = 'android' as const;
  name = 'this phone';
  caps = { background: true, overrideVolume: true, wakeFromSleep: true, hardMode: false, vibrate: true };
  private p = plugin();

  async init(onNativeRing: (r: NativeRing) => void): Promise<void> {
    await this.p.addListener('ring', onNativeRing);
    const { ring } = await this.p.activeRing();
    if (ring) onNativeRing(ring);
  }
  setPlan(plan: NativeRing[]) { return this.p.setPlan({ plan }); }
  ringStart(ring: NativeRing) { return this.p.ringStart({ ring }); }
  ringQuiet(quiet: boolean) { void this.p.ringQuiet({ quiet }); }
  ringStop(key: string) { return this.p.ringStop({ key }); }
  async storeSound(id: string, data: ArrayBuffer) {
    let s = '';
    const b = new Uint8Array(data);
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    await this.p.storeSound({ id, base64: btoa(s) });
  }
  async checks() { return (await this.p.checks()).checks; }
  fixCheck(id: string) { return this.p.fixCheck({ id }); }
  strict = {
    status: () => this.p.strictStatus(),
    on: () => this.p.strictOn(),
    off: () => this.p.strictOff(),
  };
  /** The native service keeps its own connection so friends can ring the phone with the app closed. */
  setCloud(server: string, token: string | null) { return this.p.setCloud({ server, token }); }
}

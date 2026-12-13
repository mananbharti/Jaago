/** What each shell (browser, laptop app, Android app) can do, behind one interface. */
export interface NativeRing {
  key: string;
  alarmId: string | null;
  eventId: string | null;
  at: number;
  title: string;
  sound: string;
  volume: number;
  rampSeconds: number;
  overrideSystemVolume: boolean;
  vibrate: boolean;
  /** Android only: who rang it, for rings that arrive while the app is closed. */
  from?: string | null;
}

export interface DesktopSettings {
  /** Can't close or quit the app while an alarm rings; it comes back if killed. */
  hardMode: boolean;
  /** Stop the laptop from sleeping when an alarm is due within 12 hours. */
  keepAwake: boolean;
  /** Ask the OS to wake the laptop from sleep for alarms (Windows wake timers / Linux RTC). */
  wakeFromSleep: boolean;
  autostart: boolean;
  /** Linux: keep running with the lid closed while an alarm is due (systemd-inhibit). */
  ignoreLid: boolean;
}

export interface SystemCheck { id: string; title: string; ok: boolean; detail: string; fix?: string }

export interface Caps {
  /** Alarms ring even when the app's window is closed. */
  background: boolean;
  /** Can turn the system volume up and unmute while ringing. */
  overrideVolume: boolean;
  wakeFromSleep: boolean;
  hardMode: boolean;
  vibrate: boolean;
}

export interface Platform {
  kind: 'web' | 'desktop' | 'android';
  /** "this browser", "this laptop", "this phone" */
  name: string;
  caps: Caps;
  /** Called once. `onNativeRing` receives keys of rings fired by the native engine. */
  init(onNativeRing: (r: NativeRing) => void): Promise<void>;
  /** Hand the native engine the absolute times to ring at. No-op on the web. */
  setPlan(plan: NativeRing[]): Promise<void>;
  /** Start ringing sound (and vibration) for a ring JS started (web alarms, remote rings, wake checks). */
  ringStart(r: NativeRing): Promise<void>;
  /** Mute during a mission or snooze; unmute restarts the volume ramp. */
  ringQuiet(quiet: boolean): void;
  ringStop(key: string): Promise<void>;
  /** Keep the copy of an uploaded sound where the native engine can play it. */
  storeSound?(id: string, data: ArrayBuffer): Promise<void>;
  desktop?: { get(): Promise<DesktopSettings>; set(s: DesktopSettings): Promise<DesktopSettings> };
  checks?(): Promise<SystemCheck[]>;
  /** Android only: block uninstalling while an alarm is coming up. */
  strict?: { status(): Promise<import('../lib/strict').StrictStatus>; on(): Promise<void>; off(): Promise<void> };
  fixCheck?(id: string): Promise<void>;
}

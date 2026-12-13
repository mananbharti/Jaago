import type { Alarm, Mission, RingState } from '@jaago/core';
import type { Clock } from './format';

export interface City { name: string; country: string; lat: number; lon: number; tz?: string }

export interface RoutineItem { id: string; text: string }

export interface Settings {
  clock: Clock;
  /** Jaago server URL. '' = the server this page was loaded from. */
  server: string;
  deviceName: string;
  city: City | null;
  quotes: boolean;
  briefing: boolean;
  routine: RoutineItem[];
  bedtime: { enabled: boolean; wakeHHMM: string | null; cycles: number; remindMinutesBefore: number };
  naps: number[];
  onboarded: boolean;
  /** Seconds a person must keep the ring screen open before snooze unlocks (soft anti-snooze). */
  snoozeDelaySeconds: number;
  /** What Jaago calls them in greetings. '' = their account name, if any. */
  callMe: string;
  accent: string;
  theme: 'night' | 'black';
}

export interface SessionInfo { token: string; deviceId: string; userId: string; username: string; displayName: string; tz: string; wakesPausedUntil: number | null }

export type RingSource = 'alarm' | 'link' | 'api' | 'self' | 'test' | 'wakecheck';

/** Everything the ring screen needs, whether the ring came from a local alarm, a friend or an AI. */
export interface RingRequest {
  /** Unique per occurrence: alarmId@fireAt, or ev:eventId. */
  key: string;
  alarmId: string | null;
  eventId: string | null;
  source: RingSource;
  title: string;
  from: string | null;
  scheduledAt: number;
  sound: string;
  volume: number;
  rampSeconds: number;
  overrideSystemVolume: boolean;
  vibrate: boolean;
  missions: Mission[];
  snooze: Alarm['snooze'];
  wakeCheck: Alarm['wakeCheck'];
}

export interface ActiveRing { req: RingRequest; state: RingState; firstRangAt: number; missionStartedAt: number | null; missionMs: number }

export interface RingLog {
  key: string;
  alarmId: string | null;
  label: string;
  source: RingSource;
  from: string | null;
  scheduledAt: number;
  rangAt: number;
  endedAt: number;
  outcome: 'dismissed' | 'missed' | 'cancelled';
  snoozes: number;
  missionMs: number;
  wakeCheck: 'passed' | 'failed' | null;
}

export interface Toast { id: number; text: string; tone?: 'bad'; action?: { label: string; run: () => void }; ms?: number }

export interface PendingWakeCheck { key: string; at: number; req: RingRequest; asking: boolean; askedAt: number | null }

import type { Alarm } from './schema.js';

/** Longest silence after the person last made progress on a mission. */
export const SOLVE_PAUSE_MS = 30_000;
/** An alarm stops by itself after this long and is logged as missed. */
export const MAX_RING_MS = 30 * 60_000;
/** Time to answer the wake-up check before the alarm rings again. */
export const WAKE_CHECK_ANSWER_MS = 60_000;

export type RingPhase = 'ringing' | 'solving' | 'snoozed' | 'dismissed' | 'missed';

export interface RingState {
  alarmId: string;
  phase: RingPhase;
  snoozesUsed: number;
  /** Missions finished in this ringing (resets after a snooze). */
  missionsDone: number;
  /** Sound is silent until this time (solving or snoozed). */
  quietUntil: number | null;
  /** When the current audible stretch began; drives the volume ramp. */
  startedAt: number;
  /** Start of the whole ringing session (auto-stop safety); resets after a snooze. */
  sessionStartedAt: number;
}

export type RingAlarm = Pick<Alarm, 'id' | 'snooze' | 'missions'>;

export function startRing(a: RingAlarm, now: number, snoozesUsed = 0): RingState {
  return { alarmId: a.id, phase: 'ringing', snoozesUsed, missionsDone: 0, quietUntil: null, startedAt: now, sessionStartedAt: now };
}

export function snoozesLeft(a: RingAlarm, s: RingState): number {
  if (!a.snooze.enabled) return 0;
  return Math.max(0, a.snooze.maxCount - s.snoozesUsed);
}

export function canSnooze(a: RingAlarm, s: RingState): boolean {
  return (s.phase === 'ringing' || s.phase === 'solving') && snoozesLeft(a, s) > 0;
}

/** Snooze length for the next snooze, honouring anti-snooze shrinking. */
export function snoozeMinutes(a: RingAlarm, snoozesUsed: number): number {
  if (!a.snooze.shrink) return a.snooze.minutes;
  return Math.max(1, Math.floor(a.snooze.minutes / 2 ** snoozesUsed));
}

export function snooze(a: RingAlarm, s: RingState, now: number): RingState {
  if (!canSnooze(a, s)) throw new Error('No snoozes left');
  return { ...s, phase: 'snoozed', snoozesUsed: s.snoozesUsed + 1, missionsDone: 0, quietUntil: now + snoozeMinutes(a, s.snoozesUsed) * 60_000 };
}

/** Person made progress on a mission: keep the sound quiet for a short while. */
export function progress(s: RingState, now: number): RingState {
  if (s.phase !== 'ringing' && s.phase !== 'solving') return s;
  return { ...s, phase: 'solving', quietUntil: now + SOLVE_PAUSE_MS };
}

export function missionsLeft(a: RingAlarm, s: RingState): number {
  return Math.max(0, a.missions.length - s.missionsDone);
}

/** One whole mission finished. Phase becomes dismissed after the last one. */
export function missionDone(a: RingAlarm, s: RingState, now: number): RingState {
  if (s.phase === 'dismissed' || s.phase === 'missed' || s.phase === 'snoozed') return s;
  const missionsDone = s.missionsDone + 1;
  if (missionsDone >= a.missions.length) return { ...s, missionsDone, phase: 'dismissed', quietUntil: null };
  return { ...s, missionsDone, phase: 'solving', quietUntil: now + SOLVE_PAUSE_MS };
}

export function dismiss(a: RingAlarm, s: RingState): RingState {
  if (missionsLeft(a, s) > 0) throw new Error('Finish the mission to dismiss');
  return { ...s, phase: 'dismissed', quietUntil: null };
}

/** Advance time: quiet periods end, snoozes come back, very long sessions stop. */
export function tick(s: RingState, now: number): RingState {
  if (s.phase === 'dismissed' || s.phase === 'missed') return s;
  if (s.phase === 'snoozed') {
    if (s.quietUntil !== null && now >= s.quietUntil) return { ...s, phase: 'ringing', quietUntil: null, startedAt: now, sessionStartedAt: now };
    return s;
  }
  if (now - s.sessionStartedAt >= MAX_RING_MS) return { ...s, phase: 'missed', quietUntil: null };
  if (s.quietUntil !== null && now >= s.quietUntil) return { ...s, phase: 'ringing', quietUntil: null, startedAt: now };
  return s;
}

export function isAudible(s: RingState, now: number): boolean {
  if (s.phase === 'dismissed' || s.phase === 'missed' || s.phase === 'snoozed') return false;
  return s.quietUntil === null || now >= s.quietUntil;
}

/** Volume (0..1) at `now`, ramping from 20% to `target` over `rampSeconds`. */
export function rampedVolume(target: number, rampSeconds: number, startedAt: number, now: number): number {
  if (rampSeconds <= 0) return target;
  const f = Math.min(1, Math.max(0, (now - startedAt) / (rampSeconds * 1000)));
  return Math.min(target, 0.2 * target + f * 0.8 * target);
}

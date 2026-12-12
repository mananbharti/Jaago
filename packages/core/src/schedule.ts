import { DateTime } from 'luxon';
import type { Alarm } from './schema.js';

export function parseHHMM(s: string): [number, number] {
  const [h, m] = s.split(':').map((x) => parseInt(x, 10));
  return [h ?? 0, m ?? 0];
}

/** 0 = Sunday … 6 = Saturday, for a luxon DateTime. */
export function weekday0(d: DateTime): number {
  return d.weekday % 7;
}

/**
 * Next time (ms epoch) the alarm rings strictly after `nowMs`, or null.
 * Local times that do not exist (DST gap) move forward by the gap; ambiguous
 * times (DST overlap) use the earlier instant. The Rust and Kotlin engines
 * implement the same rule and are checked against `test/vectors.json`.
 */
export function nextFire(a: Pick<Alarm, 'enabled' | 'deleted' | 'time' | 'tz' | 'repeat' | 'date' | 'skipDate'>, nowMs: number): number | null {
  if (!a.enabled || a.deleted) return null;
  const [h, m] = parseHHMM(a.time);
  if (a.repeat.length === 0 && a.date) {
    const t = DateTime.fromISO(a.date, { zone: a.tz }).set({ hour: h, minute: m, second: 0, millisecond: 0 });
    return t.toMillis() > nowMs ? t.toMillis() : null;
  }
  const start = DateTime.fromMillis(nowMs, { zone: a.tz }).startOf('day');
  for (let i = 0; i <= 8; i++) {
    const day = start.plus({ days: i });
    if (a.repeat.length > 0 && !a.repeat.includes(weekday0(day))) continue;
    if (a.skipDate && day.toISODate() === a.skipDate) continue;
    const cand = day.set({ hour: h, minute: m, second: 0, millisecond: 0 });
    if (cand.toMillis() > nowMs) return cand.toMillis();
  }
  return null;
}

/** The occurrence to skip if the user taps "Skip next". */
export function nextOccurrenceDate(a: Alarm, nowMs: number): string | null {
  const t = nextFire({ ...a, skipDate: null }, nowMs);
  return t === null ? null : DateTime.fromMillis(t, { zone: a.tz }).toISODate();
}

export interface Upcoming { alarm: Alarm; at: number }

export function upcoming(alarms: Alarm[], nowMs: number): Upcoming[] {
  const out: Upcoming[] = [];
  for (const alarm of alarms) {
    const at = nextFire(alarm, nowMs);
    if (at !== null) out.push({ alarm, at });
  }
  return out.sort((x, y) => x.at - y.at);
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function describeRepeat(repeat: number[], date: string | null = null): string {
  if (repeat.length === 0) return date ? `Once on ${DateTime.fromISO(date).toFormat('d LLL yyyy')}` : 'Once';
  if (repeat.length === 7) return 'Every day';
  const key = repeat.join(',');
  if (key === '1,2,3,4,5') return 'Weekdays';
  if (key === '0,6') return 'Weekends';
  return repeat.map((d) => DAY_SHORT[d]).join(', ');
}

export function formatCountdown(ms: number): string {
  if (ms < 0) ms = 0;
  const totalMin = Math.round(ms / 60000);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (totalMin === 0) return 'less than a minute';
  return `${m}m`;
}

/** Sleep-cycle helper: bedtimes that let you wake at the end of a 90-minute cycle. */
export function bedtimesFor(wakeAtMs: number, fallAsleepMinutes = 15, cycles = [6, 5, 4]): { cycles: number; bedtime: number; sleepHours: number }[] {
  return cycles.map((c) => ({
    cycles: c,
    bedtime: wakeAtMs - (c * 90 + fallAsleepMinutes) * 60000,
    sleepHours: (c * 90) / 60,
  }));
}

export function wakeTimesFor(bedAtMs: number, fallAsleepMinutes = 15, cycles = [4, 5, 6]): { cycles: number; wakeAt: number; sleepHours: number }[] {
  return cycles.map((c) => ({
    cycles: c,
    wakeAt: bedAtMs + (c * 90 + fallAsleepMinutes) * 60000,
    sleepHours: (c * 90) / 60,
  }));
}

import { DateTime } from 'luxon';
import type { RingLog } from './types';

export type DayState = 'ontime' | 'snoozed' | 'missed';
export interface DayResult { date: string; state: DayState; snoozes: number; upAt: number | null }
export interface WakeStats {
  /** Mornings with a real alarm in the window. */
  mornings: number;
  onTime: number;
  snoozed: number;
  missed: number;
  /** Share of mornings up with no snooze and no failed wake-up check, 0 to 1. */
  onTimeRate: number;
  snoozesPerMorning: number;
  /** Median time from first ring to stopping it, for dismissed alarms. */
  medianToStopMs: number | null;
  streak: number;
  bestStreak: number;
  /** Oldest first, one entry per calendar day in the strip, null where no alarm rang. */
  strip: (DayResult | null)[];
}

const real = (h: RingLog) => h.source !== 'test' && !h.key.startsWith('check:');

/** One result per day: a miss or failed check spoils the day; otherwise any snooze makes it a snoozed day. */
export function dayResults(history: RingLog[]): Map<string, DayResult> {
  const out = new Map<string, DayResult>();
  for (const h of history) {
    if (!real(h)) continue;
    const date = DateTime.fromMillis(h.rangAt).toISODate()!;
    const d = out.get(date) ?? { date, state: 'ontime' as DayState, snoozes: 0, upAt: null, any: false, bad: false };
    const r = d as DayResult & { any?: boolean; bad?: boolean };
    r.snoozes += h.snoozes;
    if (h.outcome === 'missed' || h.wakeCheck === 'failed') r.bad = true;
    if (h.outcome === 'dismissed') { r.any = true; r.upAt = r.upAt === null ? h.endedAt : Math.min(r.upAt, h.endedAt); }
    out.set(date, r);
  }
  for (const r of out.values() as Iterable<DayResult & { any?: boolean; bad?: boolean }>) {
    r.state = r.bad || !r.any ? 'missed' : r.snoozes > 0 ? 'snoozed' : 'ontime';
    delete r.any; delete r.bad;
  }
  return out;
}

/** Days in a row, ending today (or yesterday if today has no alarm yet), that weren't missed. */
export function wakeStreak(history: RingLog[], now = Date.now()): number {
  const days = dayResults(history);
  let d = DateTime.fromMillis(now).startOf('day');
  if (!days.has(d.toISODate()!)) d = d.minus({ days: 1 });
  let n = 0;
  for (;;) {
    const r = days.get(d.toISODate()!);
    if (!r || r.state === 'missed') return n;
    n++; d = d.minus({ days: 1 });
  }
}

export function wakeStats(history: RingLog[], now = Date.now(), windowDays = 30, stripDays = 14): WakeStats {
  const days = dayResults(history);
  const today = DateTime.fromMillis(now).startOf('day');
  const from = today.minus({ days: windowDays - 1 }).toISODate()!;
  const inWindow = [...days.values()].filter((d) => d.date >= from);
  const count = (s: DayState) => inWindow.filter((d) => d.state === s).length;
  const toStop = history.filter((h) => real(h) && h.outcome === 'dismissed' && h.rangAt >= today.minus({ days: windowDays - 1 }).toMillis())
    .map((h) => Math.max(0, h.endedAt - h.rangAt)).sort((a, b) => a - b);
  const median = toStop.length ? (toStop.length % 2 ? toStop[(toStop.length - 1) / 2]! : (toStop[toStop.length / 2 - 1]! + toStop[toStop.length / 2]!) / 2) : null;

  let best = 0, run = 0, prev: DateTime | null = null;
  for (const d of [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const t = DateTime.fromISO(d.date);
    if (d.state === 'missed') run = 0;
    else run = prev && Math.round(t.diff(prev, 'days').days) === 1 && run > 0 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  const strip = Array.from({ length: stripDays }, (_, i) => days.get(today.minus({ days: stripDays - 1 - i }).toISODate()!) ?? null);
  const mornings = inWindow.length;
  return {
    mornings, onTime: count('ontime'), snoozed: count('snoozed'), missed: count('missed'),
    onTimeRate: mornings ? count('ontime') / mornings : 0,
    snoozesPerMorning: mornings ? inWindow.reduce((s, d) => s + d.snoozes, 0) / mornings : 0,
    medianToStopMs: median, streak: wakeStreak(history, now), bestStreak: best, strip,
  };
}

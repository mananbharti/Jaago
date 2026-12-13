import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';
import { dayResults, wakeStats, wakeStreak } from '../src/lib/stats';
import type { RingLog } from '../src/lib/types';

const now = DateTime.fromISO('2026-12-13T09:00:00').toMillis();
const at = (daysAgo: number, hh = 7) => DateTime.fromMillis(now).startOf('day').minus({ days: daysAgo }).set({ hour: hh }).toMillis();
function log(daysAgo: number, o: Partial<RingLog> = {}): RingLog {
  const rangAt = at(daysAgo);
  return { key: `a@${rangAt}`, alarmId: 'a', label: '', source: 'alarm', from: null, scheduledAt: rangAt, rangAt, endedAt: rangAt + 90_000, outcome: 'dismissed', snoozes: 0, missionMs: 60_000, wakeCheck: null, ...o };
}

describe('wake-up stats', () => {
  it('sorts each morning into on time, snoozed or missed', () => {
    const d = dayResults([log(0), log(1, { snoozes: 2 }), log(2, { outcome: 'missed' }), log(3, { wakeCheck: 'failed' }), log(4, { source: 'test', outcome: 'missed' })]);
    expect([...d.values()].map((x) => x.state).sort()).toEqual(['missed', 'missed', 'ontime', 'snoozed']);
  });
  it('one missed alarm spoils the day even if another was stopped', () => {
    const d = dayResults([log(0), { ...log(0, { outcome: 'missed' }), key: 'b' }]);
    expect(d.get(DateTime.fromMillis(now).toISODate()!)!.state).toBe('missed');
  });
  it('counts the streak from today, or yesterday if today has not rung yet', () => {
    expect(wakeStreak([log(0), log(1), log(2, { snoozes: 1 }), log(3, { outcome: 'missed' }), log(4)], now)).toBe(3);
    expect(wakeStreak([log(1), log(2)], now)).toBe(2);
    expect(wakeStreak([log(2)], now)).toBe(0);
    expect(wakeStreak([], now)).toBe(0);
  });
  it('sums up the last 30 days', () => {
    const h = [log(0), log(1, { snoozes: 2, endedAt: at(1) + 600_000 }), log(2, { outcome: 'missed' }), log(3), log(4), log(5), log(40)];
    const s = wakeStats(h, now);
    expect(s.mornings).toBe(6);
    expect(s.onTime).toBe(4);
    expect(s.snoozed).toBe(1);
    expect(s.missed).toBe(1);
    expect(s.onTimeRate).toBeCloseTo(4 / 6);
    expect(s.snoozesPerMorning).toBeCloseTo(2 / 6);
    expect(s.medianToStopMs).toBe(90_000);
    expect(s.streak).toBe(2);
    expect(s.bestStreak).toBe(3);
    expect(s.strip).toHaveLength(14);
    expect(s.strip[13]!.state).toBe('ontime');
    expect(s.strip[11]!.state).toBe('missed');
    expect(s.strip[0]).toBeNull();
  });
  it('has nothing to say before the first alarm', () => {
    const s = wakeStats([], now);
    expect(s.mornings).toBe(0);
    expect(s.onTimeRate).toBe(0);
    expect(s.medianToStopMs).toBeNull();
  });
});

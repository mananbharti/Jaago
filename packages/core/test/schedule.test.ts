import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';
import { makeAlarm, planOccurrences, nextFire, upcoming, describeRepeat, formatCountdown, nextOccurrenceDate, patchAlarm, bedtimesFor } from '../src/index.js';

const at = (iso: string, zone: string) => DateTime.fromISO(iso, { zone }).toMillis();
const fmt = (ms: number | null, zone: string) => (ms === null ? null : DateTime.fromMillis(ms, { zone }).toFormat("yyyy-LL-dd'T'HH:mm ZZ"));

describe('nextFire', () => {
  it('rings once later today', () => {
    const a = makeAlarm({ time: '07:30', tz: 'Asia/Kolkata' });
    expect(fmt(nextFire(a, at('2026-12-12T06:00', 'Asia/Kolkata')), 'Asia/Kolkata')).toBe('2026-12-12T07:30 +05:30');
  });
  it('moves to tomorrow when the time has passed', () => {
    const a = makeAlarm({ time: '07:30', tz: 'Asia/Kolkata' });
    expect(fmt(nextFire(a, at('2026-12-12T07:30', 'Asia/Kolkata')), 'Asia/Kolkata')).toBe('2026-12-13T07:30 +05:30');
  });
  it('honours weekdays (0 = Sunday)', () => {
    const a = makeAlarm({ time: '06:00', tz: 'Asia/Kolkata', repeat: [1, 2, 3, 4, 5] });
    // 2026-12-12 is a Saturday
    expect(fmt(nextFire(a, at('2026-12-12T05:00', 'Asia/Kolkata')), 'Asia/Kolkata')).toBe('2026-12-14T06:00 +05:30');
  });
  it('skips the skipped date only', () => {
    const a = makeAlarm({ time: '06:00', tz: 'Asia/Kolkata', repeat: [0, 1, 2, 3, 4, 5, 6], skipDate: '2026-12-13' });
    expect(fmt(nextFire(a, at('2026-12-12T07:00', 'Asia/Kolkata')), 'Asia/Kolkata')).toBe('2026-12-14T06:00 +05:30');
  });
  it('one-time date in the past returns null', () => {
    const a = makeAlarm({ time: '06:00', tz: 'Asia/Kolkata', date: '2026-12-01' });
    expect(nextFire(a, at('2026-12-12T07:00', 'Asia/Kolkata'))).toBeNull();
  });
  it('disabled and deleted alarms never ring', () => {
    const a = makeAlarm({ time: '06:00', tz: 'Asia/Kolkata', enabled: false });
    expect(nextFire(a, 0)).toBeNull();
  });
  it('moves a time inside a DST gap forward', () => {
    const a = makeAlarm({ time: '02:30', tz: 'America/New_York', date: '2026-03-08' });
    expect(fmt(nextFire(a, at('2026-03-07T12:00', 'America/New_York')), 'America/New_York')).toBe('2026-03-08T03:30 -04:00');
  });
  it('uses the earlier instant in a DST overlap', () => {
    const a = makeAlarm({ time: '01:30', tz: 'America/New_York', date: '2026-11-01' });
    expect(fmt(nextFire(a, at('2026-10-31T12:00', 'America/New_York')), 'America/New_York')).toBe('2026-11-01T01:30 -04:00');
  });
});

describe('helpers', () => {
  it('sorts upcoming alarms', () => {
    const now = at('2026-12-12T05:00', 'Asia/Kolkata');
    const a = makeAlarm({ time: '07:00', tz: 'Asia/Kolkata' });
    const b = makeAlarm({ time: '06:00', tz: 'Asia/Kolkata' });
    expect(upcoming([a, b], now).map((u) => u.alarm.id)).toEqual([b.id, a.id]);
  });
  it('describes repeats', () => {
    expect(describeRepeat([1, 2, 3, 4, 5])).toBe('Weekdays');
    expect(describeRepeat([0, 6])).toBe('Weekends');
    expect(describeRepeat([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(describeRepeat([1, 3])).toBe('Mon, Wed');
    expect(describeRepeat([])).toBe('Once');
  });
  it('formats countdowns', () => {
    expect(formatCountdown(90 * 60000)).toBe('1h 30m');
    expect(formatCountdown(26 * 3600000)).toBe('1d 2h');
    expect(formatCountdown(10_000)).toBe('less than a minute');
  });
  it('finds the occurrence to skip', () => {
    const a = makeAlarm({ time: '06:00', tz: 'Asia/Kolkata', repeat: [1] });
    expect(nextOccurrenceDate(a, at('2026-12-12T07:00', 'Asia/Kolkata'))).toBe('2026-12-14');
  });
  it('patch validates and bumps updatedAt', () => {
    const a = makeAlarm({ time: '06:00', tz: 'Asia/Kolkata' }, { now: 1000 });
    const b = patchAlarm(a, { time: '06:15' }, 500);
    expect(b.time).toBe('06:15');
    expect(b.updatedAt).toBe(1001);
    expect(() => patchAlarm(a, { time: '25:00' })).toThrow();
    expect(() => patchAlarm(a, { id: 'x' } as never)).toThrow();
  });
  it('dedupes and sorts repeat days', () => {
    expect(makeAlarm({ time: '06:00', tz: 'UTC', repeat: [5, 1, 1] }).repeat).toEqual([1, 5]);
  });
  it('rejects unknown time zones and missions without a target', () => {
    expect(() => makeAlarm({ time: '06:00', tz: 'Mars/Base' })).toThrow();
    expect(() => makeAlarm({ time: '06:00', tz: 'UTC', missions: [{ type: 'qr' }] })).toThrow();
    expect(() => makeAlarm({ time: '06:00', tz: 'UTC', missions: [{ type: 'steps', amount: 900 }] })).toThrow();
  });
  it('sleep-cycle bedtimes', () => {
    const wake = at('2026-12-13T07:00', 'Asia/Kolkata');
    const [six] = bedtimesFor(wake);
    expect(fmt(six!.bedtime, 'Asia/Kolkata')).toBe('2026-12-12T21:45 +05:30');
  });
});

describe('planOccurrences', () => {
  const now = at('2026-12-12T05:00', 'Asia/Kolkata'); // Saturday
  it('lists the next three occurrences of a repeating alarm in order', () => {
    const a = makeAlarm({ time: '06:00', tz: 'Asia/Kolkata', repeat: [1, 3, 5] }, { id: 'r1' });
    const p = planOccurrences([a], now);
    expect(p.map((x) => fmt(x.at, 'Asia/Kolkata'))).toEqual(['2026-12-14T06:00 +05:30', '2026-12-16T06:00 +05:30', '2026-12-18T06:00 +05:30']);
    expect(p[0]!.key).toBe(`r1@${p[0]!.at}`);
  });
  it('gives a one-time alarm a single entry and skips disabled ones', () => {
    const once = makeAlarm({ time: '05:30', tz: 'Asia/Kolkata' }, { id: 'o1' });
    const off = makeAlarm({ time: '05:30', tz: 'Asia/Kolkata', enabled: false }, { id: 'off' });
    const p = planOccurrences([once, off], now);
    expect(p).toHaveLength(1);
    expect(fmt(p[0]!.at, 'Asia/Kolkata')).toBe('2026-12-12T05:30 +05:30');
  });
  it('sorts several alarms by time', () => {
    const a = makeAlarm({ time: '09:00', tz: 'Asia/Kolkata', repeat: [0, 1, 2, 3, 4, 5, 6] }, { id: 'a' });
    const b = makeAlarm({ time: '07:00', tz: 'Asia/Kolkata', repeat: [0, 1, 2, 3, 4, 5, 6] }, { id: 'b' });
    const p = planOccurrences([a, b], now, 2);
    expect(p.map((x) => x.alarmId)).toEqual(['b', 'a', 'b', 'a']);
  });
});

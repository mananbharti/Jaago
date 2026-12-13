import { describe, it, expect, vi } from 'vitest';
import { DateTime } from 'luxon';
import { setup } from './helpers.js';
import { alarmDueSoon, startKeepAwake } from '../src/keepawake.js';

const ist = (iso: string) => DateTime.fromISO(iso, { zone: 'Asia/Kolkata' }).toMillis();

describe('keep awake on a free host', () => {
  it('stays awake only while an alarm is due within 12 hours', async () => {
    const s = await setup(ist('2026-12-13T10:00'));
    const a = await s.register('manan');
    expect(alarmDueSoon(s.db, s.now())).toBe(false);
    await s.call('POST', '/v1/alarms', { time: '13:30', tz: 'Asia/Kolkata', date: '2026-12-13', label: 'Lunch' }, a.token);
    expect(alarmDueSoon(s.db, s.now())).toBe(true);
    // Long after it rang and nothing else is set: free to sleep.
    expect(alarmDueSoon(s.db, ist('2026-12-14T09:00'))).toBe(false);
  });

  it('pings its own health address on schedule, and not when nothing is due', async () => {
    const s = await setup(ist('2026-12-13T10:00'));
    const a = await s.register('manan');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const pings: string[] = [];
      const stop = startKeepAwake(s.db, 'https://jaago.example', { everyMs: 1000, now: s.now, fetch: (async (u: string) => { pings.push(u); return new Response('{}'); }) as any });
      vi.advanceTimersByTime(3000);
      expect(pings).toHaveLength(0);
      await s.call('POST', '/v1/alarms', { time: '13:30', tz: 'Asia/Kolkata', date: '2026-12-13' }, a.token);
      vi.advanceTimersByTime(2000);
      expect(pings).toEqual(['https://jaago.example/v1/health', 'https://jaago.example/v1/health']);
      stop();
    } finally { vi.useRealTimers(); }
  });
});

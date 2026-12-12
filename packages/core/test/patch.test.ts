import { describe, expect, it } from 'vitest';
import { makeAlarm, patchAlarm } from '../src/index.js';

describe('patchAlarm', () => {
  it('changes only the fields sent and keeps the rest', () => {
    const a = makeAlarm({ time: '06:30', tz: 'Asia/Kolkata', label: 'Gym', sound: 'rooster', repeat: [1, 3, 5], snooze: { enabled: true, minutes: 9, maxCount: 2, shrink: true } }, { now: 1000 });
    const b = patchAlarm(a, { enabled: false }, 2000);
    expect(b.enabled).toBe(false);
    expect(b.label).toBe('Gym');
    expect(b.sound).toBe('rooster');
    expect(b.repeat).toEqual([1, 3, 5]);
    expect(b.snooze.minutes).toBe(9);
    expect(b.missions).toEqual(a.missions);
  });

  it('fills defaults inside a nested object that is sent whole', () => {
    const a = makeAlarm({ time: '07:00', tz: 'UTC' }, { now: 1000 });
    const b = patchAlarm(a, { snooze: { minutes: 3 } as never }, 2000);
    expect(b.snooze).toEqual({ enabled: true, minutes: 3, maxCount: 3, shrink: false });
  });
});

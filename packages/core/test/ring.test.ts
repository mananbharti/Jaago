import { describe, it, expect } from 'vitest';
import { makeAlarm, startRing, snooze, canSnooze, snoozesLeft, progress, missionDone, dismiss, tick, isAudible, rampedVolume, snoozeMinutes, MAX_RING_MS, SOLVE_PAUSE_MS } from '../src/index.js';

const a = makeAlarm({ time: '06:00', tz: 'UTC', snooze: { maxCount: 2, minutes: 8 }, missions: [{ type: 'math' }, { type: 'typing' }] });

describe('ringing session', () => {
  it('limits snoozes and rings again after a snooze', () => {
    let s = startRing(a, 0);
    s = snooze(a, s, 0);
    expect(isAudible(s, 1000)).toBe(false);
    s = tick(s, 8 * 60_000);
    expect(s.phase).toBe('ringing');
    s = snooze(a, s, 8 * 60_000);
    s = tick(s, 16 * 60_000);
    expect(snoozesLeft(a, s)).toBe(0);
    expect(canSnooze(a, s)).toBe(false);
    expect(() => snooze(a, s, 0)).toThrow();
  });
  it('anti-snooze halves each snooze down to 1 minute', () => {
    const b = { ...a, snooze: { ...a.snooze, shrink: true, minutes: 8 } };
    expect([0, 1, 2, 3, 4].map((n) => snoozeMinutes(b, n))).toEqual([8, 4, 2, 1, 1]);
  });
  it('needs every mission before dismissing; progress quiets the sound briefly', () => {
    let s = startRing(a, 0);
    expect(() => dismiss(a, s)).toThrow();
    s = progress(s, 1000);
    expect(isAudible(s, 1000 + SOLVE_PAUSE_MS - 1)).toBe(false);
    s = tick(s, 1000 + SOLVE_PAUSE_MS);
    expect(isAudible(s, 1000 + SOLVE_PAUSE_MS)).toBe(true);
    s = missionDone(a, s, 40_000);
    expect(s.phase).toBe('solving');
    s = missionDone(a, s, 50_000);
    expect(s.phase).toBe('dismissed');
  });
  it('snoozing resets mission progress', () => {
    let s = missionDone(a, startRing(a, 0), 1);
    s = snooze(a, s, 2);
    expect(s.missionsDone).toBe(0);
  });
  it('stops by itself after the safety limit', () => {
    const s = tick(startRing(a, 0), MAX_RING_MS);
    expect(s.phase).toBe('missed');
  });
  it('ramps volume from 20%', () => {
    expect(rampedVolume(1, 20, 0, 0)).toBeCloseTo(0.2);
    expect(rampedVolume(1, 20, 0, 10_000)).toBeCloseTo(0.6);
    expect(rampedVolume(0.5, 20, 0, 60_000)).toBeCloseTo(0.5);
    expect(rampedVolume(0.8, 0, 0, 0)).toBe(0.8);
  });
});

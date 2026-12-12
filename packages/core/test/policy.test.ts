import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';
import { evaluateWakeRequest, inWindow, WakeLinkPolicySchema, mergeAlarms, makeAlarm, pruneTombstones, type WakeLinkState, type WakeHistoryItem } from '../src/index.js';

const tz = 'Asia/Kolkata';
const t = (iso: string) => DateTime.fromISO(iso, { zone: tz }).toMillis();
const link = (over: Partial<Parameters<typeof WakeLinkPolicySchema.parse>[0]> = {}, state: Partial<WakeLinkState> = {}): WakeLinkState => ({
  policy: WakeLinkPolicySchema.parse({ label: 'Hostel', tz, windowStart: '05:00', windowEnd: '10:00', maxPerDay: 2, cooldownMinutes: 10, ...over }),
  revoked: false, ownerPausedUntil: null, pinHash: null, ...state,
});
const req = (o: Partial<Parameters<typeof evaluateWakeRequest>[1]> = {}) => ({ kind: 'ring_now' as const, name: 'Aaditya', pinOk: true, ...o });

describe('wake window', () => {
  it('handles plain and overnight windows', () => {
    expect(inWindow(6 * 60, '05:00', '10:00')).toBe(true);
    expect(inWindow(10 * 60, '05:00', '10:00')).toBe(false);
    expect(inWindow(23 * 60, '22:00', '02:00')).toBe(true);
    expect(inWindow(60, '22:00', '02:00')).toBe(true);
    expect(inWindow(3 * 60, '22:00', '02:00')).toBe(false);
    expect(inWindow(0, '00:00', '00:00')).toBe(true);
  });
});

describe('evaluateWakeRequest', () => {
  it('allows ringing now inside the window', () => {
    expect(evaluateWakeRequest(link(), req(), [], t('2026-12-13T06:00'))).toEqual({ ok: true, fireAt: t('2026-12-13T06:00') });
  });
  it('refuses outside the window, after revoke, expiry, pause and a bad PIN', () => {
    expect(evaluateWakeRequest(link(), req(), [], t('2026-12-13T03:00'))).toMatchObject({ ok: false, code: 'outside_window' });
    expect(evaluateWakeRequest(link({}, { revoked: true }), req(), [], t('2026-12-13T06:00'))).toMatchObject({ code: 'revoked' });
    expect(evaluateWakeRequest(link({ expiresAt: t('2026-12-13T05:00') }), req(), [], t('2026-12-13T06:00'))).toMatchObject({ code: 'expired' });
    expect(evaluateWakeRequest(link({}, { ownerPausedUntil: t('2026-12-13T07:00') }), req(), [], t('2026-12-13T06:00'))).toMatchObject({ code: 'paused' });
    expect(evaluateWakeRequest(link({}, { pinHash: 'x' }), req({ pinOk: false }), [], t('2026-12-13T06:00'))).toMatchObject({ code: 'pin' });
    expect(evaluateWakeRequest(link(), req({ name: '  ' }), [], t('2026-12-13T06:00'))).toMatchObject({ code: 'name' });
  });
  it('enforces cooldown and the daily limit, not counting cancelled wakes', () => {
    const now = t('2026-12-13T07:00');
    const h = (mins: number, status: WakeHistoryItem['status'] = 'rung'): WakeHistoryItem => ({ createdAt: now - mins * 60000, kind: 'ring_now', fireAt: now - mins * 60000, status });
    expect(evaluateWakeRequest(link(), req(), [h(5)], now)).toMatchObject({ code: 'cooldown' });
    expect(evaluateWakeRequest(link(), req(), [h(30), h(60)], now)).toMatchObject({ code: 'daily_limit' });
    expect(evaluateWakeRequest(link(), req(), [h(30, 'cancelled'), h(60)], now)).toMatchObject({ ok: true });
    // yesterday's wakes don't count
    expect(evaluateWakeRequest(link(), req(), [h(60 * 20), h(60 * 21)], now)).toMatchObject({ ok: true });
  });
  it('schedules only inside the window, between 1 minute and 24 hours ahead, one at a time', () => {
    const now = t('2026-12-12T23:00');
    expect(evaluateWakeRequest(link(), req({ kind: 'schedule', fireAt: t('2026-12-13T06:30') }), [], now)).toMatchObject({ ok: true });
    expect(evaluateWakeRequest(link(), req({ kind: 'schedule', fireAt: t('2026-12-13T11:00') }), [], now)).toMatchObject({ code: 'outside_window' });
    expect(evaluateWakeRequest(link(), req({ kind: 'schedule', fireAt: now + 10_000 }), [], now)).toMatchObject({ code: 'too_soon' });
    expect(evaluateWakeRequest(link(), req({ kind: 'schedule', fireAt: t('2026-12-14T06:00') }), [], now)).toMatchObject({ code: 'too_far' });
    const pending: WakeHistoryItem = { createdAt: now - 3600_000, kind: 'schedule', fireAt: t('2026-12-13T06:00'), status: 'pending' };
    expect(evaluateWakeRequest(link({ cooldownMinutes: 0 }), req({ kind: 'schedule', fireAt: t('2026-12-13T07:00') }), [pending], now)).toMatchObject({ code: 'already_scheduled' });
  });
  it('respects which actions the owner allowed', () => {
    expect(evaluateWakeRequest(link({ allowRingNow: false }), req(), [], t('2026-12-13T06:00'))).toMatchObject({ code: 'not_allowed' });
    expect(() => WakeLinkPolicySchema.parse({ label: 'x', tz, allowRingNow: false, allowSchedule: false })).toThrow();
  });
});

describe('sync', () => {
  it('last writer wins, tombstones included', () => {
    const a = makeAlarm({ time: '06:00', tz }, { id: 'a', now: 10 });
    const aNew = { ...a, time: '06:30', updatedAt: 20 };
    const b = makeAlarm({ time: '07:00', tz }, { id: 'b', now: 10 });
    const bDel = { ...b, deleted: true, updatedAt: 30 };
    const c = makeAlarm({ time: '08:00', tz }, { id: 'c', now: 5 });
    const r = mergeAlarms([aNew, b, c], [a, bDel]);
    expect(r.toPush.map((x) => x.id).sort()).toEqual(['a', 'c']);
    expect(r.merged.find((x) => x.id === 'a')!.time).toBe('06:30');
    expect(r.merged.find((x) => x.id === 'b')!.deleted).toBe(true);
    expect(r.updatedLocally).toEqual(['b']);
    expect(pruneTombstones(r.merged, 31 * 24 * 3600_000 + 40).map((x) => x.id).sort()).toEqual(['a', 'c']);
  });
});

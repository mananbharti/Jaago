import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';
import { makeAlarm } from '@jaago/core';
import { setup } from './helpers.js';
import { schedulerTick } from '../src/scheduler.js';

const IST = 'Asia/Kolkata';
const ist = (iso: string) => DateTime.fromISO(iso, { zone: IST }).toMillis();

describe('accounts', () => {
  it('registers, logs in, rejects bad passwords and duplicate names', async () => {
    const s = await setup();
    const a = await s.register('manan');
    expect(a.token).toMatch(/^jgs_/);
    expect((await s.call('POST', '/v1/auth/register', { username: 'MANAN', password: 'whatever123' })).status).toBe(409);
    expect((await s.call('POST', '/v1/auth/login', { username: 'manan', password: 'nope-nope-nope' })).status).toBe(401);
    const l = await s.call('POST', '/v1/auth/login', { username: 'manan', password: 'correct horse battery', deviceName: 'Phone', deviceKind: 'web' });
    expect(l.status).toBe(200);
    expect((await s.call('GET', '/v1/me', undefined, l.body.token)).body.username).toBe('manan');
    expect((await s.call('GET', '/v1/me')).status).toBe(401);
    expect((await s.call('POST', '/v1/auth/register', { username: 'x', password: 'short' })).status).toBe(400);
  });

  it('pairs a second device with a one-time code', async () => {
    const s = await setup();
    const a = await s.register('manan');
    const { body: { code } } = await s.call('POST', '/v1/pair/code', {}, a.token);
    expect(code).toMatch(/^\d{6}$/);
    const claim = await s.call('POST', '/v1/pair/claim', { code, deviceName: 'Pixel', deviceKind: 'android' });
    expect(claim.status).toBe(200);
    expect((await s.call('POST', '/v1/pair/claim', { code })).status).toBe(400); // single use
    const devices = (await s.call('GET', '/v1/devices', undefined, a.token)).body;
    expect(devices.map((d: any) => d.name)).toEqual(['Laptop', 'Pixel']);
    // removing a device signs it out
    await s.call('DELETE', `/v1/devices/${claim.body.deviceId}`, undefined, a.token);
    expect((await s.call('GET', '/v1/me', undefined, claim.body.token)).status).toBe(401);
  });

  it('expires pairing codes after 5 minutes', async () => {
    const s = await setup();
    const a = await s.register('manan');
    const { body: { code } } = await s.call('POST', '/v1/pair/code', {}, a.token);
    s.advance(5 * 60_000 + 1);
    expect((await s.call('POST', '/v1/pair/claim', { code })).status).toBe(400);
  });

  it('rate-limits login attempts', async () => {
    const s = await setup();
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await s.call('POST', '/v1/auth/login', { username: 'x', password: 'y' }, undefined, '9.9.9.9')).status;
    expect(last).toBe(429);
  });

  it('password change signs out other devices; account delete needs the password', async () => {
    const s = await setup();
    const a = await s.register('manan');
    const b = (await s.call('POST', '/v1/auth/login', { username: 'manan', password: 'correct horse battery' })).body;
    const r = await s.call('POST', '/v1/me/password', { current: 'correct horse battery', next: 'new password 123' }, a.token);
    expect(r.body.signedOutDevices).toBe(1);
    expect((await s.call('GET', '/v1/me', undefined, b.token)).status).toBe(401);
    expect((await s.call('DELETE', '/v1/me', { password: 'wrong' }, a.token)).status).toBe(401);
    expect((await s.call('DELETE', '/v1/me', { password: 'new password 123' }, a.token)).status).toBe(200);
    expect((await s.call('GET', '/v1/me', undefined, a.token)).status).toBe(401);
  });
});

describe('alarms sync', () => {
  it('last writer wins and returns tombstones to sessions', async () => {
    const s = await setup();
    const a = await s.register('manan');
    const alarm = makeAlarm({ time: '06:30', tz: IST }, { now: s.now() });
    expect((await s.call('PUT', `/v1/alarms/${alarm.id}`, alarm, a.token)).body.applied).toBe(true);
    const older = { ...alarm, time: '05:00', updatedAt: alarm.updatedAt - 1 };
    const r = await s.call('PUT', `/v1/alarms/${alarm.id}`, older, a.token);
    expect(r.body.applied).toBe(false);
    expect(r.body.alarm.time).toBe('06:30');
    await s.call('DELETE', `/v1/alarms/${alarm.id}`, undefined, a.token);
    const list = (await s.call('GET', '/v1/alarms?since=0', undefined, a.token)).body.alarms;
    expect(list).toHaveLength(1);
    expect(list[0].deleted).toBe(true);
  });

  it('refuses invalid alarms and far-future clocks', async () => {
    const s = await setup();
    const a = await s.register('manan');
    expect((await s.call('POST', '/v1/alarms', { time: '7am' }, a.token)).status).toBe(400);
    const future = makeAlarm({ time: '06:30', tz: IST }, { now: s.now() + 3600_000 });
    expect((await s.call('PUT', `/v1/alarms/${future.id}`, future, a.token)).status).toBe(400);
  });

  it('skip toggles the next occurrence', async () => {
    const s = await setup(ist('2026-12-12T22:00'));
    const a = await s.register('manan');
    const created = (await s.call('POST', '/v1/alarms', { time: '06:00', repeat: [0, 1, 2, 3, 4, 5, 6] }, a.token)).body;
    expect(created.tz).toBe(IST);
    const skipped = (await s.call('POST', `/v1/alarms/${created.id}/skip`, {}, a.token)).body;
    expect(skipped.skipDate).toBe('2026-12-13');
    expect(DateTime.fromMillis(skipped.nextFireAt, { zone: IST }).toISODate()).toBe('2026-12-14');
    expect((await s.call('POST', `/v1/alarms/${created.id}/skip`, {}, a.token)).body.skipDate).toBeNull();
  });
});

describe('AI assistant API keys', () => {
  it('scoped keys can set alarms but not manage keys or links', async () => {
    const s = await setup();
    const a = await s.register('manan');
    const k = (await s.call('POST', '/v1/keys', { name: 'Claude', scopes: ['alarms:read', 'alarms:write'] }, a.token)).body;
    expect(k.key).toMatch(/^jg_live_/);
    const created = await s.call('POST', '/v1/alarms', { time: '05:45', label: 'Gym', repeat: [1, 3, 5], note: 'Claude: gym days' }, k.key);
    expect(created.status).toBe(201);
    expect(created.body.source).toBe('ai');
    expect(created.body.sourceNote).toBe('Claude: gym days');
    expect((await s.call('POST', '/v1/ring', {}, k.key)).status).toBe(403);
    expect((await s.call('POST', '/v1/keys', { name: 'x', scopes: ['alarms:read'] }, k.key)).status).toBe(403);
    expect((await s.call('POST', '/v1/links', { policy: { label: 'x' } }, k.key)).status).toBe(403);
    await s.call('DELETE', `/v1/keys/${k.id}`, undefined, a.token);
    expect((await s.call('GET', '/v1/alarms', undefined, k.key)).status).toBe(401);
  });

  it('ring now reaches push-subscribed devices and reports 0 when nothing is online', async () => {
    const s = await setup();
    const a = await s.register('manan', IST, 'web');
    const k = (await s.call('POST', '/v1/keys', { name: 'Claude', scopes: ['wake:ring'] }, a.token)).body;
    expect((await s.call('POST', '/v1/ring', { message: 'Exam today!' }, k.key)).body.devicesReached).toBe(0);
    await s.call('POST', '/v1/push/subscribe', { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } }, a.token);
    const r = await s.call('POST', '/v1/ring', { message: 'Exam today!' }, k.key);
    expect(r.body.devicesReached).toBe(1);
    expect(s.push.sent.at(-1)!.payload).toMatchObject({ type: 'ring', title: 'Exam today!', source: 'api' });
    const events = (await s.call('GET', '/v1/events', undefined, a.token)).body;
    expect(events[0]).toMatchObject({ source: 'api', status: 'delivered', devicesReached: 1 });
  });
});

describe('wake links', () => {
  async function withLink(policy: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
    const s = await setup(ist('2026-12-13T06:00'));
    const a = await s.register('manan', IST, 'web');
    await s.call('POST', '/v1/push/subscribe', { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }, a.token);
    const r = await s.call('POST', '/v1/links', { policy: { label: 'Hostel', windowStart: '05:00', windowEnd: '10:00', maxPerDay: 3, cooldownMinutes: 10, ...policy }, ...extra }, a.token);
    expect(r.status).toBe(201);
    const token = r.body.url.split('/w/')[1];
    return { s, a, link: r.body.link, url: r.body.url as string, token };
  }

  it('shows link info without exposing private data', async () => {
    const { s, url, token } = await withLink();
    expect(url).toMatch(/^https:\/\/jaago\.test\/w\/[A-Za-z0-9_-]{20,}$/);
    const info = (await s.call('GET', `/v1/w/${token}`)).body;
    expect(info).toMatchObject({ owner: 'manan', label: 'Hostel', allowRingNow: true, needsPin: false, active: true, ringNowAvailable: true });
    expect(JSON.stringify(info)).not.toMatch(/user_id|u_|pass|push/);
    expect((await s.call('GET', '/v1/w/doesnotexist12345')).status).toBe(404);
  });

  it('friend rings now, owner sees who, friend sees the status, limits apply', async () => {
    const { s, a, token } = await withLink();
    const r = await s.call('POST', `/v1/w/${token}/wake`, { kind: 'ring_now', name: 'Aaditya', message: 'Class at 8!' }, undefined, '1.2.3.4');
    expect(r.status).toBe(201);
    expect(r.body.devicesReached).toBe(1);
    expect(s.push.sent.at(-1)!.payload).toMatchObject({ type: 'ring', from: 'Aaditya', title: 'Class at 8!' });
    // device reports dismissal; friend sees it
    await s.call('POST', `/v1/events/${r.body.eventId}/status`, { status: 'dismissed' }, a.token);
    const st = (await s.call('GET', `/v1/w/${token}/events/${r.body.eventId}?cancelToken=${r.body.cancelToken}`)).body;
    expect(st).toMatchObject({ status: 'dismissed', statusShared: true });
    // wrong cancel token → not found
    expect((await s.call('GET', `/v1/w/${token}/events/${r.body.eventId}?cancelToken=wrongwrongwrong`)).status).toBe(404);
    // cooldown
    const again = await s.call('POST', `/v1/w/${token}/wake`, { kind: 'ring_now', name: 'Aaditya' });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('cooldown');
    // owner log
    const events = (await s.call('GET', '/v1/events', undefined, a.token)).body;
    expect(events[0]).toMatchObject({ name: 'Aaditya', linkLabel: 'Hostel', status: 'dismissed' });
  });

  it('refuses outside the window and after revoke', async () => {
    const { s, a, link, token } = await withLink();
    s.setNow(ist('2026-12-13T02:00'));
    const r = await s.call('POST', `/v1/w/${token}/wake`, { kind: 'ring_now', name: 'Aaditya' });
    expect(r.body.error).toBe('outside_window');
    s.setNow(ist('2026-12-13T06:00'));
    await s.call('DELETE', `/v1/links/${link.id}`, undefined, a.token);
    expect((await s.call('POST', `/v1/w/${token}/wake`, { kind: 'ring_now', name: 'Aaditya' })).body.error).toBe('revoked');
  });

  it('owner pause blocks all links', async () => {
    const { s, a, token } = await withLink();
    await s.call('PATCH', '/v1/me', { wakesPausedUntil: s.now() + 3600_000 }, a.token);
    expect((await s.call('POST', `/v1/w/${token}/wake`, { kind: 'ring_now', name: 'A' })).body.error).toBe('paused');
  });

  it('PIN is required and locks after 5 wrong tries', async () => {
    const { s, token } = await withLink({ cooldownMinutes: 0, maxPerDay: 20 }, { pin: '4821' });
    expect((await s.call('GET', `/v1/w/${token}`)).body.needsPin).toBe(true);
    for (let i = 0; i < 5; i++) expect((await s.call('POST', `/v1/w/${token}/wake`, { kind: 'ring_now', name: 'A', pin: '0000' }, undefined, `5.5.5.${i}`)).status).toBe(401);
    expect((await s.call('POST', `/v1/w/${token}/wake`, { kind: 'ring_now', name: 'A', pin: '4821' }, undefined, '6.6.6.6')).body.error).toBe('pin_locked');
  });

  it('a scheduled wake becomes a one-time alarm on the owner account; friend can cancel it', async () => {
    const { s, a, token } = await withLink({ windowStart: '05:00', windowEnd: '09:00' });
    s.setNow(ist('2026-12-12T23:30'));
    const fireAt = ist('2026-12-13T06:15');
    const r = await s.call('POST', `/v1/w/${token}/wake`, { kind: 'schedule', fireAt, name: 'Aaditya' });
    expect(r.status).toBe(201);
    const alarms = (await s.call('GET', '/v1/alarms', undefined, a.token)).body.alarms;
    expect(alarms).toHaveLength(1);
    expect(alarms[0]).toMatchObject({ time: '06:15', date: '2026-12-13', source: 'link', sourceNote: 'Aaditya via "Hostel"', nextFireAt: fireAt });
    const c = await s.call('POST', `/v1/w/${token}/events/${r.body.eventId}/cancel`, { cancelToken: r.body.cancelToken });
    expect(c.body.status).toBe('cancelled');
    const after = (await s.call('GET', '/v1/alarms', undefined, a.token)).body.alarms;
    expect(after[0].deleted).toBe(true);
  });

  it('rotating the link kills the old URL', async () => {
    const { s, a, link, token } = await withLink();
    const r = await s.call('POST', `/v1/links/${link.id}/rotate`, {}, a.token);
    expect((await s.call('GET', `/v1/w/${token}`)).status).toBe(404);
    expect((await s.call('GET', `/v1/w/${r.body.url.split('/w/')[1]}`)).status).toBe(200);
  });
});

describe('scheduler', () => {
  it('pushes due alarms once and turns off one-time alarms', async () => {
    const s = await setup(ist('2026-12-13T05:59'));
    const a = await s.register('manan', IST, 'web');
    await s.call('POST', '/v1/push/subscribe', { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }, a.token);
    await s.call('POST', '/v1/alarms', { time: '06:00', label: 'Once' }, a.token);
    await s.call('POST', '/v1/alarms', { time: '06:00', label: 'Daily', repeat: [0, 1, 2, 3, 4, 5, 6] }, a.token);
    s.setNow(ist('2026-12-13T06:00:01'));
    await schedulerTick(s.ctx);
    await schedulerTick(s.ctx);
    const pushes = s.push.sent.filter((p) => p.payload.type === 'alarm');
    expect(pushes.map((p) => p.payload.title).sort()).toEqual(['Daily', 'Once']);
    const alarms = (await s.call('GET', '/v1/alarms', undefined, a.token)).body.alarms;
    const once = alarms.find((x: any) => x.label === 'Once');
    const daily = alarms.find((x: any) => x.label === 'Daily');
    expect(once.enabled).toBe(false);
    expect(DateTime.fromMillis(daily.nextFireAt, { zone: IST }).toISO()).toContain('2026-12-14T06:00');
  });

  it('only pushes to targeted devices', async () => {
    const s = await setup(ist('2026-12-13T05:59'));
    const a = await s.register('manan', IST, 'web');
    await s.call('POST', '/v1/push/subscribe', { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }, a.token);
    await s.call('POST', '/v1/alarms', { time: '06:00', devices: ['dv_other'] }, a.token);
    s.setNow(ist('2026-12-13T06:00:01'));
    await schedulerTick(s.ctx);
    expect(s.push.sent).toHaveLength(0);
  });
});

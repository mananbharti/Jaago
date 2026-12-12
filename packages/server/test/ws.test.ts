import { describe, it, expect, afterEach } from 'vitest';
import WebSocket from 'ws';
import { makeAlarm } from '@jaago/core';
import { setup } from './helpers.js';

const open: { close(): Promise<unknown> }[] = [];
afterEach(async () => { while (open.length) await open.pop()!.close(); });

function connect(port: number, token: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/ws?token=${token}`);
  const msgs: any[] = [];
  const waiters: ((m: any) => void)[] = [];
  ws.on('message', (d) => { const m = JSON.parse(String(d)); msgs.push(m); waiters.splice(0).forEach((w) => w(m)); });
  const next = (type: string) => new Promise<any>((res, rej) => {
    const t = setTimeout(() => rej(new Error(`timeout waiting for ${type}`)), 3000);
    const check = () => { const m = msgs.find((x) => x.type === type); if (m) { clearTimeout(t); msgs.splice(msgs.indexOf(m), 1); res(m); } else waiters.push(check); };
    check();
  });
  return { ws, next, closed: new Promise<number>((res) => ws.on('close', (c) => res(c))) };
}

describe('realtime', () => {
  it('pushes alarm changes to other devices and rings from a link, then records the dismissal', async () => {
    const s = await setup(Date.now());
    const addr = await s.app.listen({ port: 0, host: '127.0.0.1' });
    open.push(s.app);
    const port = Number(new URL(addr).port);
    const laptop = await s.register('manan', 'UTC');
    const phone = (await s.call('POST', '/v1/auth/login', { username: 'manan', password: 'correct horse battery', deviceName: 'Phone' })).body;
    const L = connect(port, laptop.token);
    const P = connect(port, phone.token);
    await L.next('hello');
    await P.next('hello');

    const alarm = makeAlarm({ time: '06:00', tz: 'UTC' }, { now: s.now() });
    await s.call('PUT', `/v1/alarms/${alarm.id}`, alarm, phone.token);
    expect((await L.next('alarm')).alarm.id).toBe(alarm.id);

    const link = (await s.call('POST', '/v1/links', { policy: { label: 'Any', windowStart: '00:00', windowEnd: '00:00', cooldownMinutes: 0 } }, laptop.token)).body;
    const token = link.url.split('/w/')[1];
    const r = await s.call('POST', `/v1/w/${token}/wake`, { kind: 'ring_now', name: 'Aaditya' });
    expect(r.body.devicesReached).toBe(2);
    const ring = await L.next('ring');
    expect(ring).toMatchObject({ from: 'Aaditya', source: 'link' });
    expect((await L.next('wake.notice')).name).toBe('Aaditya');
    L.ws.send(JSON.stringify({ type: 'status', eventId: ring.eventId, status: 'dismissed' }));
    await new Promise((res) => setTimeout(res, 100));
    const st = (await s.call('GET', `/v1/w/${token}/events/${r.body.eventId}?cancelToken=${r.body.cancelToken}`)).body;
    expect(st.status).toBe('dismissed');
    L.ws.close(); P.ws.close();
  });

  it('rejects a bad token and closes a removed device', async () => {
    const s = await setup(Date.now());
    const addr = await s.app.listen({ port: 0, host: '127.0.0.1' });
    open.push(s.app);
    const port = Number(new URL(addr).port);
    const bad = connect(port, 'jgs_nope');
    expect(await bad.closed).toBe(4001);
    const a = await s.register('manan', 'UTC');
    const b = (await s.call('POST', '/v1/auth/login', { username: 'manan', password: 'correct horse battery' })).body;
    const B = connect(port, b.token);
    await B.next('hello');
    await s.call('DELETE', `/v1/devices/${b.deviceId}`, undefined, a.token);
    expect(await B.closed).toBe(4001);
  });
});

import { openDb } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { memoryPushSender } from '../src/push.js';

export async function setup(startAt = Date.UTC(2026, 11, 12, 18, 0)) {
  let now = startAt;
  const db = openDb(':memory:');
  const push = memoryPushSender();
  const { app, ctx } = await buildApp({
    db, push, now: () => now,
    cfg: { publicUrl: 'https://jaago.test', corsOrigins: [], webDir: null, vapidSubject: 'mailto:t@example.com', trustProxy: false, allowSignup: true },
  });
  await app.ready();
  const call = async (method: string, url: string, body?: unknown, token?: string, ip = '10.0.0.1') => {
    const r = await app.inject({ method: method as any, url, payload: body as any, headers: token ? { authorization: `Bearer ${token}` } : {}, remoteAddress: ip });
    return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
  };
  const register = async (username: string, tz = 'Asia/Kolkata', deviceKind = 'desktop') => {
    const r = await call('POST', '/v1/auth/register', { username, password: 'correct horse battery', tz, deviceName: 'Laptop', deviceKind });
    if (r.status !== 200) throw new Error(JSON.stringify(r));
    return r.body as { token: string; deviceId: string; user: { id: string } };
  };
  return { app, ctx, db, push, call, register, setNow: (t: number) => { now = t; }, advance: (ms: number) => { now += ms; }, now: () => now };
}

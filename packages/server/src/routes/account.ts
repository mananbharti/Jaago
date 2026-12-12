import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { TimeZone } from '@jaago/core';
import { authenticate, HttpError, parse, SCOPES, type Ctx } from '../context.js';
import { digits, hashPassword, id, sha256, token, verifyPassword } from '../crypto.js';

const DeviceInfo = z.object({
  deviceName: z.string().trim().min(1).max(40).default('My device'),
  deviceKind: z.enum(['desktop', 'android', 'web', 'cli']).default('web'),
});
const Username = z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_.]+$/, 'Letters, numbers, dot and underscore only');
const Password = z.string().min(8, 'At least 8 characters').max(200);

export function accountRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db } = ctx;

  function startSession(userId: string, info: z.infer<typeof DeviceInfo>) {
    const deviceId = id('dv_');
    const t = token('jgs_', 32);
    const now = ctx.now();
    db.prepare('INSERT INTO devices(id, user_id, name, kind, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)').run(deviceId, userId, info.deviceName, info.deviceKind, now, now);
    db.prepare('INSERT INTO sessions(token_hash, user_id, device_id, created_at) VALUES (?, ?, ?, ?)').run(sha256(t), userId, deviceId, now);
    return { token: t, deviceId, user: me(userId) };
  }

  function me(userId: string) {
    const u = db.prepare('SELECT id, username, display_name, tz, wakes_paused_until, created_at FROM users WHERE id = ?').get(userId) as any;
    if (!u) throw new HttpError(404, 'not_found', 'Account not found.');
    return { id: u.id, username: u.username, displayName: u.display_name, tz: u.tz, wakesPausedUntil: u.wakes_paused_until, createdAt: u.created_at };
  }

  const authLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.post('/v1/auth/register', authLimit, async (req) => {
    if (!ctx.cfg.allowSignup) throw new HttpError(403, 'signup_closed', 'Sign-ups are closed on this server.');
    const b = parse(DeviceInfo.extend({ username: Username, password: Password, displayName: z.string().trim().min(1).max(40).optional(), tz: TimeZone.default('UTC') }), req.body);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(b.username)) throw new HttpError(409, 'taken', 'That username is taken.');
    const userId = id('u_');
    db.prepare('INSERT INTO users(id, username, display_name, pass_hash, tz, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(userId, b.username, b.displayName ?? b.username, await hashPassword(b.password), b.tz, ctx.now());
    return startSession(userId, b);
  });

  app.post('/v1/auth/login', authLimit, async (req) => {
    const b = parse(DeviceInfo.extend({ username: z.string().trim().min(1).max(24), password: z.string().min(1).max(200) }), req.body);
    const u = db.prepare('SELECT id, pass_hash FROM users WHERE username = ?').get(b.username) as { id: string; pass_hash: string } | undefined;
    // Always run scrypt so timing doesn't reveal whether the username exists.
    const ok = await verifyPassword(b.password, u?.pass_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    if (!u || !ok) throw new HttpError(401, 'bad_login', 'Wrong username or password.');
    return startSession(u.id, b);
  });

  app.post('/v1/auth/logout', async (req) => {
    const p = authenticate(ctx, req, 'session');
    db.prepare('DELETE FROM devices WHERE id = ?').run(p.deviceId);
    ctx.hub.closeDevice(p.deviceId!);
    return { ok: true };
  });

  app.get('/v1/me', async (req) => {
    const p = authenticate(ctx, req);
    return { ...me(p.userId), deviceId: p.deviceId, scopes: [...p.scopes] };
  });

  app.patch('/v1/me', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const b = parse(z.object({ displayName: z.string().trim().min(1).max(40).optional(), tz: TimeZone.optional(), wakesPausedUntil: z.number().int().nullable().optional() }).strict(), req.body);
    if (b.displayName !== undefined) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(b.displayName, p.userId);
    if (b.tz !== undefined) db.prepare('UPDATE users SET tz = ? WHERE id = ?').run(b.tz, p.userId);
    if (b.wakesPausedUntil !== undefined) db.prepare('UPDATE users SET wakes_paused_until = ? WHERE id = ?').run(b.wakesPausedUntil, p.userId);
    const out = me(p.userId);
    ctx.hub.send(p.userId, { type: 'me', me: out });
    return out;
  });

  app.post('/v1/me/password', authLimit, async (req) => {
    const p = authenticate(ctx, req, 'session');
    const b = parse(z.object({ current: z.string().min(1).max(200), next: Password }), req.body);
    const u = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(p.userId) as { pass_hash: string };
    if (!(await verifyPassword(b.current, u.pass_hash))) throw new HttpError(401, 'bad_login', 'Current password is wrong.');
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(await hashPassword(b.next), p.userId);
    // Sign out every other device.
    const others = db.prepare('SELECT id FROM devices WHERE user_id = ? AND id != ?').all(p.userId, p.deviceId) as { id: string }[];
    for (const o of others) ctx.hub.closeDevice(o.id);
    db.prepare('DELETE FROM devices WHERE user_id = ? AND id != ?').run(p.userId, p.deviceId);
    return { ok: true, signedOutDevices: others.length };
  });

  app.delete('/v1/me', authLimit, async (req) => {
    const p = authenticate(ctx, req, 'session');
    const b = parse(z.object({ password: z.string().min(1).max(200) }), req.body);
    const u = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(p.userId) as { pass_hash: string };
    if (!(await verifyPassword(b.password, u.pass_hash))) throw new HttpError(401, 'bad_login', 'Wrong password.');
    for (const d of db.prepare('SELECT id FROM devices WHERE user_id = ?').all(p.userId) as { id: string }[]) ctx.hub.closeDevice(d.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(p.userId);
    return { ok: true };
  });

  // Pairing: a signed-in device shows a 6-digit code; a new device types it.
  app.post('/v1/pair/code', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const code = digits(6);
    db.prepare('DELETE FROM pair_codes WHERE user_id = ?').run(p.userId);
    db.prepare('INSERT INTO pair_codes(code_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(code), p.userId, ctx.now() + 5 * 60_000);
    return { code, expiresAt: ctx.now() + 5 * 60_000 };
  });

  app.post('/v1/pair/claim', authLimit, async (req) => {
    const b = parse(DeviceInfo.extend({ code: z.string().regex(/^\d{6}$/, 'Enter the 6 digits') }), req.body);
    const row = db.prepare('SELECT user_id, expires_at FROM pair_codes WHERE code_hash = ?').get(sha256(b.code)) as { user_id: string; expires_at: number } | undefined;
    if (!row || row.expires_at < ctx.now()) throw new HttpError(400, 'bad_code', 'That code is wrong or expired. Make a new one on your other device.');
    db.prepare('DELETE FROM pair_codes WHERE code_hash = ?').run(sha256(b.code));
    return startSession(row.user_id, b);
  });

  app.get('/v1/devices', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const online = new Set(ctx.hub.online(p.userId));
    const rows = db.prepare('SELECT id, name, kind, created_at, last_seen, push_sub IS NOT NULL AS push FROM devices WHERE user_id = ? ORDER BY created_at').all(p.userId) as any[];
    return rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, createdAt: r.created_at, lastSeen: r.last_seen, push: !!r.push, online: online.has(r.id), current: r.id === p.deviceId }));
  });

  app.patch('/v1/devices/:id', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const b = parse(z.object({ name: z.string().trim().min(1).max(40) }), req.body);
    const r = db.prepare('UPDATE devices SET name = ? WHERE id = ? AND user_id = ?').run(b.name, (req.params as any).id, p.userId);
    if (!r.changes) throw new HttpError(404, 'not_found', 'Device not found.');
    return { ok: true };
  });

  app.delete('/v1/devices/:id', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const devId = (req.params as any).id as string;
    const r = db.prepare('DELETE FROM devices WHERE id = ? AND user_id = ?').run(devId, p.userId);
    if (!r.changes) throw new HttpError(404, 'not_found', 'Device not found.');
    ctx.hub.closeDevice(devId);
    return { ok: true };
  });

  // Web Push for the PWA.
  app.get('/v1/push/vapid', async () => ({ publicKey: ctx.push.publicKey }));
  app.post('/v1/push/subscribe', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const b = parse(z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).passthrough(), req.body);
    db.prepare('UPDATE devices SET push_sub = ? WHERE id = ?').run(JSON.stringify({ endpoint: b.endpoint, keys: b.keys }), p.deviceId);
    return { ok: true };
  });
  app.delete('/v1/push/subscribe', async (req) => {
    const p = authenticate(ctx, req, 'session');
    db.prepare('UPDATE devices SET push_sub = NULL WHERE id = ?').run(p.deviceId);
    return { ok: true };
  });

  // API keys for AI assistants. Only a signed-in app may manage them.
  app.get('/v1/keys', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const rows = db.prepare('SELECT id, name, prefix, scopes, created_at, last_used, revoked_at FROM api_keys WHERE user_id = ? ORDER BY created_at DESC').all(p.userId) as any[];
    return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, scopes: r.scopes.split(' '), createdAt: r.created_at, lastUsed: r.last_used, revokedAt: r.revoked_at }));
  });
  app.post('/v1/keys', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const b = parse(z.object({ name: z.string().trim().min(1).max(40), scopes: z.array(z.enum(SCOPES)).min(1).max(SCOPES.length) }), req.body);
    const active = (db.prepare('SELECT COUNT(*) c FROM api_keys WHERE user_id = ? AND revoked_at IS NULL').get(p.userId) as { c: number }).c;
    if (active >= 10) throw new HttpError(400, 'limit', 'You can have 10 active keys. Revoke one first.');
    const key = token('jg_live_', 24);
    const keyId = id('key_');
    db.prepare('INSERT INTO api_keys(id, user_id, name, key_hash, prefix, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(keyId, p.userId, b.name, sha256(key), key.slice(0, 12), [...new Set(b.scopes)].join(' '), ctx.now());
    return { id: keyId, key, name: b.name, scopes: b.scopes };
  });
  app.delete('/v1/keys/:id', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const r = db.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL').run(ctx.now(), (req.params as any).id, p.userId);
    if (!r.changes) throw new HttpError(404, 'not_found', 'Key not found.');
    return { ok: true };
  });
}

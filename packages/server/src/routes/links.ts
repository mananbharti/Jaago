import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { evaluateWakeRequest, makeAlarm, WakeLinkPolicySchema, describeWindow, type WakeHistoryItem, type WakeLinkPolicy } from '@jaago/core';
import { authenticate, HttpError, ipHash, parse, type Ctx } from '../context.js';
import { hashPassword, id, sha256, token, verifyPassword } from '../crypto.js';
import { deliverRing, getAlarm, newEventId, saveAlarm } from '../services.js';

interface LinkRow { id: string; user_id: string; policy: string; pin_hash: string | null; share_status: number; created_at: number; revoked_at: number | null }

const Pin = z.string().regex(/^\d{4,8}$/, 'PIN is 4–8 digits');
const PolicyInput = z.object({
  label: z.string(), windowStart: z.string().optional(), windowEnd: z.string().optional(), tz: z.string().optional(),
  allowRingNow: z.boolean().optional(), allowSchedule: z.boolean().optional(), maxPerDay: z.number().optional(),
  cooldownMinutes: z.number().optional(), expiresAt: z.number().nullable().optional(), useMission: z.boolean().optional(), sound: z.string().optional(),
}).passthrough();

export function linkRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db } = ctx;
  const pinFails = new Map<string, number[]>();

  const url = (t: string) => `${ctx.cfg.publicUrl.replace(/\/$/, '')}/w/${t}`;

  function history(linkId: string): WakeHistoryItem[] {
    return (db.prepare('SELECT created_at, kind, fire_at, status FROM wake_events WHERE link_id = ? AND created_at > ?').all(linkId, ctx.now() - 48 * 3600_000) as any[])
      .map((r) => ({ createdAt: r.created_at, kind: r.kind, fireAt: r.fire_at, status: r.status }));
  }

  function view(r: LinkRow) {
    const policy = JSON.parse(r.policy) as WakeLinkPolicy;
    const stats = db.prepare("SELECT COUNT(*) total, MAX(created_at) last FROM wake_events WHERE link_id = ? AND status != 'cancelled'").get(r.id) as { total: number; last: number | null };
    return { id: r.id, policy, hasPin: !!r.pin_hash, shareStatus: !!r.share_status, createdAt: r.created_at, revokedAt: r.revoked_at, uses: stats.total, lastUsedAt: stats.last };
  }

  function owned(userId: string, linkId: string): LinkRow {
    const r = db.prepare('SELECT * FROM links WHERE id = ? AND user_id = ?').get(linkId, userId) as LinkRow | undefined;
    if (!r) throw new HttpError(404, 'not_found', 'Link not found.');
    return r;
  }

  // ---------- owner side ----------
  app.get('/v1/links', async (req) => {
    const p = authenticate(ctx, req, 'links:read');
    return (db.prepare('SELECT * FROM links WHERE user_id = ? ORDER BY revoked_at IS NOT NULL, created_at DESC').all(p.userId) as LinkRow[]).map(view);
  });

  app.post('/v1/links', async (req, reply) => {
    const p = authenticate(ctx, req, 'session');
    const b = parse(z.object({ policy: PolicyInput, pin: Pin.nullable().optional(), shareStatus: z.boolean().default(true) }), req.body);
    const tz = (db.prepare('SELECT tz FROM users WHERE id = ?').get(p.userId) as { tz: string }).tz;
    const policy = parse(WakeLinkPolicySchema, { tz, ...b.policy });
    const active = (db.prepare('SELECT COUNT(*) c FROM links WHERE user_id = ? AND revoked_at IS NULL').get(p.userId) as { c: number }).c;
    if (active >= 20) throw new HttpError(400, 'limit', 'You can have 20 active links. Turn one off first.');
    const t = token('', 16);
    const linkId = id('lk_');
    db.prepare('INSERT INTO links(id, user_id, token_hash, policy, pin_hash, share_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(linkId, p.userId, sha256(t), JSON.stringify(policy), b.pin ? await hashPassword(b.pin) : null, b.shareStatus ? 1 : 0, ctx.now());
    reply.code(201);
    return { link: view(owned(p.userId, linkId)), url: url(t) };
  });

  app.patch('/v1/links/:id', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const r = owned(p.userId, (req.params as any).id);
    if (r.revoked_at) throw new HttpError(410, 'revoked', 'This link is turned off. Make a new one.');
    const b = parse(z.object({ policy: PolicyInput.partial().optional(), pin: Pin.nullable().optional(), shareStatus: z.boolean().optional() }), req.body);
    if (b.policy) db.prepare('UPDATE links SET policy = ? WHERE id = ?').run(JSON.stringify(parse(WakeLinkPolicySchema, { ...JSON.parse(r.policy), ...b.policy })), r.id);
    if (b.pin !== undefined) db.prepare('UPDATE links SET pin_hash = ? WHERE id = ?').run(b.pin ? await hashPassword(b.pin) : null, r.id);
    if (b.shareStatus !== undefined) db.prepare('UPDATE links SET share_status = ? WHERE id = ?').run(b.shareStatus ? 1 : 0, r.id);
    return view(owned(p.userId, r.id));
  });

  /** New URL for the same link (old URL stops working). */
  app.post('/v1/links/:id/rotate', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const r = owned(p.userId, (req.params as any).id);
    if (r.revoked_at) throw new HttpError(410, 'revoked', 'This link is turned off. Make a new one.');
    const t = token('', 16);
    db.prepare('UPDATE links SET token_hash = ? WHERE id = ?').run(sha256(t), r.id);
    return { link: view(owned(p.userId, r.id)), url: url(t) };
  });

  app.delete('/v1/links/:id', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const r = owned(p.userId, (req.params as any).id);
    if (!r.revoked_at) {
      db.prepare('UPDATE links SET revoked_at = ? WHERE id = ?').run(ctx.now(), r.id);
      // Pending scheduled wakes from this link are cancelled too.
      const pending = db.prepare("SELECT id, alarm_id FROM wake_events WHERE link_id = ? AND status = 'pending' AND kind = 'schedule'").all(r.id) as { id: string; alarm_id: string | null }[];
      for (const e of pending) cancelEvent(p.userId, e.id, e.alarm_id);
    }
    return { ok: true };
  });

  function cancelEvent(userId: string, eventId: string, alarmId: string | null) {
    db.prepare("UPDATE wake_events SET status = 'cancelled', status_at = ? WHERE id = ?").run(ctx.now(), eventId);
    if (alarmId) {
      const a = getAlarm(ctx, userId, alarmId);
      if (a && !a.deleted) saveAlarm(ctx, userId, { ...a, deleted: true, enabled: false, updatedAt: Math.max(ctx.now(), a.updatedAt + 1) });
    }
    ctx.hub.send(userId, { type: 'ring.cancel', eventId });
  }

  // ---------- link holder side (no account) ----------
  function byToken(t: string): LinkRow & { owner_name: string; paused: number | null } {
    if (!/^[A-Za-z0-9_-]{10,64}$/.test(t)) throw new HttpError(404, 'not_found', 'This wake link does not exist.');
    const r = db.prepare('SELECT l.*, u.display_name owner_name, u.wakes_paused_until paused FROM links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ?').get(sha256(t)) as any;
    if (!r) throw new HttpError(404, 'not_found', 'This wake link does not exist.');
    return r;
  }

  const publicLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  const wakeLimit = { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } };

  app.get('/v1/w/:token', publicLimit, async (req) => {
    const r = byToken((req.params as any).token);
    const policy = JSON.parse(r.policy) as WakeLinkPolicy;
    const now = ctx.now();
    const preview = evaluateWakeRequest({ policy, revoked: !!r.revoked_at, ownerPausedUntil: r.paused, pinHash: null }, { kind: 'ring_now', name: 'x', pinOk: true }, history(r.id), now);
    return {
      owner: r.owner_name,
      label: policy.label,
      tz: policy.tz,
      window: { start: policy.windowStart, end: policy.windowEnd, text: describeWindow(policy) },
      allowRingNow: policy.allowRingNow,
      allowSchedule: policy.allowSchedule,
      needsPin: !!r.pin_hash,
      active: !r.revoked_at && (policy.expiresAt === null || now < policy.expiresAt),
      ownerLocalTime: DateTime.fromMillis(now, { zone: policy.tz }).toFormat('HH:mm'),
      ringNowAvailable: preview.ok ? true : { code: preview.code, message: preview.message, retryAt: preview.retryAt ?? null },
    };
  });

  app.post('/v1/w/:token/wake', wakeLimit, async (req, reply) => {
    const r = byToken((req.params as any).token);
    const b = parse(z.object({
      kind: z.enum(['ring_now', 'schedule']),
      fireAt: z.number().int().optional(),
      name: z.string().max(40),
      message: z.string().trim().max(120).default(''),
      pin: z.string().max(8).optional(),
    }), req.body);
    const now = ctx.now();
    const policy = JSON.parse(r.policy) as WakeLinkPolicy;

    let pinOk = true;
    if (r.pin_hash) {
      const fails = (pinFails.get(r.id) ?? []).filter((t) => now - t < 3600_000);
      if (fails.length >= 5) throw new HttpError(429, 'pin_locked', 'Too many wrong PINs. Try again in an hour.');
      pinOk = !!b.pin && (await verifyPassword(b.pin, r.pin_hash));
      if (!pinOk) pinFails.set(r.id, [...fails, now]);
    }

    const decision = evaluateWakeRequest({ policy, revoked: !!r.revoked_at, ownerPausedUntil: r.paused, pinHash: r.pin_hash }, { kind: b.kind, fireAt: b.fireAt, name: b.name, pinOk }, history(r.id), now);
    if (!decision.ok) throw new HttpError(decision.code === 'pin' ? 401 : 409, decision.code, decision.message, { retryAt: decision.retryAt ?? null });

    const eventId = newEventId();
    const cancelToken = token('', 12);
    const name = b.name.trim();
    let alarmId: string | null = null;
    if (b.kind === 'schedule') {
      const local = DateTime.fromMillis(decision.fireAt, { zone: policy.tz });
      const alarm = makeAlarm({
        label: `${name} is waking you${b.message ? `: ${b.message}` : ''}`.slice(0, 60),
        time: local.toFormat('HH:mm'), tz: policy.tz, date: local.toISODate()!, sound: policy.sound,
        missions: policy.useMission ? [{ type: 'math', difficulty: 2, amount: 3 }] : [],
        snooze: { enabled: true, minutes: 5, maxCount: 2 },
      }, { id: `w_${eventId}`, now, source: 'link', sourceNote: `${name} via "${policy.label}"` });
      alarmId = alarm.id;
      db.prepare(`INSERT INTO wake_events(id, user_id, link_id, source, kind, name, message, fire_at, status, status_at, ip_hash, cancel_hash, alarm_id, created_at)
        VALUES (?, ?, ?, 'link', 'schedule', ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`).run(eventId, r.user_id, r.id, name, b.message, decision.fireAt, now, ipHash(ctx, req), sha256(cancelToken), alarmId, now);
      saveAlarm(ctx, r.user_id, alarm);
    } else {
      db.prepare(`INSERT INTO wake_events(id, user_id, link_id, source, kind, name, message, fire_at, status, status_at, ip_hash, cancel_hash, created_at)
        VALUES (?, ?, ?, 'link', 'ring_now', ?, ?, ?, 'pending', ?, ?, ?, ?)`).run(eventId, r.user_id, r.id, name, b.message, now, now, ipHash(ctx, req), sha256(cancelToken), now);
    }
    ctx.hub.send(r.user_id, { type: 'wake.notice', eventId, name, kind: b.kind, fireAt: decision.fireAt, linkLabel: policy.label });
    let devicesReached: number | null = null;
    if (b.kind === 'ring_now') {
      devicesReached = await deliverRing(ctx, r.user_id, {
        type: 'ring', eventId, title: b.message || `${name} says: wake up!`, body: `${name} used your "${policy.label}" link.`, from: name,
        source: 'link', sound: policy.sound, useMission: policy.useMission, at: now,
      });
    }
    reply.code(201);
    return { eventId, cancelToken, fireAt: decision.fireAt, devicesReached, status: eventStatus(eventId) };
  });

  function eventStatus(eventId: string) {
    return (db.prepare('SELECT status FROM wake_events WHERE id = ?').get(eventId) as { status: string }).status;
  }

  function holderEvent(req: any) {
    const r = byToken(req.params.token);
    const q = parse(z.object({ cancelToken: z.string().min(8).max(40) }), { ...(req.query ?? {}), ...(req.body ?? {}) });
    const e = db.prepare('SELECT * FROM wake_events WHERE id = ? AND link_id = ?').get(req.params.eventId, r.id) as any;
    if (!e || e.cancel_hash !== sha256(q.cancelToken)) throw new HttpError(404, 'not_found', 'Wake-up not found.');
    return { r, e };
  }

  app.get('/v1/w/:token/events/:eventId', publicLimit, async (req) => {
    const { r, e } = holderEvent(req);
    const share = !!r.share_status;
    const status = share ? e.status : ['cancelled', 'undelivered'].includes(e.status) ? e.status : 'sent';
    return { eventId: e.id, kind: e.kind, fireAt: e.fire_at, status, statusAt: share ? e.status_at : null, statusShared: share };
  });

  app.post('/v1/w/:token/events/:eventId/cancel', wakeLimit, async (req) => {
    const { r, e } = holderEvent(req);
    const now = ctx.now();
    const cancellable = (e.kind === 'schedule' && e.status === 'pending' && e.fire_at > now) || (e.kind === 'ring_now' && ['pending', 'delivered', 'rung', 'undelivered'].includes(e.status) && now - e.created_at < 10 * 60_000);
    if (!cancellable) throw new HttpError(409, 'too_late', 'This wake-up can no longer be cancelled.');
    cancelEvent(r.user_id, e.id, e.alarm_id);
    return { ok: true, status: 'cancelled' };
  });
}

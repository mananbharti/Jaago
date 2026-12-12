import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AlarmFields, AlarmPatch, presentOnly, AlarmSchema, makeAlarm, nextFire, nextOccurrenceDate, patchAlarm, upcoming } from '@jaago/core';
import { authenticate, HttpError, parse, type Ctx } from '../context.js';
import { deliverRing, getAlarm, listAlarms, newEventId, reportEventStatus, saveAlarm } from '../services.js';

const MAX_ALARMS = 200;

export function alarmRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db } = ctx;
  const userTz = (userId: string) => (db.prepare('SELECT tz FROM users WHERE id = ?').get(userId) as { tz: string }).tz;
  const count = (userId: string) => (db.prepare('SELECT COUNT(*) c FROM alarms WHERE user_id = ? AND deleted = 0').get(userId) as { c: number }).c;
  const withNext = (a: ReturnType<typeof getAlarm>) => a && { ...a, nextFireAt: nextFire(a, ctx.now()) };

  /** Sync feed: everything changed after `since` (tombstones included). */
  app.get('/v1/alarms', async (req) => {
    const p = authenticate(ctx, req, 'alarms:read');
    const q = parse(z.object({ since: z.coerce.number().int().nonnegative().default(0), includeDeleted: z.enum(['true', 'false']).optional() }), req.query);
    const includeDeleted = q.includeDeleted === 'true' || p.isSession;
    const alarms = listAlarms(ctx, p.userId, q.since).filter((a) => includeDeleted || !a.deleted);
    return { alarms: alarms.map(withNext), serverTime: ctx.now() };
  });

  app.get('/v1/alarms/upcoming', async (req) => {
    const p = authenticate(ctx, req, 'alarms:read');
    const now = ctx.now();
    return { upcoming: upcoming(listAlarms(ctx, p.userId), now).slice(0, 10).map((u) => ({ alarmId: u.alarm.id, label: u.alarm.label, at: u.at, inMinutes: Math.round((u.at - now) / 60000) })) };
  });

  app.get('/v1/alarms/:id', async (req) => {
    const p = authenticate(ctx, req, 'alarms:read');
    const a = getAlarm(ctx, p.userId, (req.params as any).id);
    if (!a || a.deleted) throw new HttpError(404, 'not_found', 'Alarm not found.');
    return withNext(a);
  });

  /** Create from fields (apps and AI assistants). */
  app.post('/v1/alarms', async (req, reply) => {
    const p = authenticate(ctx, req, 'alarms:write');
    if (count(p.userId) >= MAX_ALARMS) throw new HttpError(400, 'limit', `You can have ${MAX_ALARMS} alarms.`);
    const body = parse(AlarmFields.extend({ tz: AlarmFields.shape.tz.optional(), note: z.string().max(120).optional() }), req.body);
    const { note, ...fields } = body;
    const alarm = makeAlarm({ ...fields, tz: fields.tz ?? userTz(p.userId) }, {
      now: ctx.now(),
      source: p.isSession ? 'me' : 'ai',
      sourceNote: p.isSession ? '' : note ?? 'Set by your AI assistant',
    });
    saveAlarm(ctx, p.userId, alarm, { fromDevice: p.deviceId });
    reply.code(201);
    return withNext(alarm);
  });

  /** Full replace for device sync (last writer wins). */
  app.put('/v1/alarms/:id', async (req) => {
    const p = authenticate(ctx, req, 'alarms:write');
    const alarm = parse(AlarmSchema, req.body);
    if (alarm.id !== (req.params as any).id) throw new HttpError(400, 'invalid', 'Id mismatch.');
    if (!getAlarm(ctx, p.userId, alarm.id) && count(p.userId) >= MAX_ALARMS) throw new HttpError(400, 'limit', `You can have ${MAX_ALARMS} alarms.`);
    if (alarm.updatedAt > ctx.now() + 5 * 60_000) throw new HttpError(400, 'invalid', 'Device clock is too far ahead. Fix the time on this device.');
    const r = saveAlarm(ctx, p.userId, alarm, { fromDevice: p.deviceId });
    return { applied: r.applied, alarm: withNext(r.alarm) };
  });

  app.patch('/v1/alarms/:id', async (req) => {
    const p = authenticate(ctx, req, 'alarms:write');
    const a = getAlarm(ctx, p.userId, (req.params as any).id);
    if (!a || a.deleted) throw new HttpError(404, 'not_found', 'Alarm not found.');
    const patch = presentOnly(parse(AlarmPatch, req.body), req.body);
    const next = patchAlarm(a, patch, ctx.now());
    saveAlarm(ctx, p.userId, next, { fromDevice: p.deviceId });
    return withNext(next);
  });

  app.post('/v1/alarms/:id/skip', async (req) => {
    const p = authenticate(ctx, req, 'alarms:write');
    const a = getAlarm(ctx, p.userId, (req.params as any).id);
    if (!a || a.deleted) throw new HttpError(404, 'not_found', 'Alarm not found.');
    const date = a.skipDate ? null : nextOccurrenceDate(a, ctx.now());
    const next = patchAlarm(a, { skipDate: date }, ctx.now());
    saveAlarm(ctx, p.userId, next, { fromDevice: p.deviceId });
    return withNext(next);
  });

  app.delete('/v1/alarms/:id', async (req) => {
    const p = authenticate(ctx, req, 'alarms:write');
    const a = getAlarm(ctx, p.userId, (req.params as any).id);
    if (!a || a.deleted) throw new HttpError(404, 'not_found', 'Alarm not found.');
    saveAlarm(ctx, p.userId, { ...a, deleted: true, enabled: false, updatedAt: Math.max(ctx.now(), a.updatedAt + 1) }, { fromDevice: p.deviceId });
    return { ok: true };
  });

  /** Ring my own devices right now (an assistant waking its user, or "find my laptop"). */
  app.post('/v1/ring', async (req) => {
    const p = authenticate(ctx, req, 'wake:ring');
    const b = parse(z.object({
      message: z.string().trim().max(120).default(''),
      sound: z.string().max(200).default('klaxon'),
      useMission: z.boolean().default(true),
    }), req.body ?? {});
    const now = ctx.now();
    const eventId = newEventId();
    const source = p.isSession ? 'self' : 'api';
    const name = p.isSession ? 'You' : 'Your AI assistant';
    db.prepare(`INSERT INTO wake_events(id, user_id, link_id, source, kind, name, message, fire_at, status, status_at, created_at)
      VALUES (?, ?, NULL, ?, 'ring_now', ?, ?, ?, 'pending', ?, ?)`).run(eventId, p.userId, source, name, b.message, now, now, now);
    const reached = await deliverRing(ctx, p.userId, {
      type: 'ring', eventId, title: b.message || 'Wake up!', body: `${name} is ringing your alarm.`, from: name, source, sound: b.sound, useMission: b.useMission, at: now,
    });
    return { eventId, devicesReached: reached };
  });

  /** Devices report what happened to a ring. */
  app.post('/v1/events/:id/status', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const b = parse(z.object({ status: z.enum(['rung', 'snoozed', 'dismissed', 'missed']) }), req.body);
    return { ok: reportEventStatus(ctx, p.userId, (req.params as any).id, b.status) };
  });

  app.get('/v1/events', async (req) => {
    const p = authenticate(ctx, req, 'session');
    const rows = db.prepare(`SELECT e.id, e.link_id, l.policy, e.source, e.kind, e.name, e.message, e.fire_at, e.status, e.status_at, e.created_at, e.delivered_to
      FROM wake_events e LEFT JOIN links l ON l.id = e.link_id WHERE e.user_id = ? ORDER BY e.created_at DESC LIMIT 100`).all(p.userId) as any[];
    return rows.map((r) => ({
      id: r.id, linkId: r.link_id, linkLabel: r.policy ? JSON.parse(r.policy).label : null, source: r.source, kind: r.kind, name: r.name,
      message: r.message, fireAt: r.fire_at, status: r.status, statusAt: r.status_at, createdAt: r.created_at, devicesReached: r.delivered_to,
    }));
  });

}

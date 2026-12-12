import { AlarmSchema, nextFire, type Alarm } from '@jaago/core';
import type { Ctx } from './context.js';
import { id } from './crypto.js';

export function rowToAlarm(data: string): Alarm {
  return AlarmSchema.parse(JSON.parse(data));
}

export function getAlarm(ctx: Ctx, userId: string, alarmId: string): Alarm | null {
  const row = ctx.db.prepare('SELECT data FROM alarms WHERE user_id = ? AND id = ?').get(userId, alarmId) as { data: string } | undefined;
  return row ? rowToAlarm(row.data) : null;
}

export function listAlarms(ctx: Ctx, userId: string, since = 0): Alarm[] {
  const rows = ctx.db.prepare('SELECT data FROM alarms WHERE user_id = ? AND updated_at > ? ORDER BY updated_at').all(userId, since) as { data: string }[];
  return rows.map((r) => rowToAlarm(r.data));
}

/**
 * Last-writer-wins upsert. Returns the stored alarm and whether the incoming copy won.
 * Broadcasts changes to the user's other devices.
 */
export function saveAlarm(ctx: Ctx, userId: string, incoming: Alarm, opts: { fromDevice?: string | null } = {}): { alarm: Alarm; applied: boolean } {
  const current = getAlarm(ctx, userId, incoming.id);
  if (current && current.updatedAt > incoming.updatedAt) return { alarm: current, applied: false };
  if (current && current.updatedAt === incoming.updatedAt && JSON.stringify(current) === JSON.stringify(incoming)) return { alarm: current, applied: false };
  const nf = nextFire(incoming, ctx.now());
  ctx.db.prepare(`INSERT INTO alarms(user_id, id, data, updated_at, deleted, next_fire) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted, next_fire = excluded.next_fire`)
    .run(userId, incoming.id, JSON.stringify(incoming), incoming.updatedAt, incoming.deleted ? 1 : 0, nf);
  ctx.hub.send(userId, { type: 'alarm', alarm: incoming }, { exceptDevice: opts.fromDevice ?? undefined });
  return { alarm: incoming, applied: true };
}

export interface RingPayload {
  type: 'ring';
  eventId: string;
  title: string;
  body: string;
  from: string;
  source: 'link' | 'api' | 'self';
  sound: string;
  useMission: boolean;
  at: number;
}

/** Ring the user's devices now over WebSocket and Web Push. Returns how many devices were reached. */
export async function deliverRing(ctx: Ctx, userId: string, p: RingPayload): Promise<number> {
  const reached = new Set(ctx.hub.send(userId, p));
  const subs = ctx.db.prepare('SELECT id, push_sub FROM devices WHERE user_id = ? AND push_sub IS NOT NULL').all(userId) as { id: string; push_sub: string }[];
  await Promise.all(subs.filter((s) => !reached.has(s.id)).map(async (s) => {
    const r = await ctx.push.send(JSON.parse(s.push_sub), { ...p, tag: p.eventId }, { urgency: 'high', ttl: 300 });
    if (r === 'ok') reached.add(s.id);
    if (r === 'gone') ctx.db.prepare('UPDATE devices SET push_sub = NULL WHERE id = ?').run(s.id);
  }));
  ctx.db.prepare("UPDATE wake_events SET delivered_to = ?, status = CASE WHEN ? > 0 THEN 'delivered' ELSE 'undelivered' END, status_at = ? WHERE id = ?")
    .run(reached.size, reached.size, ctx.now(), p.eventId);
  return reached.size;
}

export function newEventId(): string {
  return id('ev_');
}

const STATUS_ORDER = ['pending', 'undelivered', 'delivered', 'rung', 'snoozed', 'dismissed', 'missed', 'cancelled'];

/** A device reports what happened to a ring (rung, snoozed, dismissed, missed). Never moves backwards. */
export function reportEventStatus(ctx: Ctx, userId: string, eventId: string, status: string): boolean {
  const row = ctx.db.prepare('SELECT status FROM wake_events WHERE id = ? AND user_id = ?').get(eventId, userId) as { status: string } | undefined;
  if (!row || row.status === 'cancelled') return false;
  if (STATUS_ORDER.indexOf(status) <= STATUS_ORDER.indexOf(row.status) && !(row.status === 'snoozed' && status === 'rung')) return false;
  ctx.db.prepare('UPDATE wake_events SET status = ?, status_at = ? WHERE id = ?').run(status, ctx.now(), eventId);
  return true;
}

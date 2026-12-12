import { nextFire, patchAlarm, type Alarm } from '@jaago/core';
import type { Ctx } from './context.js';
import { rowToAlarm, saveAlarm } from './services.js';

/**
 * Runs every few seconds:
 *  - sends Web Push for alarms due now to devices that rely on push (iPhone PWA etc.)
 *  - turns off one-time alarms after they fire
 *  - housekeeping
 */
export function schedulerTick(ctx: Ctx): Promise<number> {
  const { db } = ctx;
  const now = ctx.now();
  const due = db.prepare('SELECT user_id, data, next_fire FROM alarms WHERE next_fire IS NOT NULL AND next_fire <= ? AND deleted = 0').all(now + 2000) as { user_id: string; data: string; next_fire: number }[];
  const jobs: Promise<unknown>[] = [];
  for (const row of due) {
    const alarm = rowToAlarm(row.data);
    const fireAt = row.next_fire;
    if (now - fireAt < 10 * 60_000) jobs.push(pushAlarm(ctx, row.user_id, alarm, fireAt));
    if (alarm.repeat.length === 0) {
      saveAlarm(ctx, row.user_id, patchAlarm(alarm, { enabled: false }, now));
    } else {
      db.prepare('UPDATE alarms SET next_fire = ? WHERE user_id = ? AND id = ?').run(nextFire(alarm, Math.max(now, fireAt) + 1000), row.user_id, alarm.id);
    }
  }
  // Scheduled link wakes whose time has passed and no device reported anything.
  db.prepare("UPDATE wake_events SET status = 'missed', status_at = ? WHERE kind = 'schedule' AND status = 'pending' AND fire_at < ?").run(now, now - 40 * 60_000);
  db.prepare('DELETE FROM pair_codes WHERE expires_at < ?').run(now);
  db.prepare('DELETE FROM push_log WHERE fire_at < ?').run(now - 3 * 24 * 3600_000);
  return Promise.all(jobs).then(() => due.length);
}

async function pushAlarm(ctx: Ctx, userId: string, alarm: Alarm, fireAt: number): Promise<void> {
  const subs = ctx.db.prepare('SELECT id, push_sub FROM devices WHERE user_id = ? AND push_sub IS NOT NULL').all(userId) as { id: string; push_sub: string }[];
  for (const s of subs) {
    if (alarm.devices !== 'all' && !alarm.devices.includes(s.id)) continue;
    const key = `${userId}:${alarm.id}:${s.id}`;
    const fresh = ctx.db.prepare('INSERT OR IGNORE INTO push_log(alarm_key, fire_at) VALUES (?, ?)').run(key, fireAt).changes > 0;
    if (!fresh) continue;
    const r = await ctx.push.send(JSON.parse(s.push_sub), {
      type: 'alarm', alarmId: alarm.id, title: alarm.label || 'Wake up!', body: `Alarm ${alarm.time}${alarm.sourceNote ? ` · ${alarm.sourceNote}` : ''}`,
      at: fireAt, tag: `${alarm.id}:${fireAt}`,
    }, { urgency: 'high', ttl: 600 });
    if (r === 'gone') ctx.db.prepare('UPDATE devices SET push_sub = NULL WHERE id = ?').run(s.id);
  }
}

export function startScheduler(ctx: Ctx, everyMs = 5000): () => void {
  let running = false;
  const t = setInterval(() => {
    if (running) return;
    running = true;
    schedulerTick(ctx).catch((e) => console.error('scheduler', e)).finally(() => { running = false; });
  }, everyMs);
  return () => clearInterval(t);
}

import type { DB } from './db.js';

/**
 * Free hosts (Render's free plan) put the server to sleep after about 15 minutes without visitors.
 * Asleep, it can't send the Web Push that rings a phone that relies on it (an iPhone web app).
 * So while an alarm is due soon, the server visits its own public address every few minutes
 * to stay awake, and lets itself sleep again when nothing is coming up.
 */
export const AWAKE_AHEAD_MS = 12 * 3600_000;

export function alarmDueSoon(db: DB, now: number, ahead = AWAKE_AHEAD_MS): boolean {
  const a = db.prepare('SELECT 1 FROM alarms WHERE deleted = 0 AND next_fire IS NOT NULL AND next_fire BETWEEN ? AND ? LIMIT 1').get(now - 10 * 60_000, now + ahead);
  if (a) return true;
  const w = db.prepare("SELECT 1 FROM wake_events WHERE kind = 'schedule' AND status = 'pending' AND fire_at BETWEEN ? AND ? LIMIT 1").get(now - 10 * 60_000, now + ahead);
  return !!w;
}

export function startKeepAwake(db: DB, url: string, opts: { everyMs?: number; now?: () => number; fetch?: typeof fetch; log?: (m: string) => void } = {}): () => void {
  const every = opts.everyMs ?? 10 * 60_000;
  const now = opts.now ?? Date.now;
  const get = opts.fetch ?? fetch;
  const target = new URL('/v1/health', url).toString();
  const t = setInterval(() => {
    if (!alarmDueSoon(db, now())) return;
    get(target, { signal: AbortSignal.timeout(20_000) }).catch((e) => opts.log?.(`keep-awake ping failed: ${e instanceof Error ? e.message : e}`));
  }, every);
  t.unref();
  return () => clearInterval(t);
}

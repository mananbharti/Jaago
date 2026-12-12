import { DateTime } from 'luxon';
import { parseHHMM } from './schedule.js';
import type { WakeLinkPolicy } from './schema.js';

export type WakeKind = 'ring_now' | 'schedule';

export interface WakeLinkState {
  policy: WakeLinkPolicy;
  revoked: boolean;
  /** Owner paused all wakes (do-not-disturb) until this time, or null. */
  ownerPausedUntil: number | null;
  pinHash: string | null;
}

export interface WakeHistoryItem {
  createdAt: number;
  kind: WakeKind;
  fireAt: number;
  status: 'pending' | 'delivered' | 'rung' | 'dismissed' | 'cancelled' | 'missed';
}

export interface WakeRequest {
  kind: WakeKind;
  /** Required for schedule; ignored for ring_now. */
  fireAt?: number;
  name: string;
  pinOk: boolean;
}

export type PolicyResult =
  | { ok: true; fireAt: number }
  | { ok: false; code: PolicyCode; message: string; retryAt?: number };

export type PolicyCode =
  | 'revoked' | 'expired' | 'paused' | 'pin' | 'name' | 'not_allowed'
  | 'outside_window' | 'too_soon' | 'too_far' | 'daily_limit' | 'cooldown' | 'already_scheduled';

function minutesOfDay(d: DateTime): number {
  return d.hour * 60 + d.minute;
}

/** Window may cross midnight (e.g. 22:00–02:00). End is exclusive. */
export function inWindow(localMinutes: number, start: string, end: string): boolean {
  const [sh, sm] = parseHHMM(start);
  const [eh, em] = parseHHMM(end);
  const s = sh * 60 + sm, e = eh * 60 + em;
  if (s === e) return true; // whole day
  return s < e ? localMinutes >= s && localMinutes < e : localMinutes >= s || localMinutes < e;
}

export function describeWindow(p: Pick<WakeLinkPolicy, 'windowStart' | 'windowEnd'>): string {
  return p.windowStart === p.windowEnd ? 'any time' : `${p.windowStart}–${p.windowEnd}`;
}

/**
 * Decides whether a link holder may wake the link's owner. Pure function:
 * the server calls it inside a transaction with the link's history.
 */
export function evaluateWakeRequest(link: WakeLinkState, req: WakeRequest, history: WakeHistoryItem[], now: number): PolicyResult {
  const p = link.policy;
  if (link.revoked) return { ok: false, code: 'revoked', message: 'This wake link was turned off by its owner.' };
  if (p.expiresAt !== null && now >= p.expiresAt) return { ok: false, code: 'expired', message: 'This wake link has expired.' };
  if (link.ownerPausedUntil !== null && now < link.ownerPausedUntil) {
    return { ok: false, code: 'paused', message: 'The owner has paused wake-ups for now.', retryAt: link.ownerPausedUntil };
  }
  if (link.pinHash && !req.pinOk) return { ok: false, code: 'pin', message: 'Wrong PIN.' };
  const name = req.name.trim();
  if (name.length < 1 || name.length > 40) return { ok: false, code: 'name', message: 'Enter your name (up to 40 characters) so they know who woke them.' };

  if (req.kind === 'ring_now' && !p.allowRingNow) return { ok: false, code: 'not_allowed', message: 'This link can only schedule a wake-up, not ring right now.' };
  if (req.kind === 'schedule' && !p.allowSchedule) return { ok: false, code: 'not_allowed', message: 'This link can only ring right now, not schedule.' };

  const fireAt = req.kind === 'ring_now' ? now : req.fireAt ?? NaN;
  if (!Number.isFinite(fireAt)) return { ok: false, code: 'too_soon', message: 'Pick a time.' };
  if (req.kind === 'schedule') {
    if (fireAt < now + 60_000) return { ok: false, code: 'too_soon', message: 'Pick a time at least a minute from now.' };
    if (fireAt > now + 24 * 3600_000) return { ok: false, code: 'too_far', message: 'You can schedule up to 24 hours ahead.' };
  }
  const local = DateTime.fromMillis(fireAt, { zone: p.tz });
  if (!inWindow(minutesOfDay(local), p.windowStart, p.windowEnd)) {
    return { ok: false, code: 'outside_window', message: `They allow wake-ups only between ${describeWindow(p)} (${p.tz}).` };
  }

  const live = history.filter((h) => h.status !== 'cancelled');
  if (req.kind === 'schedule' && live.some((h) => h.kind === 'schedule' && h.status === 'pending' && h.fireAt > now)) {
    return { ok: false, code: 'already_scheduled', message: 'A wake-up is already scheduled with this link. Cancel it first.' };
  }
  const dayStart = DateTime.fromMillis(now, { zone: p.tz }).startOf('day').toMillis();
  const today = live.filter((h) => h.createdAt >= dayStart);
  if (today.length >= p.maxPerDay) {
    return { ok: false, code: 'daily_limit', message: `This link allows ${p.maxPerDay} wake-up${p.maxPerDay === 1 ? '' : 's'} a day. Try again tomorrow.` };
  }
  const last = live.reduce((m, h) => Math.max(m, h.createdAt), 0);
  if (p.cooldownMinutes > 0 && last > 0 && now - last < p.cooldownMinutes * 60_000) {
    const retryAt = last + p.cooldownMinutes * 60_000;
    return { ok: false, code: 'cooldown', message: `Please wait ${Math.ceil((retryAt - now) / 60000)} min before using this link again.`, retryAt };
  }
  return { ok: true, fireAt };
}

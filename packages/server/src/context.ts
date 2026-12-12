import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { DB } from './db.js';
import type { Hub } from './hub.js';
import type { PushSender } from './push.js';
import { sha256 } from './crypto.js';

export interface Config {
  /** Public base URL of the server, used to build wake-link URLs. */
  publicUrl: string;
  /** Extra origins allowed by CORS (desktop and Android app shells). */
  corsOrigins: string[];
  /** Directory with the built web app; null to not serve it. */
  webDir: string | null;
  vapidSubject: string;
  /** Trust X-Forwarded-For (only behind a reverse proxy you control). */
  trustProxy: boolean;
  /** Disable registration (invite-only server). */
  allowSignup: boolean;
}

export interface Ctx {
  db: DB;
  cfg: Config;
  hub: Hub;
  push: PushSender;
  now: () => number;
  ipSalt: string;
}

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const msg = r.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ` : '') + i.message).join('; ');
    throw new HttpError(400, 'invalid', msg);
  }
  return r.data;
}

export const SCOPES = ['alarms:read', 'alarms:write', 'wake:ring', 'links:read'] as const;
export type Scope = (typeof SCOPES)[number];

export interface Principal {
  userId: string;
  deviceId: string | null;
  keyId: string | null;
  /** Sessions have every scope; API keys only theirs. */
  scopes: Set<string>;
  isSession: boolean;
}

const SEEN_EVERY_MS = 5 * 60_000;

export function authenticate(ctx: Ctx, req: FastifyRequest, need?: Scope | 'session'): Principal {
  const h = req.headers.authorization ?? '';
  const tok = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!tok) throw new HttpError(401, 'unauthorized', 'Sign in first.');
  const hash = sha256(tok);
  let p: Principal | null = null;
  if (tok.startsWith('jgs_')) {
    const row = ctx.db.prepare('SELECT user_id, device_id FROM sessions WHERE token_hash = ?').get(hash) as { user_id: string; device_id: string } | undefined;
    if (row) {
      // Coarse on purpose: a write per request would keep the free Postgres backup awake all day.
      ctx.db.prepare('UPDATE devices SET last_seen = ? WHERE id = ? AND last_seen < ?').run(ctx.now(), row.device_id, ctx.now() - SEEN_EVERY_MS);
      p = { userId: row.user_id, deviceId: row.device_id, keyId: null, scopes: new Set(SCOPES), isSession: true };
    }
  } else if (tok.startsWith('jg_live_')) {
    const row = ctx.db.prepare('SELECT id, user_id, scopes FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL').get(hash) as { id: string; user_id: string; scopes: string } | undefined;
    if (row) {
      ctx.db.prepare('UPDATE api_keys SET last_used = ? WHERE id = ? AND (last_used IS NULL OR last_used < ?)').run(ctx.now(), row.id, ctx.now() - SEEN_EVERY_MS);
      p = { userId: row.user_id, deviceId: null, keyId: row.id, scopes: new Set(row.scopes.split(' ')), isSession: false };
    }
  }
  if (!p) throw new HttpError(401, 'unauthorized', 'Your sign-in has expired or the key was revoked.');
  if (need === 'session' && !p.isSession) throw new HttpError(403, 'forbidden', 'This needs a signed-in app, not an API key.');
  if (need && need !== 'session' && !p.scopes.has(need)) throw new HttpError(403, 'forbidden', `This API key lacks the ${need} scope.`);
  return p;
}

export function ipHash(ctx: Ctx, req: FastifyRequest): string {
  return sha256(ctx.ipSalt + (req.ip ?? '')).slice(0, 16);
}

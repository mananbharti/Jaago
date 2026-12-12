import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { kvGet, kvSet, type DB } from './db.js';
import { HttpError, type Config, type Ctx } from './context.js';
import { Hub } from './hub.js';
import type { PushSender } from './push.js';
import { accountRoutes } from './routes/account.js';
import { alarmRoutes } from './routes/alarms.js';
import { linkRoutes } from './routes/links.js';
import { wsRoutes } from './routes/ws.js';

export const DEFAULT_ORIGINS = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost', 'capacitor://localhost', 'https://localhost', 'http://localhost'];

export async function buildApp(opts: { db: DB; cfg: Config; push: PushSender; now?: () => number; logger?: boolean }): Promise<{ app: FastifyInstance; ctx: Ctx }> {
  let ipSalt = kvGet(opts.db, 'ip_salt');
  if (!ipSalt) { ipSalt = randomBytes(16).toString('hex'); kvSet(opts.db, 'ip_salt', ipSalt); }
  const ctx: Ctx = { db: opts.db, cfg: opts.cfg, hub: new Hub(), push: opts.push, now: opts.now ?? Date.now, ipSalt };

  const app = Fastify({ logger: opts.logger ?? false, trustProxy: opts.cfg.trustProxy, bodyLimit: 64 * 1024 });
  const own = new URL(opts.cfg.publicUrl).origin;
  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || origin === own || DEFAULT_ORIGINS.includes(origin) || opts.cfg.corsOrigins.includes(origin)),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });
  await app.register(rateLimit, { global: true, max: 240, timeWindow: '1 minute' });
  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    return payload;
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message, ...err.extra });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status === 429) return reply.code(429).send({ error: 'rate_limited', message: 'Too many requests. Slow down a little.' });
    if (status >= 500) app.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? 'server_error' : 'bad_request', message: status >= 500 ? 'Something went wrong on the server.' : (err as Error).message });
  });

  app.get('/v1/health', async () => ({ ok: true, time: ctx.now() }));
  accountRoutes(app, ctx);
  alarmRoutes(app, ctx);
  linkRoutes(app, ctx);
  wsRoutes(app, ctx);

  if (opts.cfg.webDir && existsSync(opts.cfg.webDir)) {
    const indexHtml = readFileSync(join(opts.cfg.webDir, 'index.html'), 'utf8');
    await app.register(fastifyStatic, { root: opts.cfg.webDir, wildcard: false, setHeaders: (res, path) => {
      if (path.endsWith('sw.js') || path.endsWith('.webmanifest') || path.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      else if (/assets\//.test(path)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } });
    // Single-page app: any other GET that isn't the API returns index.html.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/v1/')) return reply.type('text/html').header('Cache-Control', 'no-cache').send(indexHtml);
      return reply.code(404).send({ error: 'not_found', message: 'Not found.' });
    });
  }
  return { app, ctx };
}

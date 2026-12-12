#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { buildApp } from './app.js';
import { webPushSender } from './push.js';
import { startScheduler } from './scheduler.js';

const env = process.env;
const port = Number(env.PORT ?? 8787);
const dataDir = resolve(env.DATA_DIR ?? './data');
mkdirSync(dataDir, { recursive: true });
const here = dirname(fileURLToPath(import.meta.url));
const db = openDb(join(dataDir, 'jaago.sqlite'));
const cfg = {
  publicUrl: env.PUBLIC_URL ?? `http://localhost:${port}`,
  corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  webDir: env.WEB_DIR ?? resolve(here, '../../web/dist'),
  vapidSubject: env.VAPID_SUBJECT ?? 'mailto:admin@example.com',
  trustProxy: env.TRUST_PROXY === '1',
  allowSignup: env.ALLOW_SIGNUP !== '0',
};
const { app, ctx } = await buildApp({ db, cfg, push: webPushSender(db, cfg.vapidSubject), logger: true });
const stop = startScheduler(ctx);
await app.listen({ port, host: env.HOST ?? '0.0.0.0' });
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => { stop(); ctx.hub.closeAll(); await app.close(); db.close(); process.exit(0); });
}

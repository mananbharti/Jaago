#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { buildApp } from './app.js';
import { webPushSender } from './push.js';
import { startScheduler } from './scheduler.js';
import { startKeepAwake } from './keepawake.js';
import { restoreSnapshot, snapshotPool, startSnapshots } from './snapshot.js';

const env = process.env;
const port = Number(env.PORT ?? 8787);
const dataDir = resolve(env.DATA_DIR ?? './data');
mkdirSync(dataDir, { recursive: true });
const here = dirname(fileURLToPath(import.meta.url));
const dbFile = join(dataDir, 'jaago.sqlite');
const pool = env.DATABASE_URL ? snapshotPool(env.DATABASE_URL) : null;
if (pool) console.log((await restoreSnapshot(pool, dbFile)) ? 'Restored data from DATABASE_URL' : 'No saved data in DATABASE_URL yet, starting fresh');
const db = openDb(dbFile);
const cfg = {
  publicUrl: env.PUBLIC_URL ?? env.RENDER_EXTERNAL_URL ?? `http://localhost:${port}`,
  corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  webDir: env.WEB_DIR ?? resolve(here, '../../web/dist'),
  vapidSubject: env.VAPID_SUBJECT ?? 'mailto:admin@example.com',
  trustProxy: env.TRUST_PROXY === '1',
  allowSignup: env.ALLOW_SIGNUP !== '0',
};
const { app, ctx } = await buildApp({ db, cfg, push: webPushSender(db, cfg.vapidSubject), logger: true });
const stop = startScheduler(ctx);
// On a free host that sleeps (Render sets RENDER_EXTERNAL_URL), stay awake while an alarm is due soon.
const keepAwakeUrl = env.KEEP_AWAKE_URL ?? env.RENDER_EXTERNAL_URL;
const stopAwake = keepAwakeUrl && env.KEEP_AWAKE !== '0' ? startKeepAwake(db, keepAwakeUrl, { log: (m) => app.log.warn(m) }) : () => {};
const snaps = pool ? startSnapshots(db, pool, 5000, (m) => app.log.error(m)) : null;
await app.listen({ port, host: env.HOST ?? '0.0.0.0' });
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    stop();
    stopAwake();
    ctx.hub.closeAll();
    await app.close();
    if (snaps && pool) { snaps.stop(); await snaps.flush(); await snaps.flush(); await pool.end(); }
    db.close();
    process.exit(0);
  });
}

import { existsSync, rmSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import type { DB } from './db.js';

/**
 * Free hosts (Render's free tier) wipe the disk whenever the app restarts or sleeps.
 * With DATABASE_URL set, the whole SQLite file is kept in one Postgres row: restored at boot,
 * saved a few seconds after any change and again on shutdown. One server instance only.
 */
const TABLE = 'jaago_snapshot';

export function snapshotPool(url: string): pg.Pool {
  return new pg.Pool({ connectionString: url, max: 2, idleTimeoutMillis: 30_000 });
}

/** Writes the saved database to `file` before it is opened. Returns true if one was found. */
export async function restoreSnapshot(pool: pg.Pool, file: string): Promise<boolean> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (id INT PRIMARY KEY, data BYTEA NOT NULL, saved_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const r = await pool.query<{ data: Buffer }>(`SELECT data FROM ${TABLE} WHERE id = 1`);
  if (!r.rows[0]) return false;
  for (const f of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f);
  writeFileSync(file, r.rows[0].data);
  return true;
}

export interface Snapshots {
  /** Save now if anything changed since the last save. */
  flush(): Promise<void>;
  stop(): void;
}

export function startSnapshots(db: DB, pool: pg.Pool, everyMs = 5000, log: (m: string) => void = () => {}): Snapshots {
  const changes = db.prepare('SELECT total_changes() AS n');
  let saved = (changes.get() as { n: number }).n;
  let busy: Promise<void> | null = null;

  const save = async () => {
    const now = (changes.get() as { n: number }).n;
    if (now === saved) return;
    const data = db.serialize();
    await pool.query(
      `INSERT INTO ${TABLE} (id, data, saved_at) VALUES (1, $1, now()) ON CONFLICT (id) DO UPDATE SET data = excluded.data, saved_at = now()`,
      [data],
    );
    saved = now;
  };
  const flush = () => {
    busy ??= save().catch((e) => log(`snapshot save failed: ${e instanceof Error ? e.message : e}`)).finally(() => { busy = null; });
    return busy;
  };
  const t = setInterval(() => void flush(), everyMs);
  t.unref();
  return { flush, stop: () => clearInterval(t) };
}

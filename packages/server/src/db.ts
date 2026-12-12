import Database from 'better-sqlite3';

export type DB = Database.Database;

const MIGRATIONS: string[] = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY,
     username TEXT NOT NULL UNIQUE COLLATE NOCASE,
     display_name TEXT NOT NULL,
     pass_hash TEXT NOT NULL,
     tz TEXT NOT NULL DEFAULT 'UTC',
     wakes_paused_until INTEGER,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE devices (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     kind TEXT NOT NULL,
     push_sub TEXT,
     created_at INTEGER NOT NULL,
     last_seen INTEGER NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE alarms (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     id TEXT NOT NULL,
     data TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     deleted INTEGER NOT NULL DEFAULT 0,
     next_fire INTEGER,
     PRIMARY KEY (user_id, id)
   );
   CREATE INDEX alarms_next_fire ON alarms(next_fire) WHERE next_fire IS NOT NULL;
   CREATE TABLE api_keys (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     key_hash TEXT NOT NULL UNIQUE,
     prefix TEXT NOT NULL,
     scopes TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     last_used INTEGER,
     revoked_at INTEGER
   );
   CREATE TABLE links (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     policy TEXT NOT NULL,
     pin_hash TEXT,
     share_status INTEGER NOT NULL DEFAULT 1,
     created_at INTEGER NOT NULL,
     revoked_at INTEGER
   );
   CREATE TABLE wake_events (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     link_id TEXT REFERENCES links(id) ON DELETE SET NULL,
     source TEXT NOT NULL,
     kind TEXT NOT NULL,
     name TEXT NOT NULL,
     message TEXT NOT NULL DEFAULT '',
     fire_at INTEGER NOT NULL,
     status TEXT NOT NULL,
     status_at INTEGER NOT NULL,
     ip_hash TEXT,
     cancel_hash TEXT,
     alarm_id TEXT,
     delivered_to INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX wake_events_link ON wake_events(link_id, created_at);
   CREATE INDEX wake_events_user ON wake_events(user_id, created_at);
   CREATE TABLE pair_codes (
     code_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at INTEGER NOT NULL,
     tries INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE push_log (
     alarm_key TEXT NOT NULL,
     fire_at INTEGER NOT NULL,
     PRIMARY KEY (alarm_key, fire_at)
   );
   CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);`,
];

export function openDb(file: string): DB {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  const version = db.pragma('user_version', { simple: true }) as number;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  return db;
}

export function kvGet(db: DB, k: string): string | undefined {
  return (db.prepare('SELECT v FROM kv WHERE k = ?').get(k) as { v: string } | undefined)?.v;
}

export function kvSet(db: DB, k: string, v: string): void {
  db.prepare('INSERT INTO kv(k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
}

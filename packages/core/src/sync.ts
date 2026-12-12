import type { Alarm } from './schema.js';

export interface MergeResult {
  /** Final set (including tombstones). */
  merged: Alarm[];
  /** Local alarms the server does not have or has older copies of. */
  toPush: Alarm[];
  /** Ids whose local copy was replaced by the remote copy. */
  updatedLocally: string[];
}

/** Last-writer-wins merge by updatedAt; ties keep the remote copy. */
export function mergeAlarms(local: Alarm[], remote: Alarm[]): MergeResult {
  const byId = new Map<string, Alarm>();
  const toPush: Alarm[] = [];
  const updatedLocally: string[] = [];
  const remoteById = new Map(remote.map((a) => [a.id, a]));
  for (const r of remote) byId.set(r.id, r);
  for (const l of local) {
    const r = remoteById.get(l.id);
    if (!r || l.updatedAt > r.updatedAt) {
      byId.set(l.id, l);
      toPush.push(l);
    } else if (r.updatedAt > l.updatedAt || JSON.stringify(r) !== JSON.stringify(l)) {
      updatedLocally.push(l.id);
    }
  }
  for (const r of remote) if (!local.some((l) => l.id === r.id)) updatedLocally.push(r.id);
  return { merged: [...byId.values()], toPush, updatedLocally };
}

/** Drop tombstones older than `maxAgeMs`. */
export function pruneTombstones(alarms: Alarm[], now: number, maxAgeMs = 30 * 24 * 3600_000): Alarm[] {
  return alarms.filter((a) => !a.deleted || now - a.updatedAt < maxAgeMs);
}

/** Small typed wrappers over localStorage (settings, alarms) and IndexedDB (sounds, recordings, photos). */
const P = 'jaago:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(P + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(P + key, JSON.stringify(value));
  } catch (e) {
    console.warn('Could not save', key, e);
  }
}

export function remove(key: string): void {
  localStorage.removeItem(P + key);
}

// ---------- IndexedDB ----------
type StoreName = 'sounds' | 'recordings' | 'photos';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open('jaago', 1);
      r.onupgradeneeded = () => {
        for (const s of ['sounds', 'recordings', 'photos']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbp;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const req = fn(d.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  }));
}

export const idb = {
  get: <T>(store: StoreName, key: string) => tx<T | undefined>(store, 'readonly', (s) => s.get(key)),
  put: (store: StoreName, key: string, value: unknown) => tx<IDBValidKey>(store, 'readwrite', (s) => s.put(value, key)),
  del: (store: StoreName, key: string) => tx<undefined>(store, 'readwrite', (s) => s.delete(key)),
  keys: (store: StoreName) => tx<string[]>(store, 'readonly', (s) => s.getAllKeys()),
};

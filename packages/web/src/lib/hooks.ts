import { useEffect, useState } from 'react';

/** Current time, refreshed on the minute boundary (or every `everyMs`). */
export function useNow(everyMs = 0): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let t: number;
    const schedule = () => {
      const wait = everyMs || 60_000 - (Date.now() % 60_000) + 20;
      t = window.setTimeout(() => { setNow(Date.now()); schedule(); }, wait);
    };
    schedule();
    const vis = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', vis);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', vis); };
  }, [everyMs]);
  return now;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: Error | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn().then((d) => { if (live) { setData(d); setError(null); } }, (e) => live && setError(e)).finally(() => live && setLoading(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, loading, reload: () => setN((x) => x + 1) };
}

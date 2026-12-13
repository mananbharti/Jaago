import { useState, useSyncExternalStore } from 'react';
import { Sheet } from './ui';

/** In-app replacements for window.confirm and window.prompt, which look out of place and are blocked in some webviews. */
type Req =
  | { kind: 'confirm'; title: string; body: string; ok: string; danger?: boolean; resolve: (v: boolean) => void }
  | { kind: 'text'; title: string; label: string; value: string; ok: string; maxLength: number; hint?: string; resolve: (v: string | null) => void };

let current: Req | null = null;
const subs = new Set<() => void>();
const set = (r: Req | null) => { current = r; subs.forEach((f) => f()); };

export function askConfirm(o: { title: string; body: string; ok: string; danger?: boolean }): Promise<boolean> {
  current?.kind === 'confirm' ? current.resolve(false) : current?.resolve(null);
  return new Promise((resolve) => set({ kind: 'confirm', ...o, resolve }));
}

export function askText(o: { title: string; label: string; value: string; ok?: string; maxLength?: number; hint?: string }): Promise<string | null> {
  current?.kind === 'confirm' ? current.resolve(false) : current?.resolve(null);
  return new Promise((resolve) => set({ kind: 'text', ok: 'Save', maxLength: 40, ...o, resolve }));
}

export function Dialogs() {
  const r = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => current, () => current);
  if (!r) return null;
  return r.kind === 'confirm' ? <ConfirmSheet r={r} /> : <TextSheet r={r} />;
}

function ConfirmSheet({ r }: { r: Extract<Req, { kind: 'confirm' }> }) {
  const done = (v: boolean) => { set(null); r.resolve(v); };
  return (
    <Sheet title={r.title} onClose={() => done(false)}>
      <div className="stack">
        <p style={{ margin: 0 }}>{r.body}</p>
        <div className="row">
          <button className="btn btn-quiet grow" onClick={() => done(false)}>Cancel</button>
          <button className={`btn grow ${r.danger ? 'btn-danger' : 'btn-primary'}`} data-autofocus onClick={() => done(true)}>{r.ok}</button>
        </div>
      </div>
    </Sheet>
  );
}

function TextSheet({ r }: { r: Extract<Req, { kind: 'text' }> }) {
  const [v, setV] = useState(r.value);
  const done = (out: string | null) => { set(null); r.resolve(out); };
  const ok = v.trim().length > 0;
  return (
    <Sheet title={r.title} onClose={() => done(null)}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ok) done(v.trim()); }}>
        <label className="field"><span>{r.label}</span><input className="input" data-autofocus value={v} maxLength={r.maxLength} onChange={(e) => setV(e.target.value)} /></label>
        {r.hint && <p className="hint" style={{ margin: 0 }}>{r.hint}</p>}
        <div className="row">
          <button type="button" className="btn btn-quiet grow" onClick={() => done(null)}>Cancel</button>
          <button className="btn btn-primary grow" disabled={!ok}>{r.ok}</button>
        </div>
      </form>
    </Sheet>
  );
}

import { useEffect, useRef } from 'react';
import type { Clock } from '../lib/format';

const H = 52;

function Column({ items, index, onIndex, label, width }: { items: string[]; index: number; onIndex: (i: number) => void; label: string; width: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const settling = useRef<number | null>(null);
  const programmatic = useRef(false);

  useEffect(() => {
    const el = ref.current!;
    if (Math.round(el.scrollTop / H) !== index) {
      programmatic.current = true;
      el.scrollTo({ top: index * H, behavior: el.dataset.ready ? 'smooth' : 'auto' });
      window.setTimeout(() => { programmatic.current = false; }, 350);
    }
    el.dataset.ready = '1';
  }, [index]);

  const onScroll = () => {
    if (settling.current) clearTimeout(settling.current);
    settling.current = window.setTimeout(() => {
      if (programmatic.current) return;
      const i = Math.max(0, Math.min(items.length - 1, Math.round(ref.current!.scrollTop / H)));
      if (i !== index) onIndex(i);
    }, 90);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : e.key === 'PageUp' ? -5 : e.key === 'PageDown' ? 5 : 0;
    if (!step) return;
    e.preventDefault();
    onIndex((index + step + items.length) % items.length);
  };

  return (
    <div
      className="wheel-col" ref={ref} onScroll={onScroll} onKeyDown={onKey} tabIndex={0} style={{ width }}
      role="spinbutton" aria-label={label} aria-valuenow={index} aria-valuetext={items[index]} aria-valuemin={0} aria-valuemax={items.length - 1}
    >
      <div style={{ height: H * 2 }} />
      {items.map((it, i) => (
        <div key={it + i} className={`wheel-item num${i === index ? ' on' : ''}`} onClick={() => onIndex(i)}>{it}</div>
      ))}
      <div style={{ height: H * 2 }} />
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Scroll wheels for HH:MM. Arrow keys work; scrolling snaps to one value. */
export function TimeWheel({ value, onChange, clock }: { value: string; onChange: (v: string) => void; clock: Clock }) {
  const [h, m] = value.split(':').map(Number) as [number, number];
  const set = (hh: number, mm: number) => onChange(`${pad(hh)}:${pad(mm)}`);
  const minutes = Array.from({ length: 60 }, (_, i) => pad(i));
  if (clock === '24h') {
    return (
      <div className="wheel">
        <div className="wheel-band" aria-hidden="true" />
        <Column label="Hour" width={96} items={Array.from({ length: 24 }, (_, i) => pad(i))} index={h} onIndex={(i) => set(i, m)} />
        <div className="wheel-colon num" aria-hidden="true">:</div>
        <Column label="Minute" width={96} items={minutes} index={m} onIndex={(i) => set(h, i)} />
      </div>
    );
  }
  const pm = h >= 12;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return (
    <div className="wheel">
      <div className="wheel-band" aria-hidden="true" />
      <Column label="Hour" width={88} items={Array.from({ length: 12 }, (_, i) => String(i + 1))} index={h12 - 1} onIndex={(i) => set(((i + 1) % 12) + (pm ? 12 : 0), m)} />
      <div className="wheel-colon num" aria-hidden="true">:</div>
      <Column label="Minute" width={88} items={minutes} index={m} onIndex={(i) => set(h, i)} />
      <Column label="AM or PM" width={72} items={['AM', 'PM']} index={pm ? 1 : 0} onIndex={(i) => set((h % 12) + (i === 1 ? 12 : 0), m)} />
    </div>
  );
}

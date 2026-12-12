import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Bot, UserRound, SkipForward, Copy, Play, Trash2, CalendarX } from 'lucide-react';
import { describeRepeat, nextFire, type Alarm } from '@jaago/core';
import { DateTime } from 'luxon';
import { Switch } from './ui';
import { MISSION_META } from './icons';
import { splitTime, relDay } from '../lib/format';
import { createAlarm, deleteAlarm, skipNext, testRing, updateAlarm, useStore } from '../lib/store';

export function AlarmCard({ alarm, onOpen, now }: { alarm: Alarm; onOpen: () => void; now: number }) {
  const clock = useStore((s) => s.settings.clock);
  const t = splitTime(alarm.time, clock);
  const next = nextFire(alarm, now);
  const [menu, setMenu] = useState(false);
  const off = !alarm.enabled;
  const repeat = describeRepeat(alarm.repeat, alarm.date);
  const when = next && alarm.repeat.length === 0 ? relDay(next, now) : null;
  const skipping = alarm.skipDate ? DateTime.fromISO(alarm.skipDate).toFormat('ccc d LLL') : null;

  return (
    <article className={`alarm-card card${off ? ' off' : ''}`}>
      <button className="alarm-hit" onClick={onOpen} aria-label={`Edit alarm ${alarm.label || ''} ${t.main} ${t.suffix}`} />
      <div className="alarm-time">
        <span className="num big">{t.main}</span>
        {t.suffix && <span className="ampm">{t.suffix}</span>}
      </div>
      <div className="alarm-meta">
        <div className="alarm-label">
          {alarm.source === 'ai' && <span className="tag ember" title={alarm.sourceNote}><Bot />AI</span>}
          {alarm.source === 'link' && <span className="tag ember" title={alarm.sourceNote}><UserRound />{alarm.sourceNote.split(' via ')[0]}</span>}
          <span className="grow ellipsis">{alarm.label || (alarm.missions.length ? 'Alarm' : 'Gentle alarm')}</span>
        </div>
        <div className="alarm-sub">
          <span>{when ? `Once, ${when}` : repeat}</span>
          {skipping && <span className="skip"><CalendarX />Skipping {skipping}</span>}
          {alarm.missions.length > 0 && (
            <span className="glyphs" aria-label={`Missions: ${alarm.missions.map((m) => MISSION_META[m.type].name).join(', ')}`}>
              {alarm.missions.map((m, i) => { const I = MISSION_META[m.type].icon; return <I key={i} aria-hidden="true" />; })}
            </span>
          )}
        </div>
      </div>
      <div className="alarm-actions">
        <button className="icon-btn" aria-label="More actions" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><MoreHorizontal /></button>
        <Switch checked={alarm.enabled} label={`Alarm ${t.main} ${t.suffix} on`} onChange={(v) => updateAlarm(alarm.id, { enabled: v, ...(v ? {} : { skipDate: null }) })} />
      </div>
      {menu && <CardMenu alarm={alarm} onClose={() => setMenu(false)} />}
    </article>
  );
}

function CardMenu({ alarm, onClose }: { alarm: Alarm; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    ref.current?.querySelector('button')?.focus();
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  const act = (fn: () => void) => () => { fn(); onClose(); };
  const { id: _id, updatedAt: _u, source: _s, sourceNote: _n, deleted: _d, ...fields } = alarm;
  return (
    <div className="menu" ref={ref} role="menu">
      {alarm.repeat.length > 0 && alarm.enabled && (
        <button role="menuitem" onClick={act(() => skipNext(alarm.id))}><SkipForward />{alarm.skipDate ? 'Undo skip' : 'Skip next ring'}</button>
      )}
      <button role="menuitem" onClick={act(() => testRing(alarm))}><Play />Test it now</button>
      <button role="menuitem" onClick={act(() => createAlarm({ ...fields, label: fields.label ? `${fields.label} (copy)`.slice(0, 60) : '' }))}><Copy />Duplicate</button>
      <button role="menuitem" className="danger" onClick={act(() => deleteAlarm(alarm.id))}><Trash2 />Delete</button>
    </div>
  );
}

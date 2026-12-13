import { useEffect, useMemo, useState } from 'react';
import { Plus, AlarmClockOff, MoonStar, TriangleAlert, Coffee } from 'lucide-react';
import { DateTime } from 'luxon';
import { describeNext, liveAlarms, quickNap, useStore } from '../lib/store';
import { firstName, greeting } from '../lib/personal';
import { useNow } from '../lib/hooks';
import { cyclesText, splitTime, hhmmFromMs, relDay } from '../lib/format';
import { AlarmCard } from '../components/AlarmCard';
import { AlarmEditor } from './AlarmEditor';
import { platform } from '../platform';

export function AlarmsScreen({ onNightstand }: { onNightstand: () => void }) {
  const now = useNow();
  const alarms = useStore((s) => s.alarms);
  const conn = useStore((s) => s.conn);
  const clock = useStore((s) => s.settings.clock);
  const naps = useStore((s) => s.settings.naps);
  const missed = useStore((s) => s.missed);
  const callMe = useStore((s) => s.settings.callMe);
  const account = useStore((s) => s.session?.displayName);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  useEffect(() => { const f = () => setEditing('new'); addEventListener('jaago:new-alarm', f); return () => removeEventListener('jaago:new-alarm', f); }, []);

  const list = useMemo(() => liveAlarms().sort((a, b) => a.time.localeCompare(b.time) || a.label.localeCompare(b.label)), [alarms]);
  const next = describeNext(now);
  const t = next ? splitTime(hhmmFromMs(next.at), clock) : null;
  const day = next ? relDay(next.at, now) : '';

  return (
    <div className="page">
      <div className="home-top">
        <span className="home-greet"><strong>{greeting(DateTime.fromMillis(now).hour, firstName(callMe, account))}</strong><span>{DateTime.fromMillis(now).toFormat('cccc, d LLLL')}</span></span>
        <span className={`conn ${conn}`} title={conn === 'local' ? 'Alarms are kept on this device only' : undefined}>
          <i aria-hidden="true" />
          {conn === 'online' ? 'Synced' : conn === 'connecting' ? 'Connecting' : conn === 'offline' ? 'Offline, will sync' : 'On this device'}
        </span>
      </div>

      {next && t ? (
        <section className="hero" aria-live="polite">
          <div className="hero-time"><span className="num">{t.main}</span>{t.suffix && <span className="ampm">{t.suffix}</span>}</div>
          <p>
            You’ll be up in <strong>{next.inText}</strong>{day !== 'today' && day !== 'tomorrow' ? ` (${day})` : ''}
            {next.at - now < 14 * 3600_000 && next.at - now > 90 * 60_000 ? <>, about {cyclesText(next.at - now)} if you sleep now.</> : '.'}
          </p>
        </section>
      ) : (
        <section className="hero hero-empty">
          <div className="hero-time"><span className="num">--:--</span></div>
          <p>No alarm is on. Set one, or take a quick nap below.</p>
        </section>
      )}

      {platform.kind === 'web' && list.some((a) => a.enabled) && (
        <div className="banner" style={{ marginBottom: 12 }}>
          <MoonStar />
          <div className="grow">
            <div>A browser can only ring while this page is open.</div>
            <button className="btn btn-sm btn-quiet" style={{ marginTop: 8 }} onClick={onNightstand}>Start Nightstand mode</button>
          </div>
        </div>
      )}
      {missed.length > 0 && (
        <div className="banner bad" style={{ marginBottom: 12 }}>
          <TriangleAlert />
          <div>Missed while this page was closed: {missed.map((m) => m.label).join(', ')}.</div>
        </div>
      )}

      <div className="naps" role="group" aria-label="Quick nap">
        {naps.map((m) => (
          <button key={m} className="chip" onClick={() => quickNap(m)}><Coffee />Nap {m} min</button>
        ))}
      </div>

      <div className="section">
        <h2>Alarms</h2>
        <button className="btn btn-primary fab" onClick={() => setEditing('new')}><Plus />New alarm</button>
      </div>
      {list.length === 0 ? (
        <div className="empty card">
          <AlarmClockOff />
          <strong>Nothing set yet</strong>
          <span>Your first alarm takes about ten seconds.</span>
          <button className="btn btn-primary" style={{ marginTop: 6 }} onClick={() => setEditing('new')}><Plus />Set an alarm</button>
        </div>
      ) : (
        <div className="alarm-list">
          {list.map((a) => <AlarmCard key={a.id} alarm={a} now={now} onOpen={() => setEditing(a.id)} />)}
        </div>
      )}

      {editing && <AlarmEditor id={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

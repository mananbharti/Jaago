import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import { AlarmClock, BellRing, Check, Clock3, Loader2, X } from 'lucide-react';
import { Api, ApiError, type PublicLink } from '../lib/api';
import { load, save, remove } from '../lib/storage';
import { BrandMark } from '../components/icons';
import { defaultClock, fmtTime } from '../lib/format';

/** The page a friend opens. It never shows the owner's alarms or devices, only what the link allows. */
const client = new Api('');
type Sent = { eventId: string; cancelToken: string; fireAt: number; kind: 'ring_now' | 'schedule'; status: string; shared: boolean };

const STATUS_TEXT: Record<string, string> = {
  pending: 'Sending…', delivered: 'Their alarm is ringing.', rung: 'Their alarm is ringing.', scheduled: 'Alarm set.',
  snoozed: 'They hit snooze. It rings again in a few minutes.', dismissed: 'They’re up. Mission done.', missed: 'No answer. The alarm stopped by itself after 30 minutes.',
  cancelled: 'Cancelled.', failed: 'None of their devices were reachable.',
};

export function WakerPage({ token }: { token: string }) {
  const clock = defaultClock();
  const [info, setInfo] = useState<PublicLink | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [name, setName] = useState(load<string>('waker:name', ''));
  const [message, setMessage] = useState('');
  const [pin, setPin] = useState('');
  const [mode, setMode] = useState<'ring_now' | 'schedule'>('ring_now');
  const [time, setTime] = useState('07:00');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent | null>(load<Sent | null>(`waker:${token}`, null));

  useEffect(() => {
    document.title = 'Wake someone up · Jaago';
    client.publicLink(token).then((i) => { setInfo(i); if (!i.allowRingNow) setMode('schedule'); setTime(i.window.start); }).catch((e) => setLoadErr(e instanceof ApiError && e.status === 404 ? 'This link doesn’t work. It may have been deleted or replaced.' : (e as Error).message));
  }, [token]);

  // Follow what happened, if the owner chose to share it.
  useEffect(() => {
    if (!sent || !sent.shared || ['dismissed', 'missed', 'cancelled', 'failed'].includes(sent.status)) return;
    const t = setInterval(async () => {
      try {
        const s = await client.wakeStatus(token, sent.eventId, sent.cancelToken);
        const next = { ...sent, status: s.status, shared: s.statusShared };
        setSent(next); save(`waker:${token}`, next);
      } catch { /* keep trying */ }
    }, 5000);
    return () => clearInterval(t);
  }, [sent, token]);

  const fireAtFor = (hhmm: string, tz: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    let d = DateTime.now().setZone(tz).set({ hour: h, minute: m, second: 0, millisecond: 0 });
    if (d.toMillis() <= Date.now()) d = d.plus({ days: 1 });
    return d.toMillis();
  };

  const send = async () => {
    if (!info) return;
    setErr(null);
    if (!name.trim()) return setErr('Add your name so they know who woke them.');
    if (info.needsPin && !pin) return setErr('This link needs the PIN they gave you.');
    setBusy(true);
    try {
      const fireAt = mode === 'schedule' ? fireAtFor(time, info.tz) : undefined;
      const r = await client.wake(token, { kind: mode, fireAt, name: name.trim(), message: message.trim() || undefined, pin: pin || undefined });
      save('waker:name', name.trim());
      const s: Sent = { eventId: r.eventId, cancelToken: r.cancelToken, fireAt: r.fireAt, kind: mode, status: r.status, shared: true };
      setSent(s); save(`waker:${token}`, s);
    } catch (e) {
      const ae = e as ApiError;
      const retry = typeof ae.extra?.retryAt === 'number' ? ` Try again at ${DateTime.fromMillis(ae.extra.retryAt as number).toFormat(clock === '12h' ? 'h:mm a' : 'HH:mm')}.` : '';
      setErr((ae.message || 'Something went wrong.') + retry);
    } finally { setBusy(false); }
  };

  const cancel = async () => {
    if (!sent) return;
    try { await client.cancelWake(token, sent.eventId, sent.cancelToken); const s = { ...sent, status: 'cancelled' }; setSent(s); save(`waker:${token}`, s); }
    catch (e) { setErr((e as Error).message); }
  };

  return (
    <div className="waker">
      <header className="waker-head"><BrandMark size={26} /><span>Jaago</span></header>
      {loadErr ? <div className="card waker-card"><h1>Link not working</h1><p className="hint">{loadErr}</p></div>
        : !info ? <div className="waker-loading"><Loader2 className="spin" /></div>
        : sent ? (
          <div className="card waker-card">
            <div className={`waker-status s-${sent.status}`}>{sent.status === 'dismissed' ? <Check /> : sent.status === 'cancelled' || sent.status === 'failed' ? <X /> : sent.kind === 'schedule' ? <Clock3 /> : <BellRing className="shake" />}</div>
            <h1>{sent.kind === 'schedule' ? `Alarm for ${info.owner}` : `Waking ${info.owner}`}</h1>
            <p className="waker-big">{sent.kind === 'schedule' && sent.status === 'scheduled' ? `${fmtTime(DateTime.fromMillis(sent.fireAt).setZone(info.tz).toFormat('HH:mm'), clock)} their time, ${DateTime.fromMillis(sent.fireAt).setZone(info.tz).toRelativeCalendar()}` : STATUS_TEXT[sent.status] ?? sent.status}</p>
            {!sent.shared && <p className="hint">{info.owner} keeps whether they woke up private.</p>}
            {err && <p className="banner bad">{err}</p>}
            <div className="row">
              {sent.kind === 'schedule' && sent.status === 'scheduled' && <button className="btn btn-quiet grow" onClick={() => void cancel()}>Cancel this alarm</button>}
              <button className="btn btn-ghost grow" onClick={() => { remove(`waker:${token}`); setSent(null); setErr(null); }}>Done</button>
            </div>
          </div>
        ) : !info.active ? (
          <div className="card waker-card"><h1>This link has ended</h1><p className="hint">Ask {info.owner} for a new one.</p></div>
        ) : (
          <div className="card waker-card stack">
            <h1>Wake up {info.owner}</h1>
            <p className="hint">It’s {fmtTime(info.ownerLocalTime, clock)} for them. This link works {info.window.text}.</p>
            {info.allowRingNow && info.allowSchedule && (
              <div className="seg" role="radiogroup" aria-label="What to do">
                <button role="radio" aria-checked={mode === 'ring_now'} className={mode === 'ring_now' ? 'on' : ''} onClick={() => setMode('ring_now')}><BellRing />Ring now</button>
                <button role="radio" aria-checked={mode === 'schedule'} className={mode === 'schedule' ? 'on' : ''} onClick={() => setMode('schedule')}><AlarmClock />Set an alarm</button>
              </div>
            )}
            {mode === 'ring_now' && info.ringNowAvailable !== true && <p className="banner">{info.ringNowAvailable.message}</p>}
            {mode === 'schedule' && (
              <label className="field"><span>Time, their clock ({info.tz})</span><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
            )}
            <label className="field"><span>Your name</span><input className="input" value={name} maxLength={40} autoComplete="name" onChange={(e) => setName(e.target.value)} placeholder="So they know it’s you" /></label>
            <label className="field"><span>Message on their screen (optional)</span><input className="input" value={message} maxLength={120} onChange={(e) => setMessage(e.target.value)} placeholder="Bhai uth ja, class at 9" /></label>
            {info.needsPin && <label className="field"><span>PIN</span><input className="input" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></label>}
            {err && <p className="banner bad" role="alert">{err}</p>}
            <button className="btn btn-primary btn-block big" disabled={busy || (mode === 'ring_now' && info.ringNowAvailable !== true)} onClick={() => void send()}>
              {busy ? <Loader2 className="spin" /> : mode === 'ring_now' ? <BellRing /> : <AlarmClock />}
              {mode === 'ring_now' ? `Ring ${info.owner} now` : `Set alarm for ${fmtTime(time, clock)}`}
            </button>
            <p className="hint">{info.owner} decides who can use this link and when, and can switch it off any time.</p>
          </div>
        )}
      <footer className="waker-foot">Jaago: an alarm your friends can ring.</footer>
    </div>
  );
}

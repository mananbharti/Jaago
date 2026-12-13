import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import QRCode from 'qrcode';
import { BellRing, CalendarClock, Copy, KeyRound, Link2, MoreHorizontal, PauseCircle, Plus, RefreshCw, Share2, ShieldCheck, Trash2, UserRound, Bot } from 'lucide-react';
import { SOUNDS, type WakeLinkPolicyInput } from '@jaago/core';
import { api, toast, updateSession, useStore } from '../lib/store';
import { ApiError, type WakeEvent, type WakeLink } from '../lib/api';
import { load, save } from '../lib/storage';
import { useAsync, useNow } from '../lib/hooks';
import { fmtMs, fmtTime, localZone, relDay } from '../lib/format';
import { Row, Section, Seg, Sheet, Stepper, Switch, copyText } from '../components/ui';
import { askConfirm } from '../components/Dialogs';

/** The server keeps only a hash of each link's secret, so the full link lives on the device that made it. */
const urls = () => load<Record<string, string>>('linkUrls', {});
const rememberUrl = (id: string, url: string) => save('linkUrls', { ...urls(), [id]: url });

export function FriendsScreen({ onSignIn }: { onSignIn: () => void }) {
  const session = useStore((s) => s.session);
  if (!session) {
    return (
      <div className="page">
        <header className="page-head"><h1>Wake links</h1></header>
        <div className="empty">
          <Link2 className="empty-icon" />
          <h2>Let a friend wake you</h2>
          <p>Make a link and send it to someone you trust. When you sleep through calls, they open it and ring your laptop or phone. You decide the hours, how often, and you can switch it off any time.</p>
          <p className="hint">Links go through a Jaago server, so you need an account.</p>
          <button className="btn btn-primary" onClick={onSignIn}>Sign in or create an account</button>
        </div>
      </div>
    );
  }
  return <Friends />;
}

function Friends() {
  const session = useStore((s) => s.session)!;
  const clock = useStore((s) => s.settings.clock);
  const links = useAsync(() => api().links(), []);
  const events = useAsync(() => api().events(), []);
  const now = useNow(30_000);
  const [edit, setEdit] = useState<WakeLink | 'new' | null>(null);
  const [share, setShare] = useState<{ link: WakeLink; url: string } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const paused = session.wakesPausedUntil && session.wakesPausedUntil > now ? session.wakesPausedUntil : null;
  const live = (links.data ?? []).filter((l) => !l.revokedAt);

  const pause = async (until: number | null) => {
    try { const me = await api().updateMe({ wakesPausedUntil: until }); updateSession({ wakesPausedUntil: me.wakesPausedUntil }); toast(until ? `Wake links paused until ${fmtMs(until, clock)}, ${relDay(until)}` : 'Wake links are on again'); }
    catch (e) { toast((e as Error).message, { tone: 'bad' }); }
  };
  const rotate = async (l: WakeLink) => {
    if (!(await askConfirm({ title: 'Make a new link?', body: `The old link for “${l.policy.label}” stops working, and you’ll need to share the new one.`, ok: 'Make new link' }))) return;
    try { const r = await api().rotateLink(l.id); rememberUrl(l.id, r.url); setShare(r); links.reload(); } catch (e) { toast((e as Error).message, { tone: 'bad' }); }
  };
  const revoke = async (l: WakeLink) => {
    if (!(await askConfirm({ title: `Delete “${l.policy.label}”?`, body: 'Anyone with this link can no longer wake you. Wakes already scheduled through it are cancelled.', ok: 'Delete link', danger: true }))) return;
    try { await api().revokeLink(l.id); links.reload(); toast('Link deleted'); } catch (e) { toast((e as Error).message, { tone: 'bad' }); }
  };
  const openShare = (l: WakeLink) => {
    const u = urls()[l.id];
    if (u) setShare({ link: l, url: u }); else void rotate(l);
  };

  return (
    <div className="page">
      <header className="page-head row between">
        <div><h1>Wake links</h1><p className="hint">People and assistants you let wake you.</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setEdit('new')}><Plus />New link</button>
      </header>

      <div className={`card pause-card${paused ? ' on' : ''}`}>
        <PauseCircle />
        <div className="grow">
          <strong>{paused ? 'Wake links are paused' : 'Wake links are on'}</strong>
          <p className="hint">{paused ? `Nobody can ring you until ${fmtMs(paused, clock)}, ${relDay(paused)}.` : 'Pause them when you want to sleep in, without deleting anything.'}</p>
        </div>
        {paused ? <button className="btn btn-sm btn-quiet" onClick={() => void pause(null)}>Resume</button> : (
          <button className="btn btn-sm btn-quiet" onClick={() => void pause(DateTime.now().plus({ days: 1 }).set({ hour: 12, minute: 0, second: 0, millisecond: 0 }).toMillis())}>Until noon tomorrow</button>
        )}
      </div>

      <Section title="Your links">
        {links.loading && !links.data ? <p className="hint">Loading…</p> : links.error ? <p className="banner bad">{links.error.message}</p> : live.length === 0 ? (
          <div className="card empty-inline">
            <p><strong>No links yet.</strong> A link lets someone ring you now, or set an alarm for you, only inside the hours you allow.</p>
            <button className="btn btn-quiet" onClick={() => setEdit('new')}><Plus />Make your first link</button>
          </div>
        ) : (
          <ul className="list card">
            {live.map((l) => (
              <li key={l.id} className="link-row">
                <button className="link-main" onClick={() => openShare(l)}>
                  <span className="link-title">{l.policy.label}</span>
                  <span className="hint">
                    {fmtTime(l.policy.windowStart, clock)} to {fmtTime(l.policy.windowEnd, clock)}
                    {' · '}{l.policy.allowRingNow && l.policy.allowSchedule ? 'ring now or schedule' : l.policy.allowRingNow ? 'ring now only' : 'schedule only'}
                    {' · '}{l.policy.maxPerDay} a day
                  </span>
                  <span className="tags">
                    {l.hasPin && <span className="tag"><KeyRound />PIN</span>}
                    {l.policy.useMission && <span className="tag"><ShieldCheck />Mission</span>}
                    {l.policy.expiresAt && <span className={`tag${l.policy.expiresAt < now ? ' bad' : ''}`}>{l.policy.expiresAt < now ? 'Expired' : `Ends ${relDay(l.policy.expiresAt)}`}</span>}
                    <span className="tag">{l.uses ? `Used ${l.uses}×${l.lastUsedAt ? `, last ${relDay(l.lastUsedAt)}` : ''}` : 'Not used yet'}</span>
                  </span>
                </button>
                <div className="menu-wrap">
                  <button className="icon-btn" aria-label={`More for ${l.policy.label}`} aria-expanded={menu === l.id} onClick={() => setMenu(menu === l.id ? null : l.id)}><MoreHorizontal /></button>
                  {menu === l.id && (
                    <div className="menu" role="menu" onClick={() => setMenu(null)}>
                      <button role="menuitem" onClick={() => openShare(l)}><Share2 />Share</button>
                      <button role="menuitem" onClick={() => setEdit(l)}><CalendarClock />Edit rules</button>
                      <button role="menuitem" onClick={() => void rotate(l)}><RefreshCw />Make a new link</button>
                      <button role="menuitem" className="danger" onClick={() => void revoke(l)}><Trash2 />Delete</button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Who woke you" aside={<button className="btn btn-ghost btn-sm" onClick={events.reload}>Refresh</button>}>
        {(events.data ?? []).length === 0 ? <p className="hint">When someone uses a link or an assistant rings you, it shows up here.</p> : (
          <ul className="list card">
            {(events.data ?? []).slice(0, 30).map((e) => <EventRow key={e.id} e={e} />)}
          </ul>
        )}
      </Section>

      <p className="hint">Every link has its own hours, daily limit and cooldown, checked by the server, so a link can’t be used to keep you up at night. A friend never sees your other alarms, devices or account.</p>

      {edit && <LinkEditor link={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={(r) => { setEdit(null); links.reload(); if (r) { rememberUrl(r.link.id, r.url); setShare(r); } }} />}
      {share && <ShareSheet {...share} onClose={() => setShare(null)} />}
    </div>
  );
}

const STATUS: Record<string, string> = { pending: 'Waiting', scheduled: 'Scheduled', delivered: 'Sent', rung: 'Rang', snoozed: 'Snoozed', dismissed: 'Woke up', missed: 'No answer', cancelled: 'Cancelled', failed: 'Not delivered' };

function EventRow({ e }: { e: WakeEvent }) {
  const clock = useStore((s) => s.settings.clock);
  const Icon = e.source === 'api' ? Bot : UserRound;
  return (
    <li className="event-row">
      <Icon className="muted-icon" />
      <span className="grow">
        <strong>{e.name}</strong> {e.kind === 'ring_now' ? 'rang you' : `set an alarm for ${fmtMs(e.fireAt, clock)}`}
        <span className="hint block">{relDay(e.createdAt)}, {fmtMs(e.createdAt, clock)}{e.linkLabel ? ` · ${e.linkLabel}` : ''}{e.message ? ` · “${e.message}”` : ''}</span>
      </span>
      <span className={`tag status-${e.status}`}>{STATUS[e.status] ?? e.status}</span>
    </li>
  );
}

const EXPIRY = [{ value: 0, label: 'Never' }, { value: 1, label: '1 day' }, { value: 7, label: '1 week' }, { value: 30, label: '1 month' }];

function LinkEditor({ link, onClose, onSaved }: { link: WakeLink | null; onClose: () => void; onSaved: (r: { link: WakeLink; url: string } | null) => void }) {
  const p = link?.policy;
  const [label, setLabel] = useState(p?.label ?? '');
  const [start, setStart] = useState(p?.windowStart ?? '05:00');
  const [end, setEnd] = useState(p?.windowEnd ?? '11:00');
  const [ringNow, setRingNow] = useState(p?.allowRingNow ?? true);
  const [schedule, setSchedule] = useState(p?.allowSchedule ?? true);
  const [maxPerDay, setMax] = useState(p?.maxPerDay ?? 3);
  const [cooldown, setCooldown] = useState(p?.cooldownMinutes ?? 10);
  const [expiryDays, setExpiry] = useState(0);
  const [useMission, setMission] = useState(p?.useMission ?? true);
  const [sound, setSound] = useState(p?.sound ?? 'klaxon');
  const [pinOn, setPinOn] = useState(link?.hasPin ?? false);
  const [pin, setPin] = useState('');
  const [shareStatus, setShareStatus] = useState(link?.shareStatus ?? true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setErr(null);
    if (!label.trim()) return setErr('Give the link a name, like who it’s for.');
    if (!ringNow && !schedule) return setErr('Allow at least one: ring now, or set an alarm.');
    if (pinOn && !link?.hasPin && !/^\d{4,8}$/.test(pin)) return setErr('The PIN is 4 to 8 digits.');
    if (pinOn && pin && !/^\d{4,8}$/.test(pin)) return setErr('The PIN is 4 to 8 digits.');
    const policy: Partial<WakeLinkPolicyInput> & { label: string } = {
      label: label.trim(), windowStart: start, windowEnd: end, allowRingNow: ringNow, allowSchedule: schedule, maxPerDay, cooldownMinutes: cooldown, useMission, sound, tz: localZone(),
      ...(expiryDays ? { expiresAt: Date.now() + expiryDays * 86_400_000 } : link ? {} : { expiresAt: null }),
    };
    const pinField = !pinOn ? null : pin ? pin : undefined;
    setBusy(true);
    try {
      if (link) { await api().updateLink(link.id, { policy, ...(pinField !== undefined ? { pin: pinField } : {}), shareStatus }); onSaved(null); toast('Link updated'); }
      else onSaved(await api().createLink({ policy, pin: pinField ?? null, shareStatus }));
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  };

  return (
    <Sheet title={link ? 'Link rules' : 'New wake link'} onClose={onClose} actions={<button className="btn btn-primary btn-block" disabled={busy} onClick={() => void save()}>{link ? 'Save' : 'Make link'}</button>}>
      <div className="stack">
        <label className="field"><span>Who is it for?</span><input className="input" value={label} maxLength={40} placeholder="Rahul, or Morning assistant" onChange={(e) => setLabel(e.target.value)} /></label>
        <div className="field">
          <span>Hours they can wake you</span>
          <div className="row"><input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} aria-label="From" /><span className="hint">to</span><input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="Until" /></div>
          <span className="hint">Your time ({localZone()}). Outside these hours the link does nothing.</span>
        </div>
        <Row title="Ring me right now" sub="For when you’re late and not picking up"><Switch label="Allow ring now" checked={ringNow} onChange={setRingNow} /></Row>
        <Row title="Set an alarm for me" sub="They pick a time inside your hours"><Switch label="Allow scheduling" checked={schedule} onChange={setSchedule} /></Row>
        <Row title="Times a day"><Stepper label="Times a day" value={maxPerDay} min={1} max={20} onChange={setMax} /></Row>
        <Row title="Wait between rings" sub="Stops someone ringing you again and again"><Stepper label="Minutes between" value={cooldown} min={0} max={240} step={5} onChange={setCooldown} format={(v) => `${v} min`} /></Row>
        <Row title="Turn off with a mission" sub="A short maths problem, so you’re really up"><Switch label="Use a mission" checked={useMission} onChange={setMission} /></Row>
        <label className="field"><span>Sound</span>
          <select className="input" value={sound} onChange={(e) => setSound(e.target.value)}>{SOUNDS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
        <Row title="Ask for a PIN" sub={link?.hasPin ? 'Leave the box empty to keep the current PIN' : 'Share the PIN separately from the link'}><Switch label="Ask for a PIN" checked={pinOn} onChange={setPinOn} /></Row>
        {pinOn && <input className="input" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} placeholder="4 to 8 digits" onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} aria-label="PIN" />}
        <Row title="Tell them if I woke up" sub="They see Rang, Snoozed or Woke up, nothing else"><Switch label="Share status" checked={shareStatus} onChange={setShareStatus} /></Row>
        <div className="field"><span>Link stops working after</span><Seg label="Expiry" value={expiryDays} onChange={setExpiry} options={EXPIRY} />{link?.policy.expiresAt && !expiryDays && <span className="hint">Currently ends {relDay(link.policy.expiresAt)}.</span>}</div>
        {err && <p className="banner bad" role="alert">{err}</p>}
      </div>
    </Sheet>
  );
}

function ShareSheet({ link, url, onClose }: { link: WakeLink; url: string; onClose: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => { void QRCode.toDataURL(url, { margin: 1, width: 480, color: { dark: '#0E0F13', light: '#FFFFFF' } }).then(setQr); }, [url]);
  const text = `If I don’t pick up in the morning, open this to wake me: ${url}`;
  const shareIt = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Wake me up', text, url }); } catch { /* closed */ } }
    else if (await copyText(text)) toast('Message copied');
  };
  return (
    <Sheet title={`Share “${link.policy.label}”`} onClose={onClose}>
      <div className="stack share">
        {qr && <img className="qr" src={qr} alt="QR code for the wake link" width={220} height={220} />}
        <code className="link-url">{url}</code>
        <div className="row">
          <button className="btn btn-primary grow" onClick={() => void shareIt()}><Share2 />Share</button>
          <button className="btn btn-quiet grow" onClick={async () => { if (await copyText(url)) toast('Link copied'); }}><Copy />Copy</button>
        </div>
        <p className="hint"><BellRing className="inline-icon" /> Anyone with this link can ring you inside its hours. {link.hasPin ? 'They also need the PIN.' : 'Add a PIN if you might share it in a group.'} If it leaks, make a new link and the old one stops.</p>
      </div>
    </Sheet>
  );
}

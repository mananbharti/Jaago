import { useEffect, useMemo, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import { AlarmClockPlus, Flame, Mic, MoonStar, Pause, Play, Trash2, Volume2 } from 'lucide-react';
import { bedtimesFor, wakeTimesFor } from '@jaago/core';
import { createAlarm, describeNext, toast, useStore } from '../lib/store';
import { SLEEP_SOUNDS, deleteNight, nightLogs, nightRecorder, sleepPlayer, NightRecorder, type NightLog, type SleepSoundId } from '../lib/sleep';
import { idb } from '../lib/storage';
import { fmtMs, fmtTime, hhmmFromMs, localZone, relDay, spokenDuration } from '../lib/format';
import { useNow } from '../lib/hooks';
import { Range, Section, Seg } from '../components/ui';
import { TimeWheel } from '../components/TimeWheel';
import type { RingLog } from '../lib/types';
import { wakeStats } from '../lib/stats';

const TIMERS = [{ value: 15, label: '15 min' }, { value: 30, label: '30 min' }, { value: 60, label: '1 h' }, { value: 0, label: 'All night' }];

export function SleepScreen({ onNightstand }: { onNightstand: () => void }) {
  return (
    <div className="page">
      <header className="page-head"><h1>Sleep</h1><p className="hint">Wind down, then let Jaago keep watch.</p></header>
      <button className="card nightstand-cta" onClick={onNightstand}>
        <MoonStar />
        <span><strong>Nightstand mode</strong><span className="hint">A dim clock that keeps this screen awake, plays a sleep sound and can listen for snoring. Put the phone on charge.</span></span>
      </button>
      <BedtimeCalculator />
      <SleepSounds />
      <WakeStatsCard />
      <WakeReport />
      <Nights />
    </div>
  );
}

function BedtimeCalculator() {
  const clock = useStore((s) => s.settings.clock);
  const [mode, setMode] = useState<'wake' | 'now'>('wake');
  const [wake, setWake] = useState('07:00');
  const now = useNow();
  const wakeAt = useMemo(() => {
    const [h, m] = wake.split(':').map(Number);
    let d = DateTime.fromMillis(now).set({ hour: h, minute: m, second: 0, millisecond: 0 });
    if (d.toMillis() <= now) d = d.plus({ days: 1 });
    return d.toMillis();
  }, [wake, now]);
  const setAlarmAt = (ms: number) => {
    const hhmm = hhmmFromMs(ms);
    createAlarm({ time: hhmm, repeat: [], date: DateTime.fromMillis(ms).toISODate()!, label: 'Wake up', tz: localZone() });
    toast(`Alarm set for ${fmtTime(hhmm, clock)}, ${relDay(ms)}`);
  };
  return (
    <Section title="When to sleep">
      <div className="card stack">
        <Seg label="Plan" value={mode} onChange={setMode} options={[{ value: 'wake', label: 'I need to wake at' }, { value: 'now', label: 'Going to bed now' }]} />
        {mode === 'wake' ? (
          <>
            <TimeWheel value={wake} onChange={setWake} clock={clock} />
            <ul className="list cycles">
              {bedtimesFor(wakeAt).map((b) => (
                <li key={b.cycles} className={b.bedtime < now ? 'past' : ''}>
                  <span className="num cyc-time">{fmtMs(b.bedtime, clock)}</span>
                  <span className="hint">{b.cycles} cycles, {b.sleepHours} h of sleep{b.bedtime < now ? ' (already past)' : ''}</span>
                </li>
              ))}
            </ul>
            <p className="hint">Bedtimes count 15 minutes to fall asleep and 90-minute sleep cycles, an average that differs from person to person. Waking at the end of a cycle tends to feel less groggy.</p>
            <button className="btn btn-quiet" onClick={() => setAlarmAt(wakeAt)}><AlarmClockPlus />Set alarm for {fmtTime(wake, clock)}</button>
          </>
        ) : (
          <ul className="list cycles">
            {wakeTimesFor(now).map((w) => (
              <li key={w.cycles}>
                <span className="num cyc-time">{fmtMs(w.wakeAt, clock)}</span>
                <span className="hint">{w.cycles} cycles, {w.sleepHours} h</span>
                <button className="btn btn-sm btn-quiet" onClick={() => setAlarmAt(w.wakeAt)}>Set</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

function useSleepPlayer() {
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  return sleepPlayer;
}

function SleepSounds() {
  const p = useSleepPlayer();
  const [vol, setVol] = useState(0.5);
  const [timer, setTimer] = useState(30);
  const now = Date.now();
  return (
    <Section title="Sleep sounds" aside={p.playing && p.endsAt ? <span className="hint num">Stops in {Math.max(1, Math.ceil((p.endsAt - now) / 60000))} min</span> : null}>
      <div className="card stack">
        <div className="sleep-grid">
          {SLEEP_SOUNDS.map((s) => (
            <button key={s.id} className={`sleep-tile${p.playing === s.id ? ' on' : ''}`} aria-pressed={p.playing === s.id}
              onClick={() => (p.playing === s.id ? p.stop() : void p.play(s.id as SleepSoundId, vol, timer || null))}>
              {p.playing === s.id ? <Pause /> : <Play />}
              <strong>{s.name}</strong><span className="hint">{s.hint}</span>
            </button>
          ))}
        </div>
        <div className="row"><Volume2 className="muted-icon" /><Range label="Sleep sound volume" value={vol} min={0.05} max={1} step={0.05} onChange={(v) => { setVol(v); p.setVolume(v); }} /></div>
        <Seg label="Stop after" value={timer} onChange={setTimer} options={TIMERS} />
        <p className="hint">Sounds fade out over the last minute. They are made on this device, so they work offline.</p>
      </div>
    </Section>
  );
}

const DAY_TEXT = { ontime: 'up without snoozing', snoozed: 'snoozed', missed: 'missed' } as const;

/** Streak, on-time share and how long stopping the alarm takes, over the last 30 days. */
function WakeStatsCard() {
  const history = useStore((s) => s.history);
  const now = useNow(60_000);
  const s = useMemo(() => wakeStats(history, now), [history, Math.floor(now / 3_600_000)]);
  if (!s.mornings) {
    return (
      <Section title="Wake-up stats">
        <div className="card empty-mini"><Flame /><p className="hint">Your streak and stats start after the first alarm you stop. Test alarms don’t count.</p></div>
      </Section>
    );
  }
  const mins = s.medianToStopMs === null ? null : s.medianToStopMs / 60_000;
  return (
    <Section title="Wake-up stats" aside={<span className="hint">Last 30 days</span>}>
      <div className="card stats">
        <div className="stats-grid">
          <div className="stat"><span className="stat-num num"><Flame className={s.streak ? 'lit' : ''} />{s.streak}</span><span className="stat-label">day streak{s.bestStreak > s.streak ? `, best ${s.bestStreak}` : ''}</span></div>
          <div className="stat"><span className="stat-num num">{Math.round(s.onTimeRate * 100)}%</span><span className="stat-label">mornings without snooze</span></div>
          <div className="stat"><span className="stat-num num">{mins === null ? '–' : mins < 1 ? `${Math.round(mins * 60)}s` : `${mins.toFixed(mins < 10 ? 1 : 0)}m`}</span><span className="stat-label">to stop the alarm</span></div>
        </div>
        <div className="strip" aria-label="The last 14 days">
          {s.strip.map((d, i) => {
            const date = DateTime.fromMillis(now).startOf('day').minus({ days: s.strip.length - 1 - i });
            const label = `${date.toFormat('ccc d LLL')}: ${d ? DAY_TEXT[d.state] : 'no alarm'}`;
            return <span key={i} className={`strip-day ${d?.state ?? 'none'}`} title={label} aria-label={label} />;
          })}
        </div>
        <div className="strip-key hint"><span><i className="strip-day ontime" />On time</span><span><i className="strip-day snoozed" />Snoozed</span><span><i className="strip-day missed" />Missed</span></div>
      </div>
    </Section>
  );
}

function WakeReport() {
  const history = useStore((s) => s.history);
  const clock = useStore((s) => s.settings.clock);
  const days = useMemo(() => {
    const by = new Map<string, RingLog[]>();
    for (const h of history) {
      if (h.source === 'test' || h.key.startsWith('check:')) continue;
      const d = DateTime.fromMillis(h.rangAt).toISODate()!;
      by.set(d, [...(by.get(d) ?? []), h]);
    }
    return [...by.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 14);
  }, [history]);
  if (!days.length) return null;
  const withSnooze = days.filter(([, l]) => l.some((x) => x.snoozes > 0)).length;
  return (
    <Section title="Mornings" aside={<span className="hint">Snoozed on {withSnooze} of {days.length}</span>}>
      <ul className="list card">
        {days.map(([d, l]) => {
          const first = l[l.length - 1];
          const up = l.find((x) => x.outcome === 'dismissed');
          const snoozes = l.reduce((s, x) => s + x.snoozes, 0);
          return (
            <li key={d} className="report-row">
              <span className="report-day">{DateTime.fromISO(d).toFormat('ccc d')}</span>
              <span className="num">{fmtMs(first.rangAt, clock)}</span>
              <span className="hint">
                {up ? `up at ${fmtMs(up.endedAt, clock)}` : 'missed'}
                {snoozes ? `, ${snoozes} snooze${snoozes > 1 ? 's' : ''}` : ''}
                {l.some((x) => x.wakeCheck === 'failed') ? ', fell back asleep' : ''}
              </span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Nights() {
  const [logs, setLogs] = useState<NightLog[]>(nightLogs);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const clock = useStore((s) => s.settings.clock);
  if (!logs.length) return null;
  const play = async (key: string) => {
    audio.current?.pause();
    if (playing === key) { setPlaying(null); return; }
    const blob = await idb.get<Blob>('recordings', key);
    if (!blob) { toast('That clip is no longer on this device.'); return; }
    const a = new Audio(URL.createObjectURL(blob));
    audio.current = a;
    a.onended = () => setPlaying(null);
    setPlaying(key);
    await a.play();
  };
  return (
    <Section title="Night recordings">
      <div className="stack">
        {logs.map((n) => (
          <div key={n.id} className="card night">
            <div className="row between">
              <strong>{DateTime.fromMillis(n.startedAt).toFormat('ccc d LLL')}, {fmtMs(n.startedAt, clock)} to {n.endedAt ? fmtMs(n.endedAt, clock) : 'now'}</strong>
              <button className="icon-btn" aria-label="Delete this night" onClick={async () => { await deleteNight(n.id); setLogs(nightLogs()); }}><Trash2 /></button>
            </div>
            <Loudness levels={n.levels} />
            <p className="hint">{n.clips.length ? `${n.clips.length} loud moment${n.clips.length > 1 ? 's' : ''} saved` : 'A quiet night. No loud moments.'}{n.endedAt ? `, ${spokenDuration(n.endedAt - n.startedAt)} recorded` : ''}</p>
            {n.clips.length > 0 && (
              <div className="clips">
                {n.clips.map((c) => (
                  <button key={c.key} className={`chip${playing === c.key ? ' on' : ''}`} onClick={() => void play(c.key)}>
                    {playing === c.key ? <Pause /> : <Play />}{fmtMs(c.at, clock)} · {c.seconds}s
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        <p className="hint">Recordings stay on this device. Jaago shows how loud the room was, not your sleep stages.</p>
      </div>
    </Section>
  );
}

function Loudness({ levels }: { levels: number[] }) {
  if (levels.length < 2) return null;
  const w = 300, h = 44;
  const pts = levels.map((v, i) => `${(i / (levels.length - 1)) * w},${h - (Math.min(0, Math.max(-80, v)) + 80) / 80 * h}`).join(' ');
  return <svg className="loudness" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Room loudness through the night"><polyline points={pts} /></svg>;
}

/** Full-screen bedside clock. Dim, red-shifted, keeps the screen awake so a browser alarm can ring. */
export function Nightstand({ onExit }: { onExit: () => void }) {
  const now = useNow(1000);
  const clock = useStore((s) => s.settings.clock);
  const next = describeNext(now);
  const [dim, setDim] = useState(true);
  const [rec, setRec] = useState(nightRecorder.running);
  const lock = useRef<WakeLockSentinel | null>(null);
  const [lockOk, setLockOk] = useState<boolean | null>(null);

  useEffect(() => {
    let gone = false;
    const get = async () => {
      try { lock.current = await navigator.wakeLock.request('screen'); if (!gone) setLockOk(true); }
      catch { if (!gone) setLockOk(false); }
    };
    void get();
    const vis = () => document.visibilityState === 'visible' && void get();
    document.addEventListener('visibilitychange', vis);
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    return () => { gone = true; document.removeEventListener('visibilitychange', vis); void lock.current?.release().catch(() => undefined); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); };
  }, []);

  const toggleRec = async () => {
    if (nightRecorder.running) { nightRecorder.stop(); setRec(false); return; }
    try { await nightRecorder.start(); setRec(true); }
    catch { toast('Jaago needs the microphone to listen for snoring.', { tone: 'bad' }); }
  };
  const exit = () => { if (nightRecorder.running) nightRecorder.stop(); onExit(); };
  const t = DateTime.fromMillis(now);
  const [main, suffix] = clock === '12h' ? [t.toFormat('h:mm'), t.toFormat('a')] : [t.toFormat('HH:mm'), ''];

  return (
    <div className={`nightstand${dim ? ' dim' : ''}`} onClick={() => setDim((d) => !d)}>
      <div className="ns-clock"><span className="num">{main}</span>{suffix && <span className="ampm">{suffix}</span>}</div>
      <p className="ns-next">{next ? `Alarm ${fmtMs(next.at, clock)}, in ${next.inText}` : 'No alarm set'}</p>
      <div className="ns-actions" onClick={(e) => e.stopPropagation()}>
        {NightRecorder.supported() && <button className={`chip${rec ? ' on' : ''}`} onClick={() => void toggleRec()}><Mic />{rec ? 'Listening' : 'Listen for snoring'}</button>}
        <button className="chip" onClick={exit}>Done</button>
      </div>
      {lockOk === false && <p className="ns-warn">This browser won’t keep the screen on. Turn off auto-lock, or the alarm can’t ring here.</p>}
      <p className="ns-tip">Tap to {dim ? 'brighten' : 'dim'}</p>
    </div>
  );
}

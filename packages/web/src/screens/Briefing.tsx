import { useMemo } from 'react';
import { DateTime } from 'luxon';
import { Check, CloudSun, Flame, X } from 'lucide-react';
import { closeBriefing, toggleRoutine, useStore } from '../lib/store';
import { weatherFor } from '../lib/weather';
import { lineFor } from '../lib/lines';
import { useAsync } from '../lib/hooks';
import { fmtMs, spokenDuration } from '../lib/format';
import type { RingLog } from '../lib/types';

/** Days in a row (ending today) with at least one alarm dismissed and no failed wake-up check. */
export function wakeStreak(history: RingLog[], now = Date.now()): number {
  const good = new Set<string>();
  const bad = new Set<string>();
  for (const h of history) {
    if (h.source === 'test') continue;
    const d = DateTime.fromMillis(h.rangAt).toISODate()!;
    if (h.outcome === 'dismissed' && h.wakeCheck !== 'failed') good.add(d); else if (h.outcome === 'missed' || h.wakeCheck === 'failed') bad.add(d);
  }
  let n = 0;
  let d = DateTime.fromMillis(now).startOf('day');
  if (!good.has(d.toISODate()!)) d = d.minus({ days: 1 });
  while (good.has(d.toISODate()!) && !bad.has(d.toISODate()!)) { n++; d = d.minus({ days: 1 }); }
  return n;
}

export function Briefing() {
  const b = useStore((s) => s.briefing)!;
  const settings = useStore((s) => s.settings);
  const history = useStore((s) => s.history);
  const routineDone = useStore((s) => s.routineDone);
  const day = DateTime.now().toISODate()!;
  const done = new Set(routineDone[day] ?? []);
  const log = history.find((h) => h.key === b.key);
  const weather = useAsync(() => (settings.city ? weatherFor(settings.city) : Promise.resolve(null)), [settings.city?.lat, settings.city?.lon]);
  const streak = useMemo(() => wakeStreak(history), [history]);
  const hour = DateTime.now().hour;
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const allDone = settings.routine.length > 0 && settings.routine.every((r) => done.has(r.id));

  return (
    <div className="briefing" role="dialog" aria-label="Morning briefing">
      <button className="icon-btn briefing-close" onClick={closeBriefing} aria-label="Close"><X /></button>
      <p className="eyebrow">{DateTime.now().toFormat('cccc, d LLLL')}</p>
      <h1 className="briefing-title">{greet}.</h1>
      {log && (
        <p className="briefing-sub">
          Up at {fmtMs(log.endedAt, settings.clock)}
          {log.snoozes ? `, after ${log.snoozes} snooze${log.snoozes > 1 ? 's' : ''}` : ', first try'}
          {log.missionMs > 0 ? `. Missions took ${spokenDuration(Math.max(60_000, log.missionMs)).replace(/^0 h /, '')}.` : '.'}
        </p>
      )}

      <div className="briefing-grid">
        {streak > 0 && (
          <div className="card brief-card">
            <Flame className="brief-icon ember" />
            <div><div className="brief-big num">{streak}</div><div className="hint">{streak === 1 ? 'day up on time' : 'days in a row up on time'}</div></div>
          </div>
        )}
        {settings.city && (
          <div className="card brief-card">
            <CloudSun className="brief-icon" />
            {weather.data ? (
              <div>
                <div className="brief-big num">{Math.round(weather.data.temp)}°</div>
                <div className="hint">{weather.data.text}, {Math.round(weather.data.low)}° to {Math.round(weather.data.high)}°{weather.data.rainChance >= 30 ? `, ${weather.data.rainChance}% chance of rain` : ''} in {settings.city.name}</div>
              </div>
            ) : <div className="hint">{weather.error ? 'Weather is unavailable right now.' : 'Getting the weather…'}</div>}
          </div>
        )}
      </div>

      {settings.quotes && <blockquote className="brief-line">{lineFor(day)}</blockquote>}

      {settings.routine.length > 0 && (
        <section className="brief-routine">
          <h2 className="section-title">Your first ten minutes</h2>
          <ul className="list">
            {settings.routine.map((r) => (
              <li key={r.id}>
                <button className={`routine-item${done.has(r.id) ? ' on' : ''}`} onClick={() => toggleRoutine(day, r.id)} aria-pressed={done.has(r.id)}>
                  <span className="tick">{done.has(r.id) && <Check />}</span>{r.text}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button className="btn btn-primary btn-block" onClick={closeBriefing}>{allDone ? 'All done. Have a good day' : 'Start the day'}</button>
      {settings.city && <p className="credit">Weather data by Open-Meteo.com</p>}
    </div>
  );
}

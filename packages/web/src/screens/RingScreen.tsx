import { useEffect, useMemo, useState } from 'react';
import { BellOff, Sunrise, UserRound, Bot } from 'lucide-react';
import { DateTime } from 'luxon';
import { canSnooze, snoozeMinutes, snoozesLeft, type Mission } from '@jaago/core';
import { ringBeganMission, ringDismiss, ringMissionDone, ringProgressed, ringResumeNow, ringSnooze, useStore, wakeCheckAnswered } from '../lib/store';
import { MissionView, resolveMission } from '../missions/Missions';
import { MISSION_META } from '../components/icons';
import { useNow } from '../lib/hooks';
import { fmtMs, splitTime, plural } from '../lib/format';

export function RingScreen() {
  const ring = useStore((s) => s.ring)!;
  const clock = useStore((s) => s.settings.clock);
  const snoozeDelay = useStore((s) => s.settings.snoozeDelaySeconds);
  const now = useNow(1000);
  const { req, state } = ring;
  const [overrides, setOverrides] = useState<Record<number, { mission: Mission; note: string | null }>>({});
  const [inMission, setInMission] = useState(false);
  const t = splitTime(DateTime.fromMillis(now).toFormat('HH:mm'), clock);
  const idx = state.missionsDone;
  const resolved = useMemo(() => {
    const m = req.missions[idx];
    if (!m) return null;
    return overrides[idx] ?? resolveMission(m);
  }, [req.missions, idx, overrides]);

  // Back to the start screen after a snooze, or when the sound comes back during a mission.
  useEffect(() => { if (state.phase === 'snoozed') setInMission(false); }, [state.phase]);
  useEffect(() => { setInMission((v) => v && state.phase !== 'ringing' ? v : state.phase === 'solving'); }, [state.phase]);

  const ringAlarm = { id: req.key, snooze: req.snooze, missions: req.missions };
  const left = snoozesLeft(ringAlarm, state);
  const snoozable = canSnooze(ringAlarm, state);
  const quietLeft = state.phase === 'solving' && state.quietUntil ? Math.min(30, Math.max(0, Math.ceil((state.quietUntil - now) / 1000))) : 0;

  if (state.phase === 'snoozed') {
    const until = state.quietUntil ?? now;
    return (
      <div className="ring ring-night" role="alertdialog" aria-label="Snoozed">
        <div className="ring-top">
          <div className="ring-clock"><span className="num">{t.main}</span>{t.suffix && <span className="ampm">{t.suffix}</span>}</div>
          <p className="ring-label">Snoozed until {fmtMs(until, clock)}</p>
          <p className="ring-sub">Rings again in {Math.max(0, Math.ceil((until - now) / 60000))} min. {left ? `${plural(left, 'snooze')} left.` : 'No snoozes left after this.'}</p>
        </div>
        <div className="ring-bottom">
          <button className="btn ring-primary night" onClick={() => { ringResumeNow(); setInMission(true); ringBeganMission(); }}>I’m up, turn it off</button>
        </div>
      </div>
    );
  }

  const startMission = () => {
    if (!req.missions.length) return ringDismiss();
    setInMission(true);
    ringBeganMission();
  };

  return (
    <div className={`ring${inMission ? ' solving' : ''}`} role="alertdialog" aria-label={`Alarm: ${req.title}`}>
      <div className="ring-top">
        <div className="ring-clock"><span className="num">{t.main}</span>{t.suffix && <span className="ampm">{t.suffix}</span>}</div>
        <p className="ring-label">{req.title}</p>
        {req.from && <p className="ring-from">{req.source === 'api' ? <Bot /> : <UserRound />}{req.source === 'link' ? `${req.from} is waking you` : req.from}</p>}
      </div>

      {inMission && resolved ? (
        <div className="ring-mission">
          <div className="ring-mission-head">
            <span>{MISSION_META[resolved.mission.type].name}{req.missions.length > 1 ? ` · ${idx + 1} of ${req.missions.length}` : ''}</span>
            <span className={`quiet${quietLeft <= 10 ? ' low' : ''}`} aria-live="off">{quietLeft > 0 ? `Quiet for ${quietLeft} s` : 'Ringing'}</span>
          </div>
          <div className="quiet-bar" aria-hidden="true"><i style={{ width: `${(quietLeft / 30) * 100}%` }} /></div>
          {resolved.note && <p className="hint" style={{ margin: '8px 0 0' }}>{resolved.note}</p>}
          <MissionView
            key={`${idx}-${resolved.mission.type}`}
            mission={resolved.mission}
            onProgress={ringProgressed}
            onDone={ringMissionDone}
            onFallback={(note) => setOverrides((o) => ({ ...o, [idx]: { mission: { type: 'math', difficulty: 4, amount: 3, target: null }, note } }))}
          />
        </div>
      ) : (
        <div className="ring-bottom">
          {req.missions.length > 0 && (
            <div className="ring-missions" aria-label="Missions to turn it off">
              {req.missions.map((m, i) => { const I = MISSION_META[m.type].icon; return <span key={i} className={i < idx ? 'done' : ''}><I />{MISSION_META[m.type].name}</span>; })}
            </div>
          )}
          <button className="btn ring-primary" onClick={startMission}>
            {req.missions.length ? <><Sunrise />Start {req.missions.length > 1 && idx > 0 ? 'next mission' : 'mission'}</> : <><BellOff />I’m up</>}
          </button>
          {snoozable ? (() => {
            const wait = Math.max(0, Math.ceil((ring.firstRangAt + snoozeDelay * 1000 - now) / 1000));
            return (
              <button className="btn ring-snooze" onClick={ringSnooze} disabled={wait > 0}>
                {wait > 0 ? `Snooze opens in ${wait} s` : `Snooze ${snoozeMinutes(ringAlarm, state.snoozesUsed)} min · ${left} left`}
              </button>
            );
          })() : (
            <p className="ring-nosnooze">{req.snooze.enabled ? 'No snoozes left.' : 'No snooze on this alarm.'} The mission is the only way out.</p>
          )}
        </div>
      )}
    </div>
  );
}

export function WakeCheckScreen() {
  const c = useStore((s) => s.pendingCheck)!;
  const now = useNow(1000);
  const left = Math.max(0, 60 - Math.floor((now - (c.askedAt ?? now)) / 1000));
  return (
    <div className="ring ring-check" role="alertdialog" aria-label="Are you awake?">
      <div className="ring-top">
        <p className="ring-label" style={{ fontSize: 34 }}>Still awake?</p>
        <p className="ring-sub">Tap within <strong className="num">{left}</strong> seconds, or “{c.req.title}” rings again with its mission.</p>
      </div>
      <div className="ring-bottom">
        <button className="btn ring-primary" onClick={wakeCheckAnswered}>Yes, I’m up</button>
      </div>
    </div>
  );
}

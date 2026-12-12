import { useMemo, useState } from 'react';
import { ChevronRight, Plus, Volume2, Play, Smartphone, Laptop, Globe } from 'lucide-react';
import { AlarmFields, nextFire, type Alarm, type Mission } from '@jaago/core';
import { Sheet, Switch, Seg, Stepper, Range, Row } from '../components/ui';
import { TimeWheel } from '../components/TimeWheel';
import { MissionEditor, fallbackNote } from '../components/MissionEditor';
import { SoundPicker, soundName } from '../components/SoundPicker';
import { DIFFICULTY, MISSION_META } from '../components/icons';
import { createAlarm, deleteAlarm, getState, testRing, updateAlarm, useStore, api } from '../lib/store';
import { localZone, spokenDuration, plural } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { platform } from '../platform';

type Draft = Omit<Alarm, 'id' | 'source' | 'sourceNote' | 'updatedAt' | 'deleted'>;

const DAYS = [1, 2, 3, 4, 5, 6, 0];
const DAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function newDraft(): Draft {
  const last = [...getState().alarms].filter((a) => !a.deleted).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return AlarmFields.parse({ time: last?.time ?? '07:00', tz: localZone(), sound: last?.sound ?? 'klaxon' }) as Draft;
}

export function AlarmEditor({ id, onClose }: { id: string | null; onClose: () => void }) {
  const existing = useStore((s) => (id ? s.alarms.find((a) => a.id === id) ?? null : null));
  const clock = useStore((s) => s.settings.clock);
  const session = useStore((s) => s.session);
  const [d, setD] = useState<Draft>(() => {
    if (!existing) return newDraft();
    const { id: _i, source: _s, sourceNote: _n, updatedAt: _u, deleted: _d, ...rest } = existing;
    return rest;
  });
  const [missionAt, setMissionAt] = useState<number | 'new' | null>(null);
  const [soundOpen, setSoundOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const up = (p: Partial<Draft>) => { setD((x) => ({ ...x, ...p })); setError(null); };

  const next = useMemo(() => nextFire({ ...d, enabled: true, deleted: false, skipDate: null }, Date.now()), [d]);
  const preset = d.repeat.join(',');

  const save = () => {
    const r = AlarmFields.safeParse(d);
    if (!r.success) { setError(r.error.issues[0]?.message ?? 'Something in this alarm is not valid.'); return; }
    if (existing) updateAlarm(existing.id, { ...r.data, enabled: true });
    else createAlarm(r.data);
    onClose();
  };

  const setMission = (i: number | 'new', m: Mission | null) => {
    const list = [...d.missions];
    if (i === 'new') { if (m) list.push(m); } else if (m) list[i] = m; else list.splice(i, 1);
    up({ missions: list });
    setMissionAt(null);
  };

  const toggleDay = (day: number) => up({ repeat: d.repeat.includes(day) ? d.repeat.filter((x) => x !== day) : [...d.repeat, day].sort(), date: null });

  return (
    <Sheet title={existing ? 'Edit alarm' : 'New alarm'} onClose={onClose}>
      <div className="editor">
        <TimeWheel value={d.time} onChange={(time) => up({ time })} clock={clock} />
        <p className="editor-next" aria-live="polite">
          {next ? <>Rings in <strong>{spokenDuration(next - Date.now())}</strong></> : d.date ? 'That date and time has passed' : ''}
        </p>

        <div className="field">
          <span className="sr-only">Repeat</span>
          <div className="days" role="group" aria-label="Repeat on">
            {DAYS.map((day) => (
              <button key={day} type="button" className="day" aria-pressed={d.repeat.includes(day)} aria-label={DAY_NAME[day]} onClick={() => toggleDay(day)}>{DAY_LETTER[day]}</button>
            ))}
          </div>
          <div className="chips" style={{ justifyContent: 'center', marginTop: 10 }}>
            <button className={`chip${preset === '' ? ' on' : ''}`} onClick={() => up({ repeat: [] })}>Once</button>
            <button className={`chip${preset === '1,2,3,4,5' ? ' on' : ''}`} onClick={() => up({ repeat: [1, 2, 3, 4, 5], date: null })}>Weekdays</button>
            <button className={`chip${preset === '0,6' ? ' on' : ''}`} onClick={() => up({ repeat: [0, 6], date: null })}>Weekends</button>
            <button className={`chip${d.repeat.length === 7 ? ' on' : ''}`} onClick={() => up({ repeat: [0, 1, 2, 3, 4, 5, 6], date: null })}>Every day</button>
          </div>
          {d.repeat.length === 0 && (
            <label className="row" style={{ marginTop: 12 }}>
              <span className="label grow">On a date</span>
              <input className="input" type="date" value={d.date ?? ''} min={new Date().toISOString().slice(0, 10)} onChange={(e) => up({ date: e.target.value || null })} />
            </label>
          )}
        </div>

        <label className="field">
          <span>Label</span>
          <input className="input" value={d.label} maxLength={60} placeholder="Gym, college, flight…" onChange={(e) => up({ label: e.target.value })} />
        </label>

        <div>
          <div className="section"><h2>To turn it off</h2><span className="hint">{d.missions.length ? 'Done in order' : 'Just a button'}</span></div>
          <div className="list">
            {d.missions.map((m, i) => {
              const meta = MISSION_META[m.type];
              const I = meta.icon;
              const extra = m.type === 'qr' || m.type === 'photo' ? '' : ['math', 'typing', 'memory', 'tiles'].includes(m.type) ? `${DIFFICULTY[m.difficulty - 1]}, ` : '';
              return (
                <Row key={i} icon={<I />} title={meta.name} sub={`${extra}${plural(m.amount, meta.unit)}`} onClick={() => setMissionAt(i)}><ChevronRight /></Row>
              );
            })}
            {d.missions.length < 3 && <Row icon={<Plus />} title={d.missions.length ? 'Add another mission' : 'Add a mission'} sub={d.missions.length ? 'Up to 3' : 'Math, typing, scan a code, walk, and more'} onClick={() => setMissionAt('new')} />}
          </div>
          {d.missions.map((m) => fallbackNote(m.type)).filter(Boolean).slice(0, 1).map((n) => <p key={n} className="hint">{n}</p>)}
        </div>

        <div>
          <div className="section"><h2>Sound</h2></div>
          <div className="list">
            <Row icon={<Volume2 />} title={soundName(d.sound)} sub="Tap to choose or play" onClick={() => setSoundOpen(true)}><ChevronRight /></Row>
            <div className="list-row">
              <div className="grow"><div className="t">Volume</div><Range label="Volume" value={d.volume} min={0.1} max={1} step={0.05} onChange={(v) => up({ volume: v })} /></div>
              <span className="num muted" style={{ width: 44, textAlign: 'right' }}>{Math.round(d.volume * 100)}%</span>
            </div>
            <div className="list-row" style={{ flexWrap: 'wrap' }}>
              <div className="grow"><div className="t">Gentle start</div><div className="s">Starts at 20% and rises</div></div>
              <Seg label="Gentle start" value={d.rampSeconds} options={[{ value: 0, label: 'Off' }, { value: 20, label: '20 s' }, { value: 60, label: '1 min' }, { value: 180, label: '3 min' }]} onChange={(v) => up({ rampSeconds: v })} />
            </div>
            <Row title="Override system volume" sub={platform.caps.overrideVolume ? 'Unmutes and turns the device up while ringing, then puts it back' : 'Works in the laptop and Android apps. A browser can’t change system volume.'}>
              <Switch label="Override system volume" checked={d.overrideSystemVolume} onChange={(v) => up({ overrideSystemVolume: v })} />
            </Row>
            <Row title="Vibrate" sub={platform.kind === 'desktop' ? 'On phones' : undefined}><Switch label="Vibrate" checked={d.vibrate} onChange={(v) => up({ vibrate: v })} /></Row>
          </div>
        </div>

        <div>
          <div className="section"><h2>Snooze</h2></div>
          <div className="list">
            <Row title="Allow snooze"><Switch label="Allow snooze" checked={d.snooze.enabled} onChange={(v) => up({ snooze: { ...d.snooze, enabled: v } })} /></Row>
            {d.snooze.enabled && (
              <>
                <Row title="Length"><Stepper label="minutes" value={d.snooze.minutes} min={1} max={30} onChange={(v) => up({ snooze: { ...d.snooze, minutes: v } })} format={(v) => `${v} min`} /></Row>
                <Row title="Snoozes allowed" sub="After the last one, only the mission stops it"><Stepper label="snoozes" value={d.snooze.maxCount} min={1} max={10} onChange={(v) => up({ snooze: { ...d.snooze, maxCount: v } })} /></Row>
                <Row title="Shorter each time" sub={`${d.snooze.minutes} → ${Math.max(1, Math.floor(d.snooze.minutes / 2))} → ${Math.max(1, Math.floor(d.snooze.minutes / 4))} min`}><Switch label="Shorter each time" checked={d.snooze.shrink} onChange={(v) => up({ snooze: { ...d.snooze, shrink: v } })} /></Row>
              </>
            )}
          </div>
        </div>

        <div>
          <div className="section"><h2>After you’re up</h2></div>
          <div className="list">
            <Row title="Wake-up check" sub={`Asks “Are you awake?” ${d.wakeCheck.afterMinutes} min later. No answer in a minute and it rings again.`}>
              <Switch label="Wake-up check" checked={d.wakeCheck.enabled} onChange={(v) => up({ wakeCheck: { ...d.wakeCheck, enabled: v } })} />
            </Row>
            {d.wakeCheck.enabled && (
              <div className="list-row"><span className="t grow">Check after</span>
                <Seg label="Check after" value={d.wakeCheck.afterMinutes} options={[3, 5, 10, 15].map((v) => ({ value: v, label: `${v} min` }))} onChange={(v) => up({ wakeCheck: { ...d.wakeCheck, afterMinutes: v } })} />
              </div>
            )}
          </div>
        </div>

        {session && <DevicesPicker value={d.devices} onChange={(devices) => up({ devices })} />}

        {error && <div className="banner bad"><span>{error}</span></div>}

        <div className="editor-foot">
          {existing && <button className="btn btn-danger" onClick={() => { deleteAlarm(existing.id); onClose(); }}>Delete</button>}
          <button className="btn btn-quiet" onClick={() => { const r = AlarmFields.safeParse(d); if (r.success) testRing({ ...(r.data as Draft), id: existing?.id ?? 'preview', source: 'me', sourceNote: '', updatedAt: 0, deleted: false }); else setError(r.error.issues[0]?.message ?? 'Fix the alarm first.'); }}><Play />Test</button>
          <button className="btn btn-primary grow" onClick={save}>{existing ? 'Save' : 'Set alarm'}</button>
        </div>
      </div>

      {missionAt !== null && (
        <MissionEditor
          initial={missionAt === 'new' ? null : d.missions[missionAt]!}
          onClose={() => setMissionAt(null)}
          onSave={(m) => setMission(missionAt, m)}
          onRemove={missionAt === 'new' ? undefined : () => setMission(missionAt, null)}
        />
      )}
      {soundOpen && <SoundPicker value={d.sound} volume={d.volume} onPick={(sound) => up({ sound })} onClose={() => setSoundOpen(false)} />}
    </Sheet>
  );
}

function DevicesPicker({ value, onChange }: { value: 'all' | string[]; onChange: (v: 'all' | string[]) => void }) {
  const { data } = useAsync(() => api().devices(), []);
  if (!data || data.length < 2) return null;
  const icon = (k: string) => (k === 'desktop' ? <Laptop /> : k === 'android' ? <Smartphone /> : <Globe />);
  const on = (id: string) => value === 'all' || value.includes(id);
  const toggle = (id: string) => {
    const cur = value === 'all' ? data.map((x) => x.id) : value;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    onChange(next.length === data.length ? 'all' : next.length ? next : cur);
  };
  return (
    <div>
      <div className="section"><h2>Rings on</h2><span className="hint">{value === 'all' ? 'All your devices' : plural(value.length, 'device')}</span></div>
      <div className="list">
        {data.map((dv) => (
          <Row key={dv.id} icon={icon(dv.kind)} title={dv.name} sub={dv.current ? 'This device' : dv.online ? 'Online' : undefined}>
            <Switch label={`Ring on ${dv.name}`} checked={on(dv.id)} onChange={() => toggle(dv.id)} />
          </Row>
        ))}
      </div>
    </div>
  );
}

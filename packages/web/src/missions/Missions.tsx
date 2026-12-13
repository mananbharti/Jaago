import { useEffect, useMemo, useRef, useState } from 'react';
import { Delete, CornerDownLeft } from 'lucide-react';
import {
  checkAnswer, checkTile, checkQuizAnswer, quizDisplayAnswer, quizOrder, cryptoRng, mathProblem, memoryProblem, shakeThreshold, similarity, tileColor, tilesProblem, typingProblem, typingProgress,
  ShakeCounter, StepCounter, SquatCounter, PHOTO_MATCH_THRESHOLD, normalizeTyping, type Mission, type MotionSample,
} from '@jaago/core';
import { CameraView, decodeBarcode, decodeQr, hasCamera, refPhoto } from './camera';
import { fingerprint } from '@jaago/core';
import { MISSION_META } from '../components/icons';

export interface MissionProps { mission: Mission; onProgress: () => void; onDone: () => void; onFallback: (reason: string) => void }

const HARD_MATH: Mission = { type: 'math', difficulty: 4, amount: 3, target: null };

/** Decides what actually runs on this device, so nobody gets stuck with an impossible mission. */
export function resolveMission(m: Mission): { mission: Mission; note: string | null } {
  const meta = MISSION_META[m.type];
  if (meta.needs === 'motion' && !('DeviceMotionEvent' in window && /Android|iPhone|iPad/i.test(navigator.userAgent)))
    return { mission: HARD_MATH, note: `${meta.name} needs a phone, so this is a hard math mission instead.` };
  if (meta.needs === 'camera' && !hasCamera()) return { mission: HARD_MATH, note: 'No camera here, so this is a hard math mission instead.' };
  if (m.type === 'quiz' && !m.questions?.length) return { mission: HARD_MATH, note: 'This quiz has no questions, so this is a hard math mission instead.' };
  if (m.type === 'photo' && !refPhoto(m.target)) return { mission: HARD_MATH, note: 'The reference photo is on another device, so this is a hard math mission instead.' };
  return { mission: m, note: null };
}

export function MissionView(p: MissionProps) {
  switch (p.mission.type) {
    case 'math': return <MathMission {...p} />;
    case 'typing': return <TypingMission {...p} />;
    case 'memory': return <MemoryMission {...p} />;
    case 'tiles': return <TilesMission {...p} />;
    case 'quiz': return <QuizMission {...p} />;
    case 'qr': return <QrMission {...p} />;
    case 'photo': return <PhotoMission {...p} />;
    default: return <MotionMission {...p} />;
  }
}

function Count({ i, n, unit }: { i: number; n: number; unit: string }) {
  return (
    <div className="m-count">
      <span>{unit} {Math.min(i + 1, n)} of {n}</span>
      <div className="m-dots" aria-hidden="true">{Array.from({ length: n }, (_, k) => <i key={k} className={k < i ? 'done' : k === i ? 'now' : ''} />)}</div>
    </div>
  );
}

// ---------- Math: own keypad, so a phone keyboard never covers the problem ----------
function MathMission({ mission, onProgress, onDone }: MissionProps) {
  const rng = useMemo(() => cryptoRng(), []);
  const [i, setI] = useState(0);
  const [p, setP] = useState(() => mathProblem(mission.difficulty, rng));
  const [v, setV] = useState('');
  const [wrong, setWrong] = useState(false);
  const submit = () => {
    if (!v) return;
    if (checkAnswer(p, v)) {
      onProgress();
      if (i + 1 >= mission.amount) return onDone();
      setI(i + 1); setP(mathProblem(mission.difficulty, rng)); setV('');
    } else {
      setWrong(true); navigator.vibrate?.([80, 60, 80]);
      setTimeout(() => { setWrong(false); setV(''); setP(mathProblem(mission.difficulty, rng)); }, 650);
    }
  };
  const key = (k: string) => { onProgress(); setWrong(false); setV((x) => (k === 'del' ? x.slice(0, -1) : (x + k).slice(0, 7))); };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) key(e.key);
      else if (e.key === 'Backspace') key('del');
      else if (e.key === 'Enter') submit();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  return (
    <div className="m-body">
      <Count i={i} n={mission.amount} unit="Problem" />
      <div className="m-question num">{p.question}</div>
      <div className={`m-answer num${wrong ? ' wrong' : ''}`} aria-live="polite">{v || <span className="m-placeholder">?</span>}</div>
      <div className="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} className="num" onClick={() => key(k)}>{k}</button>)}
        <button aria-label="Delete" onClick={() => key('del')}><Delete /></button>
        <button className="num" onClick={() => key('0')}>0</button>
        <button className="go" aria-label="Check answer" onClick={submit}><CornerDownLeft /></button>
      </div>
    </div>
  );
}

// ---------- Typing ----------
function TypingMission({ mission, onProgress, onDone }: MissionProps) {
  const rng = useMemo(() => cryptoRng(), []);
  const [i, setI] = useState(0);
  const [p, setP] = useState(() => typingProblem(mission.difficulty, rng));
  const [v, setV] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => input.current?.focus(), [i]);
  const prog = typingProgress(p, v);
  const change = (s: string) => {
    onProgress();
    setV(s);
    if (checkAnswer(p, s) || normalizeTyping(s) === normalizeTyping(p.phrase)) {
      if (i + 1 >= mission.amount) return onDone();
      setI(i + 1); setP(typingProblem(mission.difficulty, rng)); setV('');
    }
  };
  const good = p.phrase.slice(0, Math.round(prog * p.phrase.length));
  return (
    <div className="m-body">
      <Count i={i} n={mission.amount} unit="Sentence" />
      <p className="m-phrase"><span className="good">{good}</span>{p.phrase.slice(good.length)}</p>
      <textarea ref={input} className="input m-type" value={v} rows={3} onChange={(e) => change(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label="Type the sentence exactly" onPaste={(e) => e.preventDefault()} />
      <div className="m-bar"><i style={{ width: `${prog * 100}%` }} /></div>
    </div>
  );
}

// ---------- Quiz: the person's own questions ----------
function QuizMission({ mission, onProgress, onDone }: MissionProps) {
  const qs = mission.questions ?? [];
  const order = useMemo(() => quizOrder(qs.length, cryptoRng()), [qs.length]);
  const [solved, setSolved] = useState(0);
  const [turn, setTurn] = useState(0);
  const [v, setV] = useState('');
  const [missed, setMissed] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!missed) input.current?.focus(); }, [turn, missed]);
  const item = qs[order[turn % order.length]!]!;
  const next = () => { setTurn(turn + 1); setV(''); setMissed(null); };
  const submit = () => {
    if (!v.trim()) return;
    onProgress();
    if (checkQuizAnswer(item.a, v)) {
      if (solved + 1 >= mission.amount) return onDone();
      setSolved(solved + 1);
      next();
    } else {
      navigator.vibrate?.([80, 60, 80]);
      setMissed(quizDisplayAnswer(item.a));
    }
  };
  return (
    <div className="m-body">
      <Count i={solved} n={mission.amount} unit="Question" />
      <p className="m-question">{item.q}</p>
      {missed ? (
        <div className="stack" role="status">
          <p className="m-missed">Not quite. The answer is <strong>{missed}</strong>.</p>
          <button className="btn btn-primary btn-block" onClick={next}>Next question</button>
        </div>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input ref={input} className="input m-answer" value={v} onChange={(e) => setV(e.target.value)} autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} aria-label="Your answer" placeholder="Your answer" enterKeyHint="done" />
          <button className="btn btn-primary btn-block" disabled={!v.trim()}>Check</button>
        </form>
      )}
    </div>
  );
}

// ---------- Memory ----------
function MemoryMission({ mission, onProgress, onDone }: MissionProps) {
  const rng = useMemo(() => cryptoRng(), []);
  const [i, setI] = useState(0);
  const [p, setP] = useState(() => memoryProblem(mission.difficulty, rng));
  const [show, setShow] = useState<number | null>(null);
  const [watching, setWatching] = useState(true);
  const [taps, setTaps] = useState<number[]>([]);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setWatching(true); setTaps([]);
    let k = 0;
    const start = setTimeout(function step() {
      if (k >= p.sequence.length) { setShow(null); setWatching(false); return; }
      setShow(p.sequence[k]!);
      setTimeout(() => setShow(null), 420);
      k++;
      setTimeout(step, 640);
    }, 700);
    return () => clearTimeout(start);
  }, [p]);
  const tap = (c: number) => {
    if (watching) return;
    onProgress();
    const next = [...taps, c];
    if (p.sequence[next.length - 1] !== c) {
      setBad(true); navigator.vibrate?.([80, 60, 80]);
      setTimeout(() => { setBad(false); setP(memoryProblem(mission.difficulty, rng)); }, 700);
      return;
    }
    setTaps(next);
    if (next.length === p.sequence.length && checkAnswer(p, next)) {
      if (i + 1 >= mission.amount) return onDone();
      setTimeout(() => { setI(i + 1); setP(memoryProblem(mission.difficulty, rng)); }, 300);
    }
  };
  return (
    <div className="m-body">
      <Count i={i} n={mission.amount} unit="Round" />
      <p className="m-hint">{watching ? 'Watch the order…' : bad ? 'Wrong tile. New pattern.' : `Tap them back (${taps.length}/${p.sequence.length})`}</p>
      <div className={`m-grid${bad ? ' wrong' : ''}`} style={{ gridTemplateColumns: `repeat(${p.size}, 1fr)` }}>
        {Array.from({ length: p.size * p.size }, (_, c) => (
          <button key={c} aria-label={`Tile ${c + 1}`} className={`m-cell${show === c ? ' lit' : ''}${taps.includes(c) && !watching ? ' tapped' : ''}`} onClick={() => tap(c)} />
        ))}
      </div>
    </div>
  );
}

// ---------- Odd tile ----------
function TilesMission({ mission, onProgress, onDone }: MissionProps) {
  const rng = useMemo(() => cryptoRng(), []);
  const [i, setI] = useState(0);
  const [p, setP] = useState(() => tilesProblem(mission.difficulty, rng));
  const [bad, setBad] = useState<number | null>(null);
  const tap = (c: number) => {
    onProgress();
    if (checkTile(p, c)) {
      if (i + 1 >= mission.amount) return onDone();
      setI(i + 1); setP(tilesProblem(mission.difficulty, rng));
    } else {
      setBad(c); navigator.vibrate?.(90);
      setTimeout(() => { setBad(null); setP(tilesProblem(mission.difficulty, rng)); }, 500);
    }
  };
  return (
    <div className="m-body">
      <Count i={i} n={mission.amount} unit="Round" />
      <p className="m-hint">Tap the tile that’s a different shade.</p>
      <div className="m-grid tiles" style={{ gridTemplateColumns: `repeat(${p.size}, 1fr)` }}>
        {Array.from({ length: p.size * p.size }, (_, c) => (
          <button key={c} aria-label={`Tile ${c + 1}`} className={`m-cell${bad === c ? ' miss' : ''}`} style={{ background: tileColor(p, c) }} onClick={() => tap(c)} />
        ))}
      </div>
    </div>
  );
}

// ---------- Scan a code ----------
function QrMission({ mission, onProgress, onDone, onFallback }: MissionProps) {
  const [msg, setMsg] = useState('Point the camera at your code.');
  const fails = useRef(0);
  const lastWrong = useRef(0);
  const done = useRef(false);
  return (
    <div className="m-body">
      <p className="m-hint">{msg}</p>
      <CameraView
        onError={(e) => onFallback(e)}
        onFrame={async (img) => {
          if (done.current) return;
          const code = decodeQr(img) ?? (await decodeBarcode(img));
          if (!code) return;
          onProgress();
          if (code === mission.target) { done.current = true; navigator.vibrate?.(60); onDone(); return; }
          if (Date.now() - lastWrong.current > 2500) {
            lastWrong.current = Date.now();
            fails.current++;
            setMsg(`That’s a different code (${fails.current} of 3). Find the one you registered.`);
            if (fails.current >= 3) onFallback('Three wrong codes, so this is a hard math mission instead.');
          }
        }}
      />
    </div>
  );
}

// ---------- Photo ----------
function PhotoMission({ mission, onProgress, onDone, onFallback }: MissionProps) {
  const ref = refPhoto(mission.target)!;
  const [score, setScore] = useState(0);
  const tries = useRef(0);
  const done = useRef(false);
  const started = useRef(Date.now());
  return (
    <div className="m-body">
      <div className="row" style={{ gap: 12 }}>
        <img className="m-ref" src={ref.thumb} alt={`Your reference photo: ${ref.name}`} />
        <p className="m-hint" style={{ margin: 0, textAlign: 'left' }}>Go to <strong>{ref.name}</strong> and line up the same view.</p>
      </div>
      <CameraView
        onError={(e) => onFallback(e)}
        onFrame={(img) => {
          if (done.current) return;
          const s = similarity(ref.fp, fingerprint(img.data, img.width, img.height));
          setScore(s);
          if (s > 0.6) onProgress();
          if (s >= PHOTO_MATCH_THRESHOLD && ++tries.current >= 3) { done.current = true; navigator.vibrate?.(60); onDone(); }
          else if (s < PHOTO_MATCH_THRESHOLD) tries.current = 0;
          // Can't match for 4 minutes (light changed, object moved): don't trap anyone.
          if (Date.now() - started.current > 4 * 60_000) { done.current = true; onFallback('The photo would not match, so this is a hard math mission instead.'); }
        }}
      />
      <div className="m-bar"><i style={{ width: `${Math.min(100, (score / PHOTO_MATCH_THRESHOLD) * 100)}%` }} /></div>
      <p className="hint" style={{ textAlign: 'center', margin: 0 }}>{score >= PHOTO_MATCH_THRESHOLD ? 'Hold still…' : score > 0.6 ? 'Close. Match the angle.' : 'Keep looking.'}</p>
    </div>
  );
}

// ---------- Shake, walk, squat ----------
function MotionMission({ mission, onProgress, onDone, onFallback }: MissionProps) {
  const [n, setN] = useState(0);
  const [needPerm, setNeedPerm] = useState(typeof (DeviceMotionEvent as any).requestPermission === 'function');
  const meta = MISSION_META[mission.type];
  useEffect(() => {
    if (needPerm) return;
    const counter = mission.type === 'shake' ? new ShakeCounter(shakeThreshold(mission.difficulty)) : mission.type === 'steps' ? new StepCounter() : new SquatCounter();
    let got = false;
    const h = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x === null) return;
      got = true;
      const s: MotionSample = { t: e.timeStamp, x: a.x ?? 0, y: a.y ?? 0, z: a.z ?? 0 };
      if (counter.push(s)) {
        onProgress();
        setN(counter.count);
        if (counter.count >= mission.amount) onDone();
      }
    };
    window.addEventListener('devicemotion', h);
    const t = setTimeout(() => { if (!got) onFallback('No motion sensor answered, so this is a hard math mission instead.'); }, 4000);
    return () => { window.removeEventListener('devicemotion', h); clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needPerm]);
  if (needPerm) {
    return (
      <div className="m-body">
        <p className="m-hint">iPhone needs your OK to read motion.</p>
        <button className="btn btn-primary btn-block" onClick={async () => {
          try { const r = await (DeviceMotionEvent as any).requestPermission(); if (r === 'granted') setNeedPerm(false); else onFallback('Motion was not allowed, so this is a hard math mission instead.'); }
          catch { onFallback('Motion was not allowed, so this is a hard math mission instead.'); }
        }}>Allow motion</button>
      </div>
    );
  }
  const left = Math.max(0, mission.amount - n);
  const I = meta.icon;
  return (
    <div className="m-body m-motion">
      <I className="m-motion-icon" aria-hidden="true" />
      <div className="m-big num" aria-live="polite">{left}</div>
      <p className="m-hint">{mission.type === 'shake' ? 'shakes to go. Hard and fast.' : mission.type === 'steps' ? 'steps to go. Walk with the phone in your hand.' : 'squats to go. Hold the phone to your chest.'}</p>
      <div className="m-bar"><i style={{ width: `${(n / mission.amount) * 100}%` }} /></div>
    </div>
  );
}

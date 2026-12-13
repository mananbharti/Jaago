import { useRef, useState } from 'react';
import { ChevronLeft, Check, Camera as CameraIcon, RotateCcw, Plus, Trash2 } from 'lucide-react';
import { MISSION_TYPES, QUIZ_MAX_QUESTIONS, mathProblem, seededRng, typingProblem, type Mission, type MissionType, type QuizItem } from '@jaago/core';
import { Sheet, Seg, Stepper } from './ui';
import { DIFFICULTY, MISSION_META } from './icons';
import { CameraView, captureRef, decodeBarcode, decodeQr, hasCamera, refPhoto, refPhotos, saveRefPhoto } from '../missions/camera';
import { platform } from '../platform';

const AMOUNT: Record<MissionType, { min: number; max: number; step: number; def: number }> = {
  math: { min: 1, max: 10, step: 1, def: 3 }, typing: { min: 1, max: 5, step: 1, def: 2 }, memory: { min: 1, max: 6, step: 1, def: 3 },
  tiles: { min: 1, max: 10, step: 1, def: 4 }, quiz: { min: 1, max: 10, step: 1, def: 1 }, qr: { min: 1, max: 1, step: 1, def: 1 }, photo: { min: 1, max: 1, step: 1, def: 1 },
  shake: { min: 10, max: 200, step: 10, def: 40 }, steps: { min: 10, max: 500, step: 10, def: 60 }, squat: { min: 5, max: 50, step: 5, def: 15 },
};

export function defaultMission(type: MissionType): Mission {
  return type === 'quiz'
    ? { type, difficulty: 2, amount: 1, target: null, questions: [] }
    : { type, difficulty: 2, amount: AMOUNT[type].def, target: null };
}

function example(m: Mission): string | null {
  const rng = seededRng(7);
  if (m.type === 'math') return mathProblem(m.difficulty, rng).question + ' = ?';
  if (m.type === 'typing') return `“${typingProblem(m.difficulty, rng).phrase}”`;
  if (m.type === 'memory') return ['3 tiles on a 3×3 grid', '4 tiles on a 3×3 grid', '6 tiles on a 4×4 grid', '7 tiles on a 4×4 grid'][m.difficulty - 1]!;
  if (m.type === 'tiles') return ['3×3, easy to spot', '4×4, subtle', '5×5, very subtle', '6×6, nearly identical'][m.difficulty - 1]!;
  if (m.type === 'shake') return ['A firm shake', 'A hard shake', 'A very hard shake', 'Shake like you mean it'][m.difficulty - 1]!;
  return null;
}

/** Where a mission can't run, what happens instead (stated in the editor so nobody is surprised at 6 AM). */
export function fallbackNote(t: MissionType): string | null {
  const meta = MISSION_META[t];
  if (meta.needs === 'motion' && platform.kind === 'desktop') return 'Laptops have no motion sensor, so on this laptop it becomes a hard math mission.';
  if (meta.needs === 'motion') return 'Needs a phone. On a laptop it becomes a hard math mission.';
  if (t === 'photo') return 'The reference photo stays on this device. Other devices use a hard math mission instead.';
  if (t === 'qr') return 'If the camera fails three times, it switches to a hard math mission so you are never locked in.';
  return null;
}

export function MissionEditor({ initial, onSave, onClose, onRemove }: { initial: Mission | null; onSave: (m: Mission) => void; onClose: () => void; onRemove?: () => void }) {
  const [m, setM] = useState<Mission | null>(initial);
  const [scanning, setScanning] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');

  if (!m) {
    return (
      <Sheet title="Choose a mission" onClose={onClose}>
        <p className="muted" style={{ marginTop: 0 }}>The alarm only stops when the mission is done. Pick something your sleepy self can’t do on autopilot.</p>
        <div className="mission-grid">
          {MISSION_TYPES.map((t) => {
            const meta = MISSION_META[t];
            const I = meta.icon;
            return (
              <button key={t} className="mission-tile" onClick={() => setM(defaultMission(t))}>
                <I />
                <strong>{meta.name}</strong>
                <span>{meta.blurb}</span>
                {meta.needs && <em>{meta.needs === 'camera' ? 'Camera' : 'Phone'}</em>}
              </button>
            );
          })}
        </div>
      </Sheet>
    );
  }

  const meta = MISSION_META[m.type];
  const a = AMOUNT[m.type];
  const ex = example(m);
  const note = fallbackNote(m.type);
  const photo = m.type === 'photo' ? refPhoto(m.target) : null;
  const questions = m.questions ?? [];
  const canSave = m.type === 'quiz' ? questions.length > 0 : (m.type !== 'qr' && m.type !== 'photo') || !!m.target;
  const amountMax = m.type === 'quiz' ? Math.max(1, Math.min(a.max, questions.length)) : a.max;
  const hasDifficulty = ['math', 'typing', 'memory', 'tiles', 'shake'].includes(m.type);

  return (
    <Sheet
      title={meta.name}
      onClose={onClose}
      actions={!initial ? <button className="icon-btn" aria-label="Back to missions" onClick={() => setM(null)}><ChevronLeft /></button> : undefined}
    >
      <div className="stack" style={{ gap: 18 }}>
        <p className="muted" style={{ margin: 0 }}>{meta.blurb}</p>

        {hasDifficulty && (
          <div className="field">
            <span>Difficulty</span>
            <Seg label="Difficulty" value={m.difficulty} options={DIFFICULTY.map((d, i) => ({ value: i + 1, label: d }))} onChange={(v) => setM({ ...m, difficulty: v })} />
            {ex && <div className="example num">{ex}</div>}
          </div>
        )}

        {m.type === 'quiz' && (
          <QuizQuestions items={questions} onChange={(qs) => setM({ ...m, questions: qs, amount: Math.max(1, Math.min(m.amount, qs.length || 1)) })} />
        )}

        {amountMax > 1 && (
          <div className="row between">
            <span className="label">How many {meta.unit}s</span>
            <Stepper label={`${meta.unit}s`} value={Math.min(m.amount, amountMax)} min={a.min} max={amountMax} step={a.step} onChange={(v) => setM({ ...m, amount: v })} />
          </div>
        )}

        {m.type === 'qr' && (
          <div className="stack">
            <div className="label">The code you’ll scan</div>
            <p className="hint" style={{ margin: 0 }}>Print any QR code or use a product barcode, and keep it far from your bed, like the bathroom or kitchen.</p>
            {m.target && !scanning && <div className="card card-pad row"><Check style={{ color: 'var(--good)' }} /><span className="mono grow ellipsis">{m.target}</span></div>}
            {scanning ? (
              <>
                <CameraView onError={setCamError} onFrame={async (img) => {
                  const code = decodeQr(img) ?? (await decodeBarcode(img));
                  if (code) { setM({ ...m, target: code }); setScanning(false); navigator.vibrate?.(60); }
                }} />
                {camError && <div className="error-text">{camError}</div>}
                <button className="btn btn-quiet" onClick={() => setScanning(false)}>Cancel</button>
              </>
            ) : (
              <div className="row wrap">
                {hasCamera() && <button className="btn btn-quiet" onClick={() => { setCamError(null); setScanning(true); }}><CameraIcon />{m.target ? 'Scan again' : 'Scan the code now'}</button>}
              </div>
            )}
            <div className="field">
              <span>Or type the code’s text</span>
              <div className="row">
                <input className="input grow" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="e.g. JAAGO-BATHROOM" maxLength={500} />
                <button className="btn btn-quiet" disabled={!typed.trim()} onClick={() => { setM({ ...m, target: typed.trim() }); setTyped(''); }}>Use</button>
              </div>
            </div>
          </div>
        )}

        {m.type === 'photo' && (
          <div className="stack">
            <div className="label">The spot you’ll photograph</div>
            <p className="hint" style={{ margin: 0 }}>Choose something that doesn’t move, in good light, far from bed. In the morning, take the picture from about the same angle.</p>
            {scanning ? (
              <PhotoCapture onDone={(id) => { setM({ ...m, target: id }); setScanning(false); }} onCancel={() => setScanning(false)} />
            ) : (
              <>
                <div className="photo-picks">
                  {refPhotos().map((p) => (
                    <button key={p.id} className={`photo-pick${p.id === m.target ? ' on' : ''}`} onClick={() => setM({ ...m, target: p.id })} aria-pressed={p.id === m.target}>
                      <img src={p.thumb} alt="" /><span>{p.name}</span>
                    </button>
                  ))}
                </div>
                {hasCamera() && <button className="btn btn-quiet" onClick={() => setScanning(true)}><CameraIcon />{photo ? 'Take a new reference photo' : 'Take the reference photo'}</button>}
              </>
            )}
          </div>
        )}

        {note && <p className="hint" style={{ margin: 0 }}>{note}</p>}

        <div className="row" style={{ marginTop: 6 }}>
          {onRemove && <button className="btn btn-danger" onClick={onRemove}>Remove</button>}
          <button className="btn btn-primary grow" disabled={!canSave} onClick={() => onSave(m)}>{canSave ? 'Use this mission' : m.type === 'quiz' ? 'Add a question first' : m.type === 'qr' ? 'Scan or type a code first' : 'Take a photo first'}</button>
        </div>
      </div>
    </Sheet>
  );
}

/** The person's own questions. Each needs a question and an answer; "|" separates other accepted answers. */
function QuizQuestions({ items, onChange }: { items: QuizItem[]; onChange: (items: QuizItem[]) => void }) {
  const [q, setQ] = useState('');
  const [a, setA] = useState('');
  const full = items.length >= QUIZ_MAX_QUESTIONS;
  const add = () => {
    if (!q.trim() || !a.trim() || full) return;
    onChange([...items, { q: q.trim().slice(0, 140), a: a.trim().slice(0, 60) }]);
    setQ(''); setA('');
  };
  return (
    <div className="stack">
      <div className="label">Your questions{items.length ? ` (${items.length} of ${QUIZ_MAX_QUESTIONS})` : ''}</div>
      {items.length === 0 && <p className="hint" style={{ margin: 0 }}>Add things you want in your head first thing, like a formula before an exam. A wrong answer shows the right one and asks another question.</p>}
      {items.length > 0 && (
        <ul className="quiz-list">
          {items.map((it, i) => (
            <li key={i} className="quiz-item">
              <div className="grow"><strong>{it.q}</strong><span className="mono">{it.a.split('|').join(' or ')}</span></div>
              <button className="icon-btn" aria-label={`Delete question ${i + 1}`} onClick={() => onChange(items.filter((_, k) => k !== i))}><Trash2 /></button>
            </li>
          ))}
        </ul>
      )}
      {full ? <p className="hint" style={{ margin: 0 }}>That’s the most one alarm can hold. Delete one to add another.</p> : (
        <form className="quiz-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <label className="field"><span>Question</span><input className="input" value={q} maxLength={140} onChange={(e) => setQ(e.target.value)} placeholder="Newton’s second law?" /></label>
          <label className="field"><span>Answer</span><input className="input" value={a} maxLength={60} onChange={(e) => setA(e.target.value)} placeholder="F = ma" autoCapitalize="off" /></label>
          <p className="hint" style={{ margin: 0 }}>Spaces, capitals and symbols like × don’t count. To accept more than one answer, separate them with |, like 9.8|9.81.</p>
          <button className="btn btn-quiet" disabled={!q.trim() || !a.trim()}><Plus />Add question</button>
        </form>
      )}
    </div>
  );
}

function PhotoCapture({ onDone, onCancel }: { onDone: (id: string) => void; onCancel: () => void }) {
  const last = useRef<ImageData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('Bathroom sink');
  return (
    <div className="stack">
      <CameraView onError={setErr} onFrame={(img) => { last.current = img; }} />
      {err && <div className="error-text">{err}</div>}
      <input className="input" value={name} onChange={(e) => setName(e.target.value.slice(0, 30))} aria-label="Name this spot" />
      <div className="row">
        <button className="btn btn-quiet" onClick={onCancel}><RotateCcw />Cancel</button>
        <button className="btn btn-primary grow" onClick={() => {
          if (!last.current) return setErr('The camera isn’t ready yet.');
          const p = captureRef(last.current, name.trim() || 'My spot');
          saveRefPhoto(p);
          onDone(p.id);
        }}><CameraIcon />Save this view</button>
      </div>
    </div>
  );
}

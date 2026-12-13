import { useEffect, useRef, useState } from 'react';
import { Play, Square, Upload, Trash2, Check, Mic } from 'lucide-react';
import { SOUNDS } from '@jaago/core';
import { Sheet } from './ui';
import { addCustomSound, customSounds, deleteCustomSound, onPreviewStop, preview, previewingId, stopPreview } from '../lib/audio';
import { toast } from '../lib/store';
import { platform } from '../platform';
import { RECORD_MAX_SECONDS, canRecord, recordingToWav } from '../lib/wav';

export function soundName(id: string, custom: { id: string; name: string }[] = []): string {
  return SOUNDS.find((s) => s.id === id)?.name ?? custom.find((c) => c.id === id)?.name ?? (id.startsWith('custom:') ? 'Your sound' : 'Klaxon');
}

function Bars({ n }: { n: 1 | 2 | 3 }) {
  return (
    <span className="bars" aria-label={['Gentle', 'Firm', 'Loud'][n - 1]}>
      {[1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} style={{ height: 4 + i * 4 }} />)}
    </span>
  );
}

export function SoundPicker({ value, volume, onPick, onClose }: { value: string; volume: number; onPick: (id: string) => void; onClose: () => void }) {
  const [playing, setPlaying] = useState<string | null>(previewingId());
  const [custom, setCustom] = useState<{ id: string; name: string }[]>([]);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { void customSounds().then(setCustom); return onPreviewStop(() => setPlaying(null)); }, []);
  useEffect(() => () => stopPreview(), []);

  const toggle = async (id: string) => {
    const on = await preview(id, volume);
    setPlaying(on ? id : null);
  };

  const [recording, setRecording] = useState(false);
  const upload = async (f: File) => {
    try {
      const s = await addCustomSound(f);
      await platform.storeSound?.(s.id, await f.arrayBuffer());
      setCustom(await customSounds());
      onPick(s.id);
      toast(`Added "${s.name}"`);
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    }
  };

  const item = (id: string, name: string, desc: string, bars: 1 | 2 | 3 | null, removable = false) => (
    <div key={id} className={`sound-row${value === id ? ' on' : ''}`}>
      <button className="sound-main" onClick={() => onPick(id)} aria-pressed={value === id}>
        <span className="sound-check">{value === id && <Check />}</span>
        <span className="grow"><strong>{name}</strong><span>{desc}</span></span>
        {bars && <Bars n={bars} />}
      </button>
      <button className="icon-btn" aria-label={playing === id ? `Stop ${name}` : `Play ${name}`} onClick={() => void toggle(id)}>{playing === id ? <Square /> : <Play />}</button>
      {removable && <button className="icon-btn" aria-label={`Delete ${name}`} onClick={async () => { await deleteCustomSound(id); setCustom(await customSounds()); if (value === id) onPick('klaxon'); }}><Trash2 /></button>}
    </div>
  );

  return (
    <Sheet title="Sound" onClose={onClose}>
      <div className="sound-list">
        {SOUNDS.map((s) => item(s.id, s.name, s.description, s.intensity))}
        {custom.map((c) => item(c.id, c.name, 'Your file, kept on this device', null, true))}
      </div>
      <input ref={file} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
      {recording ? <Recorder onSave={(f) => { setRecording(false); void upload(f); }} onCancel={() => setRecording(false)} /> : (
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn btn-quiet grow" onClick={() => file.current?.click()}><Upload />Use a sound file</button>
          {canRecord() && <button className="btn btn-quiet grow" onClick={() => { stopPreview(); setRecording(true); }}><Mic />Record your voice</button>}
        </div>
      )}
      <p className="hint">Your own sounds and recordings ring on this device. Other devices play Klaxon instead. Every built-in sound was made for Jaago and is free to share (CC0).</p>
    </Sheet>
  );
}

/** Record up to 30 seconds from the microphone, listen back, name it, keep it. Saved as WAV so every device type can play it. */
function Recorder({ onSave, onCancel }: { onSave: (f: File) => void; onCancel: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'rec' | 'review' | 'busy'>('idle');
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('My wake-up call');
  const [clip, setClip] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<number>(0);
  useEffect(() => () => { window.clearInterval(timer.current); rec.current?.stream.getTracks().forEach((t) => t.stop()); }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const start = async () => {
    setErr(null);
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }); }
    catch { setErr('Jaago can’t use the microphone. Allow it in this device’s settings and try again.'); return; }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream);
    rec.current = r;
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      window.clearInterval(timer.current);
      stream.getTracks().forEach((t) => t.stop());
      setPhase('busy');
      try {
        const f = await recordingToWav(new Blob(chunks, { type: r.mimeType }), 'clip');
        setClip(f); setUrl(URL.createObjectURL(f)); setPhase('review');
      } catch {
        setErr('That recording couldn’t be read. Try again, a little closer to the microphone.'); setPhase('idle');
      }
    };
    const began = Date.now();
    setSecs(0); setPhase('rec');
    r.start(250);
    timer.current = window.setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSecs(s);
      if (s >= RECORD_MAX_SECONDS && r.state === 'recording') r.stop();
    }, 200);
  };
  const stop = () => { if (rec.current?.state === 'recording') rec.current.stop(); };
  const save = () => { if (clip) onSave(new File([clip], `${name.trim() || 'My recording'}.wav`, { type: 'audio/wav' })); };

  return (
    <div className="recorder card" style={{ marginTop: 14 }}>
      {phase === 'idle' && (
        <>
          <p className="hint" style={{ margin: 0 }}>Say something that gets you up, or ask a friend to record a message. Up to {RECORD_MAX_SECONDS} seconds. It plays on repeat until you stop the alarm.</p>
          <div className="row"><button className="btn btn-quiet grow" onClick={onCancel}>Cancel</button><button className="btn btn-primary grow" onClick={() => void start()}><Mic />Start recording</button></div>
        </>
      )}
      {phase === 'rec' && (
        <>
          <div className="rec-live" aria-live="polite"><i className="rec-dot" aria-hidden="true" /><span className="num">0:{String(secs).padStart(2, '0')}</span><span className="hint">of 0:{RECORD_MAX_SECONDS}</span></div>
          <button className="btn btn-primary btn-block" onClick={stop}><Square />Stop</button>
        </>
      )}
      {phase === 'busy' && <p className="hint" style={{ margin: 0 }}>Getting your clip ready…</p>}
      {phase === 'review' && url && (
        <>
          <audio src={url} controls className="rec-audio" />
          <label className="field"><span>Name</span><input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <div className="row"><button className="btn btn-quiet grow" onClick={() => { setClip(null); setUrl(null); setPhase('idle'); }}>Record again</button><button className="btn btn-primary grow" onClick={save}>Use this</button></div>
        </>
      )}
      {err && <p className="banner bad" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}

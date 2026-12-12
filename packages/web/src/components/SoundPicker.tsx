import { useEffect, useRef, useState } from 'react';
import { Play, Square, Upload, Trash2, Check } from 'lucide-react';
import { SOUNDS } from '@jaago/core';
import { Sheet } from './ui';
import { addCustomSound, customSounds, deleteCustomSound, onPreviewStop, preview, previewingId, stopPreview } from '../lib/audio';
import { toast } from '../lib/store';
import { platform } from '../platform';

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
      <button className="btn btn-quiet btn-block" style={{ marginTop: 14 }} onClick={() => file.current?.click()}><Upload />Use my own sound file</button>
      <p className="hint">Your own file rings on this device. Other devices play Klaxon instead. Every built-in sound was made for Jaago and is free to share (CC0).</p>
    </Sheet>
  );
}

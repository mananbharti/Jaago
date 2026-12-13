/** Turns a microphone recording into a 16-bit mono WAV, which every Jaago engine can play (browser, Android, laptop). */

/** Scales so the loudest sample sits at `peak`, so a quiet voice clip still wakes you. Leaves silence alone. */
export function normalize(samples: Float32Array, peak = 0.95): Float32Array {
  let max = 0;
  for (const s of samples) max = Math.max(max, Math.abs(s));
  if (max < 1e-4) return samples;
  const k = peak / max;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i]! * k;
  return out;
}

export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}

export const RECORD_MAX_SECONDS = 30;
const RATE = 22050;

/** Decodes whatever the recorder produced (webm, ogg, mp4), mixes to mono at 22.05 kHz and returns a WAV file. */
export async function recordingToWav(blob: Blob, name: string): Promise<File> {
  const data = await blob.arrayBuffer();
  const tmp = new AudioContext();
  let decoded: AudioBuffer;
  try { decoded = await tmp.decodeAudioData(data); } finally { void tmp.close(); }
  const seconds = Math.min(decoded.duration, RECORD_MAX_SECONDS);
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(seconds * RATE)), RATE);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  const wav = encodeWav(normalize(out.getChannelData(0)), RATE);
  return new File([wav], `${name}.wav`, { type: 'audio/wav' });
}

export function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof OfflineAudioContext !== 'undefined';
}

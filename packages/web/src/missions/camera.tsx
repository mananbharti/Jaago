import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { fingerprint, type Fingerprint } from '@jaago/core';
import { load, save } from '../lib/storage';

export function hasCamera(): boolean {
  return !!navigator.mediaDevices?.getUserMedia;
}

/** Live back-camera preview. Calls onFrame with the current frame ~6 times a second. */
export function CameraView({ onFrame, onError, className }: { onFrame?: (img: ImageData) => void; onError?: (msg: string) => void; className?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  const frame = useRef(onFrame);
  frame.current = onFrame;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let live = true;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (!live) return stream.getTracks().forEach((t) => t.stop());
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        setReady(true);
        canvas.current = document.createElement('canvas');
        timer = window.setInterval(() => {
          if (!v.videoWidth || !frame.current) return;
          const w = 480, h = Math.round((v.videoHeight / v.videoWidth) * w);
          const c = canvas.current!;
          c.width = w; c.height = h;
          const g = c.getContext('2d', { willReadFrequently: true })!;
          g.drawImage(v, 0, 0, w, h);
          frame.current(g.getImageData(0, 0, w, h));
        }, 160);
      } catch (e) {
        const name = (e as Error).name;
        onError?.(name === 'NotAllowedError' ? 'Camera permission was refused. Allow the camera for Jaago in your settings.' : name === 'NotFoundError' ? 'No camera found on this device.' : 'The camera could not start.');
      }
    })();
    return () => { live = false; if (timer) clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`camera ${className ?? ''}`}>
      <video ref={video} playsInline muted />
      {!ready && <div className="camera-wait">Starting camera…</div>}
      <div className="camera-frame" aria-hidden="true" />
    </div>
  );
}

export function decodeQr(img: ImageData): string | null {
  const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  return r?.data ? r.data.slice(0, 500) : null;
}

/** Native barcode support (1D codes like the barcode on a toothpaste box) where the browser has it. */
let detector: any = null;
export async function decodeBarcode(img: ImageData): Promise<string | null> {
  const BD = (window as any).BarcodeDetector;
  if (!BD) return null;
  try {
    detector ??= new BD();
    const found = await detector.detect(img);
    return found[0]?.rawValue ? String(found[0].rawValue).slice(0, 500) : null;
  } catch {
    return null;
  }
}

// Registered reference photos live on this device: fingerprint + a small thumbnail.
export interface RefPhoto { id: string; name: string; fp: Fingerprint; thumb: string; at: number }
export function refPhotos(): RefPhoto[] {
  return load<RefPhoto[]>('photos', []);
}
export function saveRefPhoto(p: RefPhoto): void {
  save('photos', [p, ...refPhotos().filter((x) => x.id !== p.id)].slice(0, 12));
}
export function refPhoto(id: string | null): RefPhoto | null {
  return id ? refPhotos().find((p) => p.id === id) ?? null : null;
}

export function captureRef(img: ImageData, name: string): RefPhoto {
  const c = document.createElement('canvas');
  const w = 160, h = Math.round((img.height / img.width) * w);
  const src = document.createElement('canvas');
  src.width = img.width; src.height = img.height;
  src.getContext('2d')!.putImageData(img, 0, 0);
  c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(src, 0, 0, w, h);
  return { id: `ph_${Date.now().toString(36)}`, name, fp: fingerprint(img.data, img.width, img.height), thumb: c.toDataURL('image/jpeg', 0.7), at: Date.now() };
}

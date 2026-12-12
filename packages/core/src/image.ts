/**
 * Photo mission: compare a new camera frame with the registered reference.
 * A fingerprint is a 16×16 grayscale thumbnail (normalised for brightness)
 * plus a 4×4×4 colour histogram. It works best when the person photographs
 * the same spot from roughly the same angle, like a bathroom sink.
 */
export interface Fingerprint { v: 1; gray: number[]; hist: number[] }

/** rgba: RGBA bytes of a width×height image. */
export function fingerprint(rgba: ArrayLike<number>, width: number, height: number): Fingerprint {
  const N = 16;
  const gray = new Array<number>(N * N).fill(0);
  const counts = new Array<number>(N * N).fill(0);
  const hist = new Array<number>(64).fill(0);
  for (let y = 0; y < height; y++) {
    const gy = Math.min(N - 1, Math.floor((y * N) / height));
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = rgba[i] ?? 0, g = rgba[i + 1] ?? 0, b = rgba[i + 2] ?? 0;
      const gx = Math.min(N - 1, Math.floor((x * N) / width));
      const cell = gy * N + gx;
      gray[cell]! += 0.299 * r + 0.587 * g + 0.114 * b;
      counts[cell]!++;
      hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]!++;
    }
  }
  for (let i = 0; i < gray.length; i++) gray[i] = counts[i] ? gray[i]! / counts[i]! : 0;
  const mean = gray.reduce((s, v) => s + v, 0) / gray.length;
  const sd = Math.sqrt(gray.reduce((s, v) => s + (v - mean) ** 2, 0) / gray.length) || 1;
  const total = width * height || 1;
  return { v: 1, gray: gray.map((v) => +((v - mean) / sd).toFixed(3)), hist: hist.map((h) => +(h / total).toFixed(4)) };
}

/** Similarity 0..1 (1 = same picture). */
export function similarity(a: Fingerprint, b: Fingerprint): number {
  let dot = 0;
  for (let i = 0; i < a.gray.length; i++) dot += (a.gray[i] ?? 0) * (b.gray[i] ?? 0);
  const corr = dot / a.gray.length; // Pearson correlation of normalised thumbnails, -1..1
  let inter = 0;
  for (let i = 0; i < a.hist.length; i++) inter += Math.min(a.hist[i] ?? 0, b.hist[i] ?? 0);
  return Math.max(0, 0.65 * ((corr + 1) / 2) + 0.35 * inter);
}

/** Threshold used by the photo mission. */
export const PHOTO_MATCH_THRESHOLD = 0.78;

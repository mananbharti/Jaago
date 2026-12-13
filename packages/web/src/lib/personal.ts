/** Small things that make Jaago feel like the person's own: their name, colour and background. */

export const ACCENTS = [
  { id: 'ember', name: 'Ember', color: '#f2a65a', ink: '#2a1a0c' },
  { id: 'coral', name: 'Coral', color: '#ff7a59', ink: '#2b0f06' },
  { id: 'rose', name: 'Rose', color: '#f28bb0', ink: '#2c0c18' },
  { id: 'violet', name: 'Violet', color: '#b79cff', ink: '#1a1030' },
  { id: 'sky', name: 'Sky', color: '#7cc4f5', ink: '#06202f' },
  { id: 'mint', name: 'Mint', color: '#7ad7b0', ink: '#06261a' },
] as const;
export type Accent = (typeof ACCENTS)[number]['id'];
export type Theme = 'night' | 'black';

export function accentOf(id: string | undefined) {
  return ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];
}

/** Hex like #f2a65a to an rgba() with the given alpha, for tinted backgrounds. */
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Puts the chosen accent and background on the page. Safe to call on every settings change. */
export function applyLook(root: HTMLElement, accent: string | undefined, theme: Theme | undefined): void {
  const a = accentOf(accent);
  root.style.setProperty('--ember', a.color);
  root.style.setProperty('--ember-dim', tint(a.color, 0.14));
  root.style.setProperty('--ember-ink', a.ink);
  root.dataset.theme = theme === 'black' ? 'black' : 'night';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'black' ? '#000000' : '#0E0F13');
}

/** The first name to greet with: what they asked to be called, else their account name, else nothing. */
export function firstName(callMe: string | undefined, accountName: string | undefined): string {
  const n = (callMe?.trim() || accountName?.trim() || '').split(/\s+/)[0] ?? '';
  return n.slice(0, 24);
}

export function greeting(hour: number, name: string): string {
  const g = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return name ? `${g}, ${name}` : g;
}

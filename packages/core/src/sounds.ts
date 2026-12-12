/** Built-in sounds. All are synthesized by sounds/generate.mjs and released under CC0. */
export interface SoundInfo { id: string; name: string; description: string; intensity: 1 | 2 | 3 }

export const SOUNDS: readonly SoundInfo[] = [
  { id: 'klaxon', name: 'Klaxon', description: 'Harsh two-tone horn. The loudest.', intensity: 3 },
  { id: 'nuclear', name: 'Meltdown', description: 'Rising siren with a pulsing buzz.', intensity: 3 },
  { id: 'buzzer', name: 'Buzzer', description: 'Square-wave game-show buzzer bursts.', intensity: 3 },
  { id: 'digital', name: 'Digital', description: 'Classic four-beep bedside clock.', intensity: 2 },
  { id: 'siren', name: 'Siren', description: 'Smooth up-and-down emergency siren.', intensity: 3 },
  { id: 'bell', name: 'School Bell', description: 'Fast metallic bell ringing.', intensity: 2 },
  { id: 'chirp', name: 'Chirps', description: 'Bright bird-like chirps.', intensity: 2 },
  { id: 'chime', name: 'Rising Chime', description: 'Climbing chime arpeggio.', intensity: 1 },
  { id: 'sunrise', name: 'Sunrise', description: 'Soft warm chord that swells.', intensity: 1 },
  { id: 'marimba', name: 'Marimba', description: 'Gentle wooden melody.', intensity: 1 },
] as const;

export function isBuiltinSound(id: string): boolean {
  return SOUNDS.some((s) => s.id === id);
}

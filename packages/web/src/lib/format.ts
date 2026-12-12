import { DateTime } from 'luxon';

export type Clock = '12h' | '24h';

export function defaultClock(): Clock {
  try {
    const hc = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
    return hc === 'h11' || hc === 'h12' ? '12h' : '24h';
  } catch {
    return '24h';
  }
}

/** "07:30" → { main: "7:30", suffix: "AM" } or { main: "07:30", suffix: "" }. */
export function splitTime(hhmm: string, clock: Clock): { main: string; suffix: string } {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  if (clock === '24h') return { main: hhmm, suffix: '' };
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { main: `${h12}:${String(m).padStart(2, '0')}`, suffix: h < 12 ? 'AM' : 'PM' };
}

export function fmtTime(hhmm: string, clock: Clock): string {
  const t = splitTime(hhmm, clock);
  return t.suffix ? `${t.main} ${t.suffix}` : t.main;
}

export function fmtMs(ms: number, clock: Clock, zone?: string): string {
  return fmtTime(DateTime.fromMillis(ms, zone ? { zone } : {}).toFormat('HH:mm'), clock);
}

/** "today", "tomorrow", "Fri 14 Dec" */
export function relDay(ms: number, now = Date.now(), zone?: string): string {
  const d = DateTime.fromMillis(ms, zone ? { zone } : {}).startOf('day');
  const n = DateTime.fromMillis(now, zone ? { zone } : {}).startOf('day');
  const diff = Math.round(d.diff(n, 'days').days);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return d.toFormat('ccc d LLL');
}

/** Human duration, spoken style: "7 h 12 min", "45 min", "under a minute". */
export function spokenDuration(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min === 0) return 'under a minute';
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return h ? `${d} d ${h} h` : `${d} d`;
  if (h > 0) return m ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}

/** Sleep cycles of 90 minutes, as a friendly fraction: 4½. */
export function cyclesText(ms: number, fallAsleepMin = 15): string {
  const c = Math.max(0, (ms / 60000 - fallAsleepMin) / 90);
  const whole = Math.floor(c);
  const frac = c - whole;
  const half = frac >= 0.33 && frac < 0.83;
  const n = frac >= 0.83 ? whole + 1 : whole;
  if (n === 0 && !half) return 'less than one sleep cycle';
  const s = `${n === 0 ? '' : n}${half ? '½' : ''}`;
  return `${s} sleep cycle${n === 1 && !half ? '' : 's'}`;
}

export function hhmmFromMs(ms: number, zone?: string): string {
  return DateTime.fromMillis(ms, zone ? { zone } : {}).toFormat('HH:mm');
}

export function localZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function plural(n: number, one: string, many = one + 's'): string {
  return `${n} ${n === 1 ? one : many}`;
}

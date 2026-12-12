/** Weather after waking, from Open-Meteo (free, no key; data CC BY 4.0, credited in the UI). */
import type { City } from './types';

export interface Weather { temp: number; feels: number; code: number; high: number; low: number; rainChance: number; text: string }

const CODES: [number[], string][] = [
  [[0], 'Clear sky'], [[1], 'Mostly clear'], [[2], 'Partly cloudy'], [[3], 'Overcast'], [[45, 48], 'Fog'],
  [[51, 53, 55, 56, 57], 'Drizzle'], [[61, 63, 65, 66, 67], 'Rain'], [[71, 73, 75, 77], 'Snow'],
  [[80, 81, 82], 'Rain showers'], [[85, 86], 'Snow showers'], [[95, 96, 99], 'Thunderstorm'],
];

export function weatherText(code: number): string {
  return CODES.find(([c]) => c.includes(code))?.[1] ?? 'Weather';
}

export async function searchCity(q: string, signal?: AbortSignal): Promise<City[]> {
  if (q.trim().length < 2) return [];
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(q.trim())}`, { signal });
  if (!r.ok) throw new Error('City search is unavailable right now.');
  const d = await r.json();
  return (d.results ?? []).map((x: any) => ({ name: [x.name, x.admin1].filter(Boolean).join(', '), country: x.country_code ?? '', lat: x.latitude, lon: x.longitude, tz: x.timezone }));
}

let cache: { key: string; at: number; w: Weather } | null = null;

export async function weatherFor(c: City): Promise<Weather> {
  const key = `${c.lat},${c.lon}`;
  if (cache && cache.key === key && Date.now() - cache.at < 20 * 60_000) return cache.w;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&current=temperature_2m,apparent_temperature,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`;
  const r = await fetch(url);
  if (!r.ok) throw new Error('Weather is unavailable right now.');
  const d = await r.json();
  const w: Weather = {
    temp: Math.round(d.current.temperature_2m), feels: Math.round(d.current.apparent_temperature), code: d.current.weather_code,
    high: Math.round(d.daily.temperature_2m_max[0]), low: Math.round(d.daily.temperature_2m_min[0]),
    rainChance: d.daily.precipitation_probability_max[0] ?? 0, text: weatherText(d.current.weather_code),
  };
  cache = { key, at: Date.now(), w };
  return w;
}

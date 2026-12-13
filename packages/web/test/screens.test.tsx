/**
 * Smoke test: every main screen renders with a realistic store, so a typo can't blank the app.
 * Runs in Node with a tiny browser stand-in; effects don't run here, only rendering.
 */
import { describe, it, expect, beforeAll } from 'vitest';

const mem = new Map<string, string>();
const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0 };
const g = globalThis as any;
g.window = g;
g.localStorage = storage;
g.sessionStorage = storage;
g.location = { href: 'https://jaago.test/', origin: 'https://jaago.test', pathname: '/', hash: '', search: '', host: 'jaago.test', protocol: 'https:' };
g.navigator ??= {};
try { Object.defineProperty(g.navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 14) Test', configurable: true }); } catch { /* read-only in some Node versions */ }
g.addEventListener = () => {};
g.removeEventListener = () => {};
g.document = { documentElement: { style: { setProperty() {} }, dataset: {} }, querySelector: () => null, addEventListener() {}, removeEventListener() {}, visibilityState: 'visible', body: { style: {} } };
g.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
g.indexedDB = undefined;

let render: (el: any) => string;
let React: typeof import('react');

beforeAll(async () => {
  React = await import('react');
  render = (await import('react-dom/server')).renderToString;
  const store = await import('../src/lib/store');
  const now = Date.now();
  const log = (d: number, o = {}) => ({ key: `a@${now - d * 864e5}`, alarmId: 'a', label: 'Lunch', source: 'alarm', from: null, scheduledAt: now - d * 864e5, rangAt: now - d * 864e5, endedAt: now - d * 864e5 + 80_000, outcome: 'dismissed', snoozes: 0, missionMs: 30_000, wakeCheck: null, ...o });
  store.createAlarm?.({ label: 'Lunch', time: '13:30', tz: 'Asia/Kolkata' } as any);
  (store.getState() as any).history = [log(0), log(1, { snoozes: 1 }), log(2, { outcome: 'missed' }), log(3)];
  store.updateSettings({ callMe: 'Manan', accent: 'mint', onboarded: true });
});

describe('screens render', () => {
  it('home shows the greeting and the alarm', async () => {
    const { AlarmsScreen } = await import('../src/screens/AlarmsScreen');
    const html = render(React.createElement(AlarmsScreen, { onNightstand: () => {} }));
    expect(html).toContain('Manan');
    expect(html).toContain('Lunch');
  });
  it('sleep shows wake-up stats', async () => {
    const { SleepScreen } = await import('../src/screens/SleepScreen');
    const html = render(React.createElement(SleepScreen, { onNightstand: () => {} }));
    expect(html).toContain('Wake-up stats');
    expect(html).toContain('day streak');
  });
  it('you shows make it yours', async () => {
    const { YouScreen } = await import('../src/screens/YouScreen');
    const html = render(React.createElement(YouScreen, { authOpen: false, setAuthOpen: () => {} }));
    expect(html).toContain('Make it yours');
    expect(html).toContain('Accent colour');
  });
  it('onboarding renders', async () => {
    const { Onboarding } = await import('../src/screens/Onboarding');
    expect(render(React.createElement(Onboarding, { onSignIn: () => {} }))).toContain('An alarm you can’t sleep through.');
  });
  it('the quiz mission editor and the quiz itself render', async () => {
    const { MissionEditor } = await import('../src/components/MissionEditor');
    const m = { type: 'quiz', difficulty: 2, amount: 1, target: null, questions: [{ q: 'Unit of force?', a: 'newton|N' }] };
    const html = render(React.createElement(MissionEditor, { initial: m as any, onSave: () => {}, onClose: () => {} }));
    expect(html).toContain('Unit of force?');
    expect(html).toContain('newton or N');
    const { MissionView } = await import('../src/missions/Missions');
    expect(render(React.createElement(MissionView, { mission: m as any, onProgress: () => {}, onDone: () => {}, onFallback: () => {} }))).toContain('Unit of force?');
  });
});

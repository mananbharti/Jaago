/**
 * App state: alarms (offline-first, synced last-writer-wins), the session with
 * a Jaago server, the active ring and everything around it. One small store,
 * no framework: React reads it with useStore().
 */
import { useSyncExternalStore } from 'react';
import {
  AlarmSchema, makeAlarm, mergeAlarms, nextFire, nextOccurrenceDate, patchAlarm, planOccurrences, pruneTombstones,
  startRing, snooze as snoozeRing, progress as ringProgress, missionDone as coreMissionDone, tick as ringTick, isAudible,
  type Alarm, type AlarmInput, type AlarmPatch, type Mission,
} from '@jaago/core';
import { Api, ApiError, type DeviceKind } from './api';
import { load, save } from './storage';
import { defaultClock, fmtMs, localZone, spokenDuration } from './format';
import type { ActiveRing, PendingWakeCheck, RingLog, RingRequest, SessionInfo, Settings, Toast } from './types';
import { platform, type NativeRing } from '../platform';

export interface State {
  alarms: Alarm[];
  settings: Settings;
  session: SessionInfo | null;
  conn: 'local' | 'connecting' | 'online' | 'offline';
  ring: ActiveRing | null;
  queue: RingRequest[];
  pendingCheck: PendingWakeCheck | null;
  briefing: { key: string; at: number; label: string } | null;
  history: RingLog[];
  toasts: Toast[];
  dirty: string[];
  lastSync: number;
  routineDone: Record<string, string[]>;
  missed: { label: string; at: number }[];
}

export const DEFAULT_SETTINGS: Settings = {
  clock: defaultClock(),
  server: '',
  deviceName: platform.kind === 'desktop' ? 'My laptop' : platform.kind === 'android' ? 'My phone' : /iPhone|iPad/.test(navigator.userAgent) ? 'My iPhone' : 'This browser',
  city: null,
  quotes: true,
  briefing: true,
  routine: [
    { id: 'water', text: 'Drink a glass of water' },
    { id: 'light', text: 'Open the curtains' },
    { id: 'bed', text: 'Make the bed' },
  ],
  bedtime: { enabled: false, wakeHHMM: null, cycles: 5, remindMinutesBefore: 30 },
  naps: [10, 20, 30],
  onboarded: false,
  snoozeDelaySeconds: 0,
  callMe: '',
  accent: 'ember',
  theme: 'night',
};

let state: State = {
  alarms: load<Alarm[]>('alarms', []).filter((a) => AlarmSchema.safeParse(a).success),
  settings: { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>('settings', {}) },
  session: load<SessionInfo | null>('session', null),
  conn: 'local',
  ring: load<ActiveRing | null>('ring', null),
  queue: [],
  pendingCheck: load<PendingWakeCheck | null>('pendingCheck', null),
  briefing: null,
  history: load<RingLog[]>('history', []),
  toasts: [],
  dirty: load<string[]>('dirty', []),
  lastSync: load<number>('lastSync', 0),
  routineDone: load<Record<string, string[]>>('routineDone', {}),
  missed: [],
};

const listeners = new Set<() => void>();
const PERSIST: (keyof State)[] = ['alarms', 'settings', 'session', 'ring', 'pendingCheck', 'history', 'dirty', 'lastSync', 'routineDone'];

export function getState(): State {
  return state;
}

function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const k of Object.keys(patch) as (keyof State)[]) if (PERSIST.includes(k)) save(k, state[k]);
  if ('alarms' in patch || 'ring' in patch || 'pendingCheck' in patch) void replan();
  listeners.forEach((l) => l());
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state), () => sel(state));
}

// ---------- toasts ----------
let toastId = 0;
export function toast(text: string, opts: Omit<Toast, 'id' | 'text'> = {}): void {
  const t: Toast = { id: ++toastId, text, ...opts };
  set({ toasts: [...state.toasts.slice(-2), t] });
  window.setTimeout(() => dismissToast(t.id), t.ms ?? (t.action ? 6000 : 3500));
}
export function dismissToast(id: number): void {
  if (state.toasts.some((t) => t.id === id)) set({ toasts: state.toasts.filter((t) => t.id !== id) });
}

// ---------- settings ----------
export function updateSettings(p: Partial<Settings>): void {
  set({ settings: { ...state.settings, ...p } });
  if ('server' in p) reconnect();
}

/** The web app talks to the server that served it; the laptop and Android apps need a URL. */
export function serverConfigured(): boolean {
  return platform.kind === 'web' || !!state.settings.server;
}

export function api(): Api {
  return new Api(state.settings.server, state.session?.token ?? null);
}

// ---------- alarms ----------
export function liveAlarms(s: State = state): Alarm[] {
  return s.alarms.filter((a) => !a.deleted);
}

export function ringsHere(a: Alarm): boolean {
  if (a.devices === 'all' || !state.session) return true;
  return a.devices.includes(state.session.deviceId);
}

function putLocal(a: Alarm): void {
  const others = state.alarms.filter((x) => x.id !== a.id);
  set({ alarms: [...others, a], dirty: state.session ? [...new Set([...state.dirty, a.id])] : state.dirty });
  void pushDirty();
}

export function createAlarm(input: Omit<AlarmInput, 'tz'> & { tz?: string }): Alarm {
  const a = makeAlarm({ tz: localZone(), ...input });
  putLocal(a);
  return a;
}

/** Import from an export file: newer copies win, same as sync. */
export function importAlarms(list: Alarm[]): number {
  const now = Date.now();
  const fresh = list.map((a) => ({ ...a, devices: 'all' as const, updatedAt: Math.max(now, a.updatedAt + 1) }));
  set({ alarms: mergeAlarms(state.alarms, fresh).merged, dirty: state.session ? [...new Set([...state.dirty, ...fresh.map((a) => a.id)])] : state.dirty });
  void pushDirty();
  void replan();
  return fresh.length;
}

export function updateAlarm(id: string, patch: AlarmPatch): Alarm | null {
  const a = state.alarms.find((x) => x.id === id);
  if (!a) return null;
  const next = patchAlarm(a, patch);
  putLocal(next);
  return next;
}

export function deleteAlarm(id: string): void {
  const a = state.alarms.find((x) => x.id === id);
  if (!a) return;
  putLocal({ ...a, deleted: true, enabled: false, updatedAt: Math.max(Date.now(), a.updatedAt + 1) });
  toast(`Deleted ${a.label ? `"${a.label}"` : 'alarm'}`, {
    action: { label: 'Undo', run: () => putLocal({ ...a, updatedAt: Date.now() }) },
  });
}

export function skipNext(id: string): void {
  const a = state.alarms.find((x) => x.id === id);
  if (!a) return;
  const date = a.skipDate ? null : nextOccurrenceDate(a, Date.now());
  const next = updateAlarm(id, { skipDate: date });
  if (next) {
    const n = nextFire(next, Date.now());
    toast(date ? `Skipping once. Next ring ${n ? fmtMs(n, state.settings.clock) : 'none'}` : 'Back on for the next ring');
  }
}

export function quickNap(minutes: number): void {
  const at = Date.now() + minutes * 60_000;
  const d = new Date(at);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  createAlarm({ label: `${minutes}-minute nap`, time: hhmm, date, missions: [], sound: 'chime', rampSeconds: 30, snooze: { enabled: true, minutes: 5, maxCount: 1 } });
  toast(`Nap alarm set for ${fmtMs(nextFireOrAt(hhmm, date), state.settings.clock)}`);
}
function nextFireOrAt(hhmm: string, date: string): number {
  return new Date(`${date}T${hhmm}:00`).getTime();
}

// ---------- session & sync ----------
export async function signIn(kind: 'login' | 'register', b: { username: string; password: string; displayName?: string }): Promise<void> {
  const a = new Api(state.settings.server);
  const deviceKind: DeviceKind = platform.kind;
  const s = kind === 'login'
    ? await a.login({ ...b, deviceName: state.settings.deviceName, deviceKind })
    : await a.register({ ...b, tz: localZone(), deviceName: state.settings.deviceName, deviceKind });
  adoptSession(s);
}

export async function pairWithCode(code: string): Promise<void> {
  const s = await new Api(state.settings.server).pairClaim({ code, deviceName: state.settings.deviceName, deviceKind: platform.kind });
  adoptSession(s);
}

function adoptSession(s: { token: string; deviceId: string; user: { id: string; username: string; displayName: string; tz: string; wakesPausedUntil: number | null } }): void {
  set({
    session: { token: s.token, deviceId: s.deviceId, userId: s.user.id, username: s.user.username, displayName: s.user.displayName, tz: s.user.tz, wakesPausedUntil: s.user.wakesPausedUntil },
    // Everything made on this device so far goes up on first sync.
    dirty: state.alarms.map((a) => a.id),
    lastSync: 0,
  });
  void (platform as any).setCloud?.(api().url, s.token);
  reconnect();
}

export async function signOut(): Promise<void> {
  try { await api().logout(); } catch { /* offline: drop the token anyway */ }
  ws?.close();
  void (platform as any).setCloud?.('', null);
  set({ session: null, conn: 'local', dirty: [], lastSync: 0 });
}

export function updateSession(p: Partial<SessionInfo>): void {
  if (state.session) set({ session: { ...state.session, ...p } });
}

let pushing = false;
async function pushDirty(): Promise<void> {
  if (!state.session || pushing || state.conn === 'offline') return;
  pushing = true;
  try {
    while (state.dirty.length) {
      const id = state.dirty[0]!;
      const a = state.alarms.find((x) => x.id === id);
      if (a) {
        const r = await api().putAlarm(a);
        if (!r.applied) mergeRemote([r.alarm]);
      }
      set({ dirty: state.dirty.filter((x) => x !== id) });
    }
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return handleUnauthorized();
    if (e instanceof ApiError && e.status === 400) {
      // The server refused this alarm (validation, limits): don't retry forever.
      toast(e.message, { tone: 'bad' });
      set({ dirty: state.dirty.slice(1) });
    }
  } finally {
    pushing = false;
  }
}

function mergeRemote(remote: Alarm[]): void {
  const clean = remote.map((r) => AlarmSchema.parse(r));
  const local = state.alarms.filter((l) => clean.some((r) => r.id === l.id));
  const { merged } = mergeAlarms(local, clean);
  const ids = new Set(merged.map((a) => a.id));
  set({ alarms: pruneTombstones([...state.alarms.filter((a) => !ids.has(a.id)), ...merged], Date.now()) });
}

export async function syncNow(): Promise<void> {
  if (!state.session) return;
  const r = await api().alarms(state.lastSync);
  mergeRemote(r.alarms);
  set({ lastSync: r.serverTime - 60_000 });
  await pushDirty();
}

function handleUnauthorized(): void {
  ws?.close();
  set({ session: null, conn: 'local' });
  toast('You were signed out on this device. Sign in again to sync.', { tone: 'bad', ms: 7000 });
}

let ws: WebSocket | null = null;
let retry = 0;
let retryTimer: number | null = null;

export function reconnect(): void {
  ws?.close();
  ws = null;
  if (retryTimer) clearTimeout(retryTimer);
  if (!state.session) return set({ conn: 'local' });
  connect();
}

function connect(): void {
  if (!state.session) return;
  set({ conn: 'connecting' });
  let sock: WebSocket;
  try { sock = new WebSocket(api().wsUrl()); } catch { return scheduleRetry(); }
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    set({ conn: 'online' });
    syncNow().catch(() => undefined);
  };
  sock.onmessage = (ev) => {
    let m: any;
    try { m = JSON.parse(String(ev.data)); } catch { return; }
    onServerMessage(m);
  };
  sock.onclose = (ev) => {
    if (ws !== sock) return;
    ws = null;
    if (ev.code === 4001) return handleUnauthorized();
    set({ conn: 'offline' });
    scheduleRetry();
  };
}

function scheduleRetry(): void {
  const delay = Math.min(60_000, 1000 * 2 ** retry++) * (0.75 + Math.random() * 0.5);
  retryTimer = window.setTimeout(connect, delay);
}

window.addEventListener('online', () => state.session && state.conn !== 'online' && reconnect());

function onServerMessage(m: any): void {
  if (m.type === 'alarm' && m.alarm) mergeRemote([m.alarm]);
  else if (m.type === 'me' && m.me) updateSession({ displayName: m.me.displayName, tz: m.me.tz, wakesPausedUntil: m.me.wakesPausedUntil });
  else if (m.type === 'ring') startRemoteRing(m);
  else if (m.type === 'ring.cancel') {
    const key = `ev:${m.eventId}`;
    if (state.ring?.req.key === key || state.ring?.req.alarmId === `w_${m.eventId}`) {
      endRing('cancelled');
      toast('The wake-up was cancelled by the person who sent it.');
    }
    set({ queue: state.queue.filter((q) => q.key !== key) });
  } else if (m.type === 'wake.notice' && m.kind === 'schedule') {
    toast(`${m.name} set a wake-up for ${fmtMs(m.fireAt, state.settings.clock)} with your "${m.linkLabel}" link`, { ms: 8000 });
  }
}

function reportStatus(req: RingRequest, status: 'rung' | 'snoozed' | 'dismissed' | 'missed'): void {
  if (!state.session) return;
  if (req.eventId && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'status', eventId: req.eventId, status }));
  else if (req.eventId) void api().eventStatus(req.eventId, status).catch(() => undefined);
  else if (req.alarmId?.startsWith('w_') && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'alarmStatus', alarmId: req.alarmId, status }));
}

// ---------- ringing ----------
const DEFAULT_REMOTE_MISSION: Mission = { type: 'math', difficulty: 2, amount: 3, target: null };

export function requestFromAlarm(a: Alarm, at: number): RingRequest {
  return {
    key: `${a.id}@${at}`, alarmId: a.id, eventId: null, source: a.source === 'link' ? 'link' : 'alarm',
    title: a.label || 'Alarm', from: a.source === 'link' ? a.sourceNote.split(' via ')[0] ?? null : a.source === 'ai' ? 'Your AI assistant' : null,
    scheduledAt: at, sound: a.sound, volume: a.volume, rampSeconds: a.rampSeconds, overrideSystemVolume: a.overrideSystemVolume,
    vibrate: a.vibrate, missions: a.missions, snooze: a.snooze, wakeCheck: a.wakeCheck,
  };
}

function startRemoteRing(m: { eventId: string; title: string; from: string; source: string; sound: string; useMission: boolean; at: number }): void {
  const key = `ev:${m.eventId}`;
  if (state.ring?.req.key === key || state.queue.some((q) => q.key === key)) return;
  if (state.history.some((h) => h.key === key)) return;
  startRingFor({
    key, alarmId: null, eventId: m.eventId, source: m.source === 'link' ? 'link' : m.source === 'api' ? 'api' : 'self',
    title: m.title, from: m.from, scheduledAt: m.at, sound: m.sound || 'klaxon', volume: 1, rampSeconds: 10, overrideSystemVolume: true,
    vibrate: true, missions: m.useMission ? [DEFAULT_REMOTE_MISSION] : [], snooze: { enabled: true, minutes: 5, maxCount: 2, shrink: false },
    wakeCheck: { enabled: false, afterMinutes: 5 },
  });
}

export function testRing(a: Alarm): void {
  startRingFor({ ...requestFromAlarm(a, Date.now()), key: `test:${Date.now()}`, source: 'test', rampSeconds: Math.min(a.rampSeconds, 5) });
}

function nativeOf(req: RingRequest): NativeRing {
  return { key: req.key, alarmId: req.alarmId, eventId: req.eventId, at: req.scheduledAt, title: req.title, sound: req.sound, volume: req.volume, rampSeconds: req.rampSeconds, overrideSystemVolume: req.overrideSystemVolume, vibrate: req.vibrate };
}

export function startRingFor(req: RingRequest, alreadyNative = false): void {
  if (state.ring) {
    if (state.ring.req.key !== req.key && !state.queue.some((q) => q.key === req.key)) set({ queue: [...state.queue, req] });
    return;
  }
  const now = Date.now();
  set({ ring: { req, state: startRing({ id: req.alarmId ?? req.key, snooze: req.snooze, missions: req.missions }, now), firstRangAt: now, missionStartedAt: null, missionMs: 0 } });
  lastAudible = true;
  if (!alreadyNative) void platform.ringStart(nativeOf(req)).catch(() => undefined);
  reportStatus(req, 'rung');
  // A one-time alarm is used up once it rings.
  const a = req.alarmId ? state.alarms.find((x) => x.id === req.alarmId) : null;
  if (a && req.source !== 'test' && a.repeat.length === 0) {
    if (a.source === 'link') putLocal({ ...a, enabled: false, deleted: true, updatedAt: Math.max(now, a.updatedAt + 1) });
    else updateAlarm(a.id, { enabled: false });
  }
}

const ringAlarm = () => {
  const r = state.ring!;
  return { id: r.req.alarmId ?? r.req.key, snooze: r.req.snooze, missions: r.req.missions };
};

export function ringSnooze(): void {
  const r = state.ring;
  if (!r) return;
  const s = snoozeRing(ringAlarm(), r.state, Date.now());
  set({ ring: { ...r, state: s, missionStartedAt: null } });
  syncAudio();
  reportStatus(r.req, 'snoozed');
}

export function ringBeganMission(): void {
  const r = state.ring;
  if (!r) return;
  set({ ring: { ...r, state: ringProgress(r.state, Date.now()), missionStartedAt: r.missionStartedAt ?? Date.now() } });
  syncAudio();
}

export function ringProgressed(): void {
  const r = state.ring;
  if (!r) return;
  set({ ring: { ...r, state: ringProgress(r.state, Date.now()) } });
  syncAudio();
}

export function ringMissionDone(): void {
  const r = state.ring;
  if (!r) return;
  const now = Date.now();
  const s = coreMissionDone(ringAlarm(), r.state, now);
  const missionMs = r.missionMs + (r.missionStartedAt ? now - r.missionStartedAt : 0);
  set({ ring: { ...r, state: s, missionMs, missionStartedAt: s.phase === 'dismissed' ? null : now } });
  if (s.phase === 'dismissed') endRing('dismissed');
  else syncAudio();
}

/** From a snooze: ring again right now (the person chose to get up). */
export function ringResumeNow(): void {
  const r = state.ring;
  if (!r || r.state.phase !== 'snoozed') return;
  set({ ring: { ...r, state: ringTick({ ...r.state, quietUntil: Date.now() }, Date.now()) } });
  syncAudio();
}

/** Dismiss when there is no mission. */
export function ringDismiss(): void {
  const r = state.ring;
  if (!r || r.req.missions.length > r.state.missionsDone) return;
  endRing('dismissed');
}

function endRing(outcome: 'dismissed' | 'missed' | 'cancelled'): void {
  const r = state.ring;
  if (!r) return;
  void platform.ringStop(r.req.key).catch(() => undefined);
  const now = Date.now();
  const isCheck = r.req.key.startsWith('check:');
  const log: RingLog = {
    key: r.req.key, alarmId: r.req.alarmId, label: r.req.title, source: r.req.source, from: r.req.from,
    scheduledAt: r.req.scheduledAt, rangAt: r.firstRangAt, endedAt: now, outcome, snoozes: r.state.snoozesUsed, missionMs: r.missionMs,
    wakeCheck: isCheck ? 'failed' : null,
  };
  const history = r.req.source === 'test' ? state.history : [log, ...state.history].slice(0, 400);
  const [next, ...queue] = state.queue;
  const wantCheck = outcome === 'dismissed' && r.req.wakeCheck.enabled && r.req.source !== 'test' && !isCheck;
  set({
    ring: null, queue, history,
    pendingCheck: wantCheck ? { key: r.req.key, at: now + r.req.wakeCheck.afterMinutes * 60_000, req: r.req, asking: false, askedAt: null } : state.pendingCheck,
    briefing: outcome === 'dismissed' && state.settings.briefing && r.req.source !== 'test' && !isCheck ? { key: r.req.key, at: now, label: r.req.title } : state.briefing,
  });
  if (r.req.source !== 'test') reportStatus(r.req, outcome === 'cancelled' ? 'dismissed' : outcome);
  if (outcome === 'missed') toast(`"${r.req.title}" rang for 30 minutes and stopped by itself.`, { tone: 'bad', ms: 8000 });
  if (outcome === 'dismissed' && r.req.source === 'test') toast('Test finished. This is exactly how it will ring.');
  if (next) window.setTimeout(() => startRingFor(next), 600);
}

export function wakeCheckAnswered(): void {
  const p = state.pendingCheck;
  if (!p) return;
  const history = state.history.map((h) => (h.key === p.key ? { ...h, wakeCheck: 'passed' as const } : h));
  set({ pendingCheck: null, history });
  void platform.ringStop(`check:${p.key}`).catch(() => undefined);
}

export function closeBriefing(): void {
  set({ briefing: null });
}

export function toggleRoutine(day: string, id: string): void {
  const done = new Set(state.routineDone[day] ?? []);
  if (done.has(id)) done.delete(id); else done.add(id);
  const keep = Object.fromEntries(Object.entries({ ...state.routineDone, [day]: [...done] }).sort().slice(-60));
  set({ routineDone: keep });
}

// Called on every tick and after ring changes: mute while solving/snoozed, unmute after.
let lastAudible = true;
function syncAudio(): void {
  const r = state.ring;
  if (!r) return;
  const audible = isAudible(r.state, Date.now());
  if (audible !== lastAudible) {
    lastAudible = audible;
    platform.ringQuiet(!audible);
  }
}

// ---------- native plan ----------
let planTimer: number | null = null;
async function replan(): Promise<void> {
  if (platform.kind === 'web') return;
  if (planTimer) clearTimeout(planTimer);
  planTimer = window.setTimeout(() => {
    const now = Date.now();
    const mine = liveAlarms().filter(ringsHere);
    const byId = new Map(mine.map((a) => [a.id, a]));
    const plan: NativeRing[] = planOccurrences(mine, now).map((p) => nativeOf(requestFromAlarm(byId.get(p.alarmId)!, p.at)));
    const r = state.ring;
    if (r && r.state.phase === 'snoozed' && r.state.quietUntil) plan.push({ ...nativeOf(r.req), key: `snooze:${r.req.key}`, at: r.state.quietUntil });
    const c = state.pendingCheck;
    if (c) plan.push({ ...nativeOf(c.req), key: `check:${c.key}`, at: (c.askedAt ?? c.at) + 60_000 });
    void platform.setPlan(plan.sort((a, b) => a.at - b.at)).catch((e) => console.warn('setPlan failed', e));
  }, 150);
}

function onNativeRing(n: NativeRing): void {
  if (n.key.startsWith('snooze:')) {
    // The native engine woke up for a snooze; the ring state catches up on the next tick.
    if (!state.ring) void platform.ringStop(n.key);
    return;
  }
  if (n.key.startsWith('check:')) {
    const p = state.pendingCheck;
    if (p && `check:${p.key}` === n.key) {
      set({ pendingCheck: null });
      startRingFor({ ...p.req, key: n.key, title: 'You went back to sleep', wakeCheck: { enabled: false, afterMinutes: 5 } }, true);
    } else void platform.ringStop(n.key);
    return;
  }
  if (state.ring?.req.key === n.key) return;
  const a = n.alarmId ? state.alarms.find((x) => x.id === n.alarmId) : null;
  const req = a ? requestFromAlarm(a, n.at) : {
    key: n.key, alarmId: n.alarmId, eventId: n.eventId, source: n.from ? 'link' as const : 'self' as const, title: n.title, from: n.from ?? null, scheduledAt: n.at, sound: n.sound,
    volume: n.volume, rampSeconds: n.rampSeconds, overrideSystemVolume: n.overrideSystemVolume, vibrate: n.vibrate,
    missions: [DEFAULT_REMOTE_MISSION], snooze: { enabled: true, minutes: 5, maxCount: 3, shrink: false }, wakeCheck: { enabled: false, afterMinutes: 5 },
  };
  startRingFor(req, true);
}

// ---------- the clock ----------
const fired = new Set<string>(load<string[]>('fired', []));
let lastTick = load<number>('lastTick', Date.now());

function tickAll(): void {
  const now = Date.now();
  // 1. Web: ring alarms that came due since the last tick (up to 10 minutes late).
  if (platform.kind === 'web') {
    const from = Math.max(lastTick, now - 10 * 60_000) - 1;
    const mine = liveAlarms().filter(ringsHere);
    for (const a of mine) {
      const at = nextFire(a, from);
      if (at !== null && at <= now) {
        const key = `${a.id}@${at}`;
        if (!fired.has(key)) {
          fired.add(key);
          save('fired', [...fired].slice(-200));
          startRingFor(requestFromAlarm(a, at));
        }
      }
    }
    // Missed while the page was closed for longer than 10 minutes.
    if (now - lastTick > 10 * 60_000 + 5000) {
      const missed = mine.map((a) => ({ a, at: nextFire(a, lastTick) })).filter((x) => x.at !== null && x.at < now - 10 * 60_000);
      if (missed.length) {
        set({ missed: missed.map((m) => ({ label: m.a.label || 'Alarm', at: m.at! })) });
        for (const m of missed) toast(`Missed "${m.a.label || 'Alarm'}" at ${fmtMs(m.at!, state.settings.clock)}: this page was closed. Keep it open in Nightstand mode, or use the laptop or Android app.`, { tone: 'bad', ms: 12000 });
      }
    }
  }
  lastTick = now;
  save('lastTick', now);

  // 2. The active ring: snoozes end, quiet periods end, 30-minute safety stop.
  const r = state.ring;
  if (r) {
    const s = ringTick(r.state, now);
    if (s !== r.state) {
      if (s.phase === 'missed') { set({ ring: { ...r, state: s } }); endRing('missed'); }
      else set({ ring: { ...r, state: s } });
    }
    syncAudio();
  }

  // 3. Wake-up check.
  const c = state.pendingCheck;
  if (c && !state.ring) {
    if (!c.asking && now >= c.at) {
      set({ pendingCheck: { ...c, asking: true, askedAt: now } });
      try { if (Notification.permission === 'granted') new Notification('Are you awake?', { body: 'Tap within a minute or the alarm rings again.', tag: 'jaago-check' }); } catch { /* no notifications */ }
    } else if (c.asking && c.askedAt && now - c.askedAt >= 60_000) {
      set({ pendingCheck: null });
      startRingFor({ ...c.req, key: `check:${c.key}`, title: 'You went back to sleep', wakeCheck: { enabled: false, afterMinutes: 5 } });
    }
  }
}

export async function startStore(): Promise<void> {
  await platform.init(onNativeRing).catch((e) => console.warn('platform init', e));
  // A ring that was going when the page closed comes back (you can't escape by reloading).
  const r = state.ring;
  if (r) {
    if (Date.now() - r.firstRangAt > 30 * 60_000) set({ ring: null });
    else { lastAudible = true; void platform.ringStart(nativeOf(r.req)).catch(() => undefined); syncAudio(); }
  }
  tickAll();
  window.setInterval(tickAll, 1000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && tickAll());
  void replan();
  if (state.session) {
    connect();
    void (platform as any).setCloud?.(api().url, state.session.token);
  }
  window.setInterval(() => void replan(), 30 * 60_000);
  handleLaunchParams();
}

/** Opened from a notification: ?ring=<eventId> or ?alarm=<id>&at=<ms>. */
function handleLaunchParams(): void {
  const q = new URLSearchParams(location.search);
  const alarmId = q.get('alarm');
  const at = Number(q.get('at'));
  if (alarmId && at && Date.now() - at < 30 * 60_000) {
    const a = state.alarms.find((x) => x.id === alarmId);
    const key = `${alarmId}@${at}`;
    if (a && !state.history.some((h) => h.key === key) && !fired.has(key)) {
      fired.add(key);
      startRingFor(requestFromAlarm(a, at));
    }
  }
  const ev = q.get('ring');
  const rAt = Number(q.get('at')) || Date.now();
  if (ev && Date.now() - rAt < 30 * 60_000) {
    startRemoteRing({ eventId: ev, title: q.get('t') || 'Wake up!', from: q.get('from') || '', source: q.get('src') || 'link', sound: q.get('sound') || 'klaxon', useMission: q.get('m') !== '0', at: rAt });
  }
  if (q.has('alarm') || q.has('ring')) window.history.replaceState(null, '', location.pathname + location.hash);
}

export function describeNext(now = Date.now()): { at: number; alarm: Alarm; inText: string } | null {
  let best: { at: number; alarm: Alarm } | null = null;
  for (const a of liveAlarms()) {
    if (!ringsHere(a)) continue;
    const at = nextFire(a, now);
    if (at !== null && (!best || at < best.at)) best = { at, alarm: a };
  }
  return best && { ...best, inText: spokenDuration(best.at - now) };
}

// Exposed for tests and debugging in the console.
(window as any).__jaago = { getState, startRingFor, requestFromAlarm };

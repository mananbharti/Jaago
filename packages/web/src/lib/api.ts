import type { Alarm, AlarmInput, WakeLinkPolicy, WakeLinkPolicyInput } from '@jaago/core';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export interface Me { id: string; username: string; displayName: string; tz: string; wakesPausedUntil: number | null; createdAt: number; deviceId?: string }
export interface Session { token: string; deviceId: string; user: Me }
export interface Device { id: string; name: string; kind: string; createdAt: number; lastSeen: number; online: boolean; push: boolean; current: boolean }
export interface ApiKey { id: string; name: string; prefix: string; scopes: string[]; createdAt: number; lastUsed: number | null; revokedAt: number | null }
export interface WakeLink { id: string; policy: WakeLinkPolicy; hasPin: boolean; shareStatus: boolean; createdAt: number; revokedAt: number | null; uses: number; lastUsedAt: number | null }
export interface WakeEvent { id: string; linkId: string | null; linkLabel: string | null; source: string; kind: 'ring_now' | 'schedule'; name: string; message: string; fireAt: number; status: string; statusAt: number; createdAt: number; devicesReached: number | null }
export interface PublicLink {
  owner: string; label: string; tz: string; window: { start: string; end: string; text: string };
  allowRingNow: boolean; allowSchedule: boolean; needsPin: boolean; active: boolean; ownerLocalTime: string;
  ringNowAvailable: true | { code: string; message: string; retryAt: number | null };
}
export type DeviceKind = 'desktop' | 'android' | 'web' | 'cli';

/** Talks to a Jaago server. `base` is '' for the same origin (web app served by the server). */
export class Api {
  constructor(public base: string, public token: string | null = null) {}

  get url(): string {
    return this.base || location.origin;
  }

  async req<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.base.replace(/\/$/, '') + path, {
        method,
        headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new ApiError(0, 'offline', "Can't reach the Jaago server. Check your connection.");
    }
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!res.ok) {
      const { error, message, ...extra } = (data ?? {}) as { error?: string; message?: string };
      throw new ApiError(res.status, error ?? 'error', message ?? `Server said ${res.status}.`, extra);
    }
    return data as T;
  }

  wsUrl(): string {
    const u = new URL(this.url);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = '/v1/ws';
    u.search = `?token=${encodeURIComponent(this.token ?? '')}`;
    return u.toString();
  }

  health = () => this.req<{ ok: boolean; time: number }>('GET', '/v1/health');
  register = (b: { username: string; password: string; displayName?: string; tz: string; deviceName: string; deviceKind: DeviceKind }) => this.req<Session>('POST', '/v1/auth/register', b);
  login = (b: { username: string; password: string; deviceName: string; deviceKind: DeviceKind }) => this.req<Session>('POST', '/v1/auth/login', b);
  logout = () => this.req<{ ok: true }>('POST', '/v1/auth/logout', {});
  me = () => this.req<Me & { scopes: string[] }>('GET', '/v1/me');
  updateMe = (b: Partial<{ displayName: string; tz: string; wakesPausedUntil: number | null }>) => this.req<Me>('PATCH', '/v1/me', b);
  changePassword = (b: { current: string; next: string }) => this.req<{ ok: true; signedOutDevices: number }>('POST', '/v1/me/password', b);
  deleteAccount = (password: string) => this.req<{ ok: true }>('DELETE', '/v1/me', { password });
  pairCode = () => this.req<{ code: string; expiresAt: number }>('POST', '/v1/pair/code', {});
  pairClaim = (b: { code: string; deviceName: string; deviceKind: DeviceKind }) => this.req<Session>('POST', '/v1/pair/claim', b);
  devices = () => this.req<Device[]>('GET', '/v1/devices');
  renameDevice = (id: string, name: string) => this.req<{ ok: true }>('PATCH', `/v1/devices/${id}`, { name });
  removeDevice = (id: string) => this.req<{ ok: true }>('DELETE', `/v1/devices/${id}`);
  vapid = () => this.req<{ publicKey: string }>('GET', '/v1/push/vapid');
  subscribePush = (subscription: PushSubscriptionJSON) => this.req<{ ok: true }>('POST', '/v1/push/subscribe', { subscription });
  unsubscribePush = () => this.req<{ ok: true }>('DELETE', '/v1/push/subscribe');
  keys = () => this.req<ApiKey[]>('GET', '/v1/keys');
  createKey = (b: { name: string; scopes: string[] }) => this.req<{ id: string; key: string; name: string; scopes: string[] }>('POST', '/v1/keys', b);
  revokeKey = (id: string) => this.req<{ ok: true }>('DELETE', `/v1/keys/${id}`);

  alarms = (since = 0) => this.req<{ alarms: (Alarm & { nextFireAt: number | null })[]; serverTime: number }>('GET', `/v1/alarms?since=${since}`);
  createAlarm = (b: AlarmInput) => this.req<Alarm>('POST', '/v1/alarms', b);
  putAlarm = (a: Alarm) => this.req<{ applied: boolean; alarm: Alarm }>('PUT', `/v1/alarms/${a.id}`, a);
  ringMe = (b: { message?: string; sound?: string; useMission?: boolean }) => this.req<{ eventId: string; devicesReached: number }>('POST', '/v1/ring', b);
  eventStatus = (id: string, status: 'rung' | 'snoozed' | 'dismissed' | 'missed') => this.req<{ ok: boolean }>('POST', `/v1/events/${id}/status`, { status });
  events = () => this.req<WakeEvent[]>('GET', '/v1/events');

  links = () => this.req<WakeLink[]>('GET', '/v1/links');
  createLink = (b: { policy: Partial<WakeLinkPolicyInput> & { label: string }; pin?: string | null; shareStatus?: boolean }) => this.req<{ link: WakeLink; url: string }>('POST', '/v1/links', b);
  updateLink = (id: string, b: { policy?: Partial<WakeLinkPolicyInput>; pin?: string | null; shareStatus?: boolean }) => this.req<WakeLink>('PATCH', `/v1/links/${id}`, b);
  rotateLink = (id: string) => this.req<{ link: WakeLink; url: string }>('POST', `/v1/links/${id}/rotate`, {});
  revokeLink = (id: string) => this.req<{ ok: true }>('DELETE', `/v1/links/${id}`);

  publicLink = (token: string) => this.req<PublicLink>('GET', `/v1/w/${token}`);
  wake = (token: string, b: { kind: 'ring_now' | 'schedule'; fireAt?: number; name: string; message?: string; pin?: string }) =>
    this.req<{ eventId: string; cancelToken: string; fireAt: number; devicesReached: number | null; status: string }>('POST', `/v1/w/${token}/wake`, b);
  wakeStatus = (token: string, eventId: string, cancelToken: string) =>
    this.req<{ eventId: string; kind: string; fireAt: number; status: string; statusAt: number | null; statusShared: boolean }>('GET', `/v1/w/${token}/events/${eventId}?cancelToken=${encodeURIComponent(cancelToken)}`);
  cancelWake = (token: string, eventId: string, cancelToken: string) => this.req<{ ok: true }>('POST', `/v1/w/${token}/events/${eventId}/cancel`, { cancelToken });
}

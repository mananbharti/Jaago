import type { WebSocket } from 'ws';

export interface Conn { userId: string; deviceId: string; ws: WebSocket }

/** Live WebSocket connections per user. */
export class Hub {
  private byUser = new Map<string, Set<Conn>>();

  add(c: Conn): void {
    let set = this.byUser.get(c.userId);
    if (!set) this.byUser.set(c.userId, (set = new Set()));
    set.add(c);
  }

  remove(c: Conn): void {
    const set = this.byUser.get(c.userId);
    set?.delete(c);
    if (set && set.size === 0) this.byUser.delete(c.userId);
  }

  /** Sends to the user's devices; returns the device ids reached. */
  send(userId: string, msg: unknown, opts: { devices?: 'all' | string[]; exceptDevice?: string } = {}): string[] {
    const set = this.byUser.get(userId);
    if (!set) return [];
    const data = JSON.stringify(msg);
    const reached = new Set<string>();
    for (const c of set) {
      if (opts.exceptDevice && c.deviceId === opts.exceptDevice) continue;
      if (opts.devices && opts.devices !== 'all' && !opts.devices.includes(c.deviceId)) continue;
      if (c.ws.readyState === 1) {
        c.ws.send(data);
        reached.add(c.deviceId);
      }
    }
    return [...reached];
  }

  online(userId: string): string[] {
    return [...new Set([...(this.byUser.get(userId) ?? [])].map((c) => c.deviceId))];
  }

  closeDevice(deviceId: string): void {
    for (const set of this.byUser.values()) for (const c of set) if (c.deviceId === deviceId) c.ws.close(4001, 'device removed');
  }

  closeAll(): void {
    for (const set of this.byUser.values()) for (const c of set) c.ws.close(1001, 'server shutting down');
  }
}

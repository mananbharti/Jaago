import { describe, expect, it } from 'vitest';
import { pollEvery, wakeView } from '../src/lib/waker';

const now = Date.UTC(2026, 11, 13, 5, 0);
const later = now + 3 * 3600_000;

describe('wake link page status', () => {
  it('shows a scheduled wake the server keeps as "pending" as set, with Cancel', () => {
    const v = wakeView({ kind: 'schedule', status: 'pending', fireAt: later }, now);
    expect(v).toMatchObject({ upcoming: true, canCancel: true, final: false });
    expect(v.text).not.toBe('Sending…');
  });

  it('still accepts the old "scheduled" status', () => {
    expect(wakeView({ kind: 'schedule', status: 'scheduled', fireAt: later }, now).upcoming).toBe(true);
  });

  it('treats a private "sent" scheduled wake as set', () => {
    expect(wakeView({ kind: 'schedule', status: 'sent', fireAt: later }, now)).toMatchObject({ upcoming: true, canCancel: true });
  });

  it('stops offering Cancel once the time has passed', () => {
    const v = wakeView({ kind: 'schedule', status: 'pending', fireAt: now - 1000 }, now);
    expect(v).toMatchObject({ upcoming: false, canCancel: false, final: false });
  });

  it('follows the ring through to the end', () => {
    expect(wakeView({ kind: 'schedule', status: 'rung', fireAt: now - 1000 }, now).tone).toBe('ringing');
    expect(wakeView({ kind: 'ring_now', status: 'dismissed', fireAt: now }, now)).toMatchObject({ final: true, tone: 'done' });
    expect(wakeView({ kind: 'schedule', status: 'cancelled', fireAt: later }, now)).toMatchObject({ final: true, upcoming: false, canCancel: false });
  });

  it('says something readable for every server status', () => {
    for (const status of ['pending', 'sent', 'delivered', 'undelivered', 'rung', 'snoozed', 'dismissed', 'missed', 'cancelled']) {
      const v = wakeView({ kind: 'ring_now', status, fireAt: now }, now);
      expect(v.text.length).toBeGreaterThan(3);
      expect(v.text).not.toBe(status);
    }
  });

  it('asks the server less often while a far-off alarm waits', () => {
    expect(pollEvery({ kind: 'schedule', status: 'pending', fireAt: later }, now)).toBe(60_000);
    expect(pollEvery({ kind: 'schedule', status: 'pending', fireAt: now + 60_000 }, now)).toBe(5000);
    expect(pollEvery({ kind: 'ring_now', status: 'pending', fireAt: now }, now)).toBe(5000);
  });
});

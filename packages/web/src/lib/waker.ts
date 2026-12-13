/**
 * What the wake-link page shows a friend after they sent something.
 * Kept free of React so it can be tested on its own.
 *
 * Server statuses for a wake event:
 *  - ring_now: pending → delivered | undelivered → rung → snoozed → dismissed | missed, or cancelled
 *  - schedule: pending (alarm saved on their devices, waiting for its time) → rung → … , or cancelled / missed
 *  - when the owner keeps the outcome private, the server answers "sent" (or cancelled / undelivered)
 */
export type WakeKind = 'ring_now' | 'schedule';

export interface SentWake {
  kind: WakeKind;
  status: string;
  fireAt: number;
}

export type WakeTone = 'waiting' | 'ringing' | 'done' | 'stopped';

export interface WakeView {
  /** The alarm is set for later and hasn't rung yet. */
  upcoming: boolean;
  /** The friend can still cancel it from this page. */
  canCancel: boolean;
  /** Nothing more will change, so the page stops asking the server. */
  final: boolean;
  tone: WakeTone;
  /** One line for the page. Empty when `upcoming` (the page shows the time instead). */
  text: string;
}

const FINAL = new Set(['dismissed', 'missed', 'cancelled', 'failed']);

const TEXT: Record<string, { text: string; tone: WakeTone }> = {
  pending: { text: 'Sending…', tone: 'waiting' },
  sent: { text: 'Sent. They’ll get it on their devices.', tone: 'waiting' },
  delivered: { text: 'Their alarm is ringing.', tone: 'ringing' },
  rung: { text: 'Their alarm is ringing.', tone: 'ringing' },
  snoozed: { text: 'They hit snooze. It rings again in a few minutes.', tone: 'ringing' },
  dismissed: { text: 'They’re up. Mission done.', tone: 'done' },
  missed: { text: 'No answer. The alarm stopped by itself.', tone: 'stopped' },
  cancelled: { text: 'Cancelled.', tone: 'stopped' },
  undelivered: { text: 'None of their devices were online, so it didn’t ring.', tone: 'stopped' },
  failed: { text: 'None of their devices were reachable.', tone: 'stopped' },
};

export function wakeView(s: SentWake, now: number): WakeView {
  // A scheduled wake stays "pending" on the server until it rings. Older builds called it "scheduled".
  const waitingForTime = s.kind === 'schedule' && (s.status === 'pending' || s.status === 'scheduled' || s.status === 'sent');
  if (waitingForTime && s.fireAt > now) {
    return { upcoming: true, canCancel: true, final: false, tone: 'waiting', text: '' };
  }
  if (waitingForTime) {
    // Its time has come; the alarm rings on their own devices.
    return { upcoming: false, canCancel: false, final: false, tone: 'ringing', text: 'It’s time. Their alarm should be ringing.' };
  }
  const t = TEXT[s.status] ?? { text: 'Sent.', tone: 'waiting' as WakeTone };
  return { upcoming: false, canCancel: false, final: FINAL.has(s.status), tone: t.tone, text: t.text };
}

/** How often to ask the server for news: rarely while a far-off alarm waits, often around ringing time. */
export function pollEvery(s: SentWake, now: number): number {
  if (s.kind === 'schedule' && s.fireAt - now > 10 * 60_000) return 60_000;
  return 5000;
}

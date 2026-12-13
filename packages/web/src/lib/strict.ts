/** Android strict mode, as the app explains it. The native side (Strict.java) makes the decisions. */
export interface StrictStatus { available: boolean; on: boolean; locked: boolean; hasUpcoming: boolean; nextAt?: number | null }

export function strictSummary(s: StrictStatus, nextText: string | null): string {
  if (!s.on) return s.hasUpcoming ? 'Off. Turn it on to stop yourself deleting Jaago to escape an alarm.' : 'Off. Set an alarm first, then you can turn it on.';
  if (s.locked) return `On and locked until ${nextText ? `your ${nextText} alarm` : 'your alarm'} is done.`;
  return `On${nextText ? ` until your alarms are done, next at ${nextText}` : ''}. It switches itself off when no alarms are left.`;
}

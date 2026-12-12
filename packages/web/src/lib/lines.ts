/** Morning lines, written for Jaago (no borrowed quotes). One per day, picked by date. */
export const MORNING_LINES = [
  'You got up. That was the hardest part of the day, and it is done.',
  'Water first, phone later.',
  'The day does not need you perfect. It needs you upright.',
  'Small wins before 9 make the rest of the day easier.',
  'Light, water, movement. In that order.',
  'Yesterday is closed. Today has the door open.',
  'One thing that matters. Start there.',
  'You chose to wake up on purpose. Keep choosing.',
  'Make the bed. You will thank yourself tonight.',
  'Five slow breaths. Then go.',
  'Your future self is counting on this morning.',
  'Nobody remembers the snooze. Everybody remembers what got done.',
  'Open a window. Let the day in.',
  'Start before you feel ready. Ready comes later.',
  'A good morning is just a few good minutes in a row.',
  'Stretch for one minute. Your back will notice.',
  'Breakfast is a decision, not an accident.',
  'Write down the one task you will finish today.',
  'The alarm did its job. Now the day is yours.',
  'Move a little. Your brain wakes up with your body.',
  'You are up earlier than the excuses.',
] as const;

export function lineFor(dayIso: string): string {
  let h = 0;
  for (const ch of dayIso) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MORNING_LINES[h % MORNING_LINES.length]!;
}

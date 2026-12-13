import { z } from 'zod';
import { DateTime, IANAZone } from 'luxon';

export const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM');
export const ISODate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((s) => DateTime.fromISO(s).isValid, 'Not a real date');
export const TimeZone = z.string().min(1).max(64).refine((z) => IANAZone.isValidZone(z), 'Unknown time zone');

export const MISSION_TYPES = ['math', 'typing', 'memory', 'tiles', 'quiz', 'qr', 'photo', 'shake', 'steps', 'squat'] as const;
/** Missions that need a camera or motion sensors. */
export const CAMERA_MISSIONS = ['qr', 'photo'] as const;
export const MOTION_MISSIONS = ['shake', 'steps', 'squat'] as const;
export const MissionType = z.enum(MISSION_TYPES);
export type MissionType = z.infer<typeof MissionType>;

export const SnoozeSchema = z.object({
  enabled: z.boolean().default(true),
  minutes: z.number().int().min(1).max(30).default(5),
  maxCount: z.number().int().min(0).max(10).default(3),
  /** Anti-snooze: each snooze is half as long as the last, down to 1 minute. */
  shrink: z.boolean().default(false),
});

/** One of the person's own questions for the quiz mission, like an exam formula. */
export const QuizItemSchema = z.object({
  q: z.string().trim().min(1, 'Write a question').max(140),
  /** Accepted answers, separated by "|" (for example "F = ma|ma"). */
  a: z.string().trim().min(1, 'Write the answer').max(60),
});
export type QuizItem = z.infer<typeof QuizItemSchema>;
export const QUIZ_MAX_QUESTIONS = 20;

export const MissionSchema = z.object({
  type: MissionType,
  /** 1 easy … 4 brutal (math, typing, memory, tiles, shake strength). */
  difficulty: z.number().int().min(1).max(4).default(2),
  /** Problems to solve, or shakes / steps / squats to do. */
  amount: z.number().int().min(1).max(500).default(3),
  /** qr: the code's text; photo: id of the registered reference photo. */
  target: z.string().max(500).nullable().default(null),
  /** quiz: the person's own questions. Unused by other missions. */
  questions: z.array(QuizItemSchema).max(QUIZ_MAX_QUESTIONS).optional(),
}).superRefine((m, ctx) => {
  const qs = m.questions?.length ?? 0;
  if (m.type === 'quiz' && qs === 0) ctx.addIssue({ code: 'custom', message: 'The quiz mission needs at least one question' });
  if (m.type === 'quiz' && qs > 0 && m.amount > qs) ctx.addIssue({ code: 'custom', message: 'Ask at most as many questions as you wrote' });
  if ((m.type === 'qr' || m.type === 'photo') && !m.target) ctx.addIssue({ code: 'custom', message: `The ${m.type} mission needs a registered ${m.type === 'qr' ? 'code' : 'photo'}` });
  const max = m.type === 'steps' ? 500 : m.type === 'shake' ? 200 : m.type === 'squat' ? 50 : 10;
  if (m.amount > max) ctx.addIssue({ code: 'custom', message: `At most ${max} for ${m.type}` });
});
export type Mission = z.infer<typeof MissionSchema>;

export const WakeCheckSchema = z.object({
  enabled: z.boolean().default(false),
  afterMinutes: z.number().int().min(1).max(30).default(5),
});

export const AlarmSource = z.enum(['me', 'ai', 'link']);

/** Fields a person (or an AI) may set. */
export const AlarmFields = z.object({
  label: z.string().max(60).default(''),
  time: HHMM,
  tz: TimeZone,
  /** Weekdays, 0 = Sunday … 6 = Saturday. Empty = rings once. */
  repeat: z.array(z.number().int().min(0).max(6)).max(7).default([])
    .transform((r) => [...new Set(r)].sort((a, b) => a - b)),
  /** For a one-time alarm on a specific date (local to tz). */
  date: ISODate.nullable().default(null),
  enabled: z.boolean().default(true),
  sound: z.string().min(1).max(200).default('klaxon'),
  volume: z.number().min(0.1).max(1).default(1),
  rampSeconds: z.number().int().min(0).max(300).default(20),
  overrideSystemVolume: z.boolean().default(true),
  vibrate: z.boolean().default(true),
  snooze: SnoozeSchema.prefault({}),
  /** Done in order; all must be finished to dismiss. Empty = plain dismiss button. */
  missions: z.array(MissionSchema).max(3).default([{ type: 'math', difficulty: 2, amount: 3, target: null }]),
  wakeCheck: WakeCheckSchema.prefault({}),
  /** Skip the occurrence on this local date. */
  skipDate: ISODate.nullable().default(null),
  devices: z.union([z.literal('all'), z.array(z.string().max(64)).max(20)]).default('all'),
});

export const AlarmSchema = AlarmFields.extend({
  id: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  source: AlarmSource.default('me'),
  sourceNote: z.string().max(120).default(''),
  updatedAt: z.number().int().nonnegative(),
  deleted: z.boolean().default(false),
});

export type Alarm = z.infer<typeof AlarmSchema>;
export type AlarmInput = z.input<typeof AlarmFields>;

export const AlarmPatch = AlarmFields.partial().strict();
export type AlarmPatch = z.infer<typeof AlarmPatch>;

export function newId(prefix = ''): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += b.toString(36).padStart(2, '0');
  return prefix + s.slice(0, 20);
}

export function makeAlarm(input: AlarmInput, opts: { id?: string; now?: number; source?: Alarm['source']; sourceNote?: string } = {}): Alarm {
  const fields = AlarmFields.parse(input);
  return AlarmSchema.parse({
    ...fields,
    id: opts.id ?? newId('a_'),
    source: opts.source ?? 'me',
    sourceNote: opts.sourceNote ?? '',
    updatedAt: opts.now ?? Date.now(),
    deleted: false,
  });
}

/** Apply a validated patch; returns a new alarm with a bumped updatedAt. */
/**
 * Zod 4 fills defaults even inside .partial(), so a parsed patch carries every field.
 * Keep only the fields the caller actually sent, or a one-field patch would reset the rest.
 */
export function presentOnly<T extends object>(parsed: T, input: unknown): Partial<T> {
  const sent = input && typeof input === 'object' ? new Set(Object.keys(input)) : new Set<string>();
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => sent.has(k))) as Partial<T>;
}

export function patchAlarm(a: Alarm, patch: AlarmPatch, now = Date.now()): Alarm {
  const p = presentOnly(AlarmPatch.parse(patch), patch);
  return AlarmSchema.parse({ ...a, ...p, updatedAt: Math.max(now, a.updatedAt + 1) });
}

export const WakeLinkPolicySchema = z.object({
  label: z.string().trim().min(1).max(40),
  windowStart: HHMM.default('05:00'),
  windowEnd: HHMM.default('11:00'),
  tz: TimeZone,
  allowRingNow: z.boolean().default(true),
  allowSchedule: z.boolean().default(true),
  maxPerDay: z.number().int().min(1).max(20).default(3),
  cooldownMinutes: z.number().int().min(0).max(240).default(10),
  /** ms epoch; null = never expires. */
  expiresAt: z.number().int().nullable().default(null),
  useMission: z.boolean().default(true),
  sound: z.string().min(1).max(200).default('klaxon'),
}).refine((p) => p.allowRingNow || p.allowSchedule, { message: 'Allow at least one action' });
export type WakeLinkPolicy = z.infer<typeof WakeLinkPolicySchema>;
export type WakeLinkPolicyInput = z.input<typeof WakeLinkPolicySchema>;

#!/usr/bin/env node
// Jaago connector for AI assistants (Claude Desktop, Claude Code, Cursor, any MCP client).
// Speaks the Model Context Protocol over stdio and calls your Jaago server with an API key.
// Setup: in Jaago, You > Assistants > New key, then add to your assistant's MCP config:
//   { "command": "node", "args": ["/path/to/jaago-mcp.mjs"], "env": { "JAAGO_URL": "https://your-server", "JAAGO_KEY": "jg_live_..." } }
// No dependencies; needs Node 18 or newer.

const URL_BASE = (process.env.JAAGO_URL || '').replace(/\/+$/, '');
const KEY = process.env.JAAGO_KEY || '';
const VERSION = '1.0.0';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const DAYS = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SOUNDS = {
  klaxon: 'Harsh two-tone horn. The loudest.', nuclear: 'Rising siren with a pulsing buzz.', buzzer: 'Game-show buzzer bursts.',
  digital: 'Classic bedside-clock beeps.', siren: 'Up-and-down emergency siren.', bell: 'Fast school bell.', chirp: 'Bright bird chirps.',
  chime: 'Climbing chime (gentle).', sunrise: 'Soft swelling chord (gentle).', marimba: 'Wooden melody (gentle).',
};
const MISSIONS = ['none', 'math', 'typing', 'memory', 'tiles', 'shake', 'steps', 'squat'];

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(method, path, body, { base = URL_BASE, key = KEY, fetchImpl = globalThis.fetch } = {}) {
  if (!base) throw new ApiError(0, 'JAAGO_URL is not set. Add your Jaago server address to this connector\'s env.');
  if (!key) throw new ApiError(0, 'JAAGO_KEY is not set. Make a key in Jaago under You > Assistants.');
  let res;
  try {
    res = await fetchImpl(base + path, {
      method,
      headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new ApiError(0, `Can't reach the Jaago server at ${base} (${e.message}).`);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
  if (!res.ok) throw new ApiError(res.status, data?.message || data?.error || `Server said ${res.status}.`);
  return data;
}

export function parseDays(days) {
  if (days == null) return undefined;
  if (typeof days === 'string') {
    const s = days.trim().toLowerCase();
    if (['daily', 'every day', 'everyday'].includes(s)) return [0, 1, 2, 3, 4, 5, 6];
    if (['weekdays', 'weekday'].includes(s)) return [1, 2, 3, 4, 5];
    if (['weekends', 'weekend'].includes(s)) return [0, 6];
    if (['once', 'none', ''].includes(s)) return [];
    days = s.split(/[\s,]+/);
  }
  if (!Array.isArray(days)) throw new ApiError(400, 'days must be a list like ["mon","wed"] or "weekdays".');
  const out = days.map((d) => (typeof d === 'number' ? d : DAYS[String(d).toLowerCase()]));
  if (out.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new ApiError(400, `Unknown day in ${JSON.stringify(days)}. Use mon..sun.`);
  return [...new Set(out)].sort();
}

export function parseTime(t) {
  const m = String(t ?? '').trim().toLowerCase().match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm)?$/);
  if (!m) throw new ApiError(400, `Time "${t}" isn't valid. Use 24-hour HH:MM like 06:30.`);
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) throw new ApiError(400, `Time "${t}" isn't valid.`);
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function missionFor(name, difficulty) {
  if (name == null) return undefined;
  if (!MISSIONS.includes(name)) throw new ApiError(400, `Mission must be one of ${MISSIONS.join(', ')}.`);
  if (name === 'none') return [];
  const d = Math.min(4, Math.max(1, Number(difficulty) || 2));
  const amount = { math: 3, typing: 2, memory: 1, tiles: 1, shake: 30 + d * 10, steps: 20 + d * 10, squat: 5 + d * 5 }[name];
  return [{ type: name, difficulty: d, amount, target: null }];
}

function when(ms, tz) {
  if (!ms) return 'not scheduled';
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
}

function describe(a) {
  const rep = a.repeat?.length ? (a.repeat.length === 7 ? 'every day' : a.repeat.map((d) => DAY_NAMES[d]).join(' ')) : a.date ? `once on ${a.date}` : 'once';
  const mission = a.missions?.length ? a.missions.map((m) => m.type).join(' + ') : 'no mission';
  return `${a.label || 'Alarm'} at ${a.time} (${a.tz}), ${rep}, ${a.enabled ? 'on' : 'off'}; sound ${a.sound}; ${mission}; next: ${when(a.nextFireAt, a.tz)}. id=${a.id}`;
}

const str = (description, extra = {}) => ({ type: 'string', description, ...extra });

export const TOOLS = [
  {
    name: 'list_alarms',
    description: "List the user's Jaago alarms with their next ring time.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async () => {
      const { alarms } = await api('GET', '/v1/alarms');
      const live = alarms.filter((a) => !a.deleted);
      return live.length ? live.map(describe).join('\n') : 'No alarms yet.';
    },
  },
  {
    name: 'upcoming_alarms',
    description: 'The next alarms that will ring, soonest first, with minutes until each.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async () => {
      const { upcoming } = await api('GET', '/v1/alarms/upcoming');
      return upcoming.length ? upcoming.map((u) => `${u.label || 'Alarm'}: in ${u.inMinutes} min (id=${u.alarmId})`).join('\n') : 'Nothing is set to ring.';
    },
  },
  {
    name: 'set_alarm',
    description: "Set a new alarm on the user's devices. Times are in the user's own time zone unless tz is given. Default: rings once at the next HH:MM, Klaxon sound, a 3-problem math mission to turn it off.",
    inputSchema: {
      type: 'object',
      properties: {
        time: str('24-hour time HH:MM, e.g. "06:30". "6:30am" also works.'),
        label: str('Short label shown when it rings, e.g. "Gym".', { maxLength: 60 }),
        days: { description: 'Repeat days: "weekdays", "weekends", "daily", or a list like ["mon","thu"]. Leave out to ring once.', anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        date: str('For a one-time alarm on a specific date, YYYY-MM-DD.'),
        sound: str('Sound id. See list_sounds.', { enum: Object.keys(SOUNDS) }),
        mission: str('What it takes to turn it off.', { enum: MISSIONS }),
        difficulty: { type: 'integer', minimum: 1, maximum: 4, description: 'Mission difficulty 1 (easy) to 4 (brutal).' },
        snooze_minutes: { type: 'integer', minimum: 1, maximum: 30 },
        max_snoozes: { type: 'integer', minimum: 0, maximum: 10, description: '0 turns snooze off.' },
        tz: str('IANA time zone, e.g. "Asia/Kolkata". Defaults to the user\'s.'),
        note: str('Why you set it, shown to the user, e.g. "Flight at 9".', { maxLength: 120 }),
      },
      required: ['time'],
      additionalProperties: false,
    },
    run: async (a) => {
      const body = { time: parseTime(a.time), label: a.label ?? '', note: a.note };
      const repeat = parseDays(a.days);
      if (repeat) body.repeat = repeat;
      if (a.date) body.date = a.date;
      if (a.sound) body.sound = a.sound;
      if (a.tz) body.tz = a.tz;
      const missions = missionFor(a.mission, a.difficulty);
      if (missions) body.missions = missions;
      if (a.snooze_minutes != null || a.max_snoozes != null) body.snooze = { enabled: a.max_snoozes !== 0, minutes: a.snooze_minutes ?? 5, maxCount: a.max_snoozes ?? 3 };
      const alarm = await api('POST', '/v1/alarms', body);
      return `Set. ${describe(alarm)}`;
    },
  },
  {
    name: 'update_alarm',
    description: 'Change an alarm: turn it on or off, move its time, change label, days, sound or mission.',
    inputSchema: {
      type: 'object',
      properties: {
        id: str('Alarm id from list_alarms.'),
        enabled: { type: 'boolean' },
        time: str('New time HH:MM.'),
        label: str('New label.', { maxLength: 60 }),
        days: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        sound: str('Sound id.', { enum: Object.keys(SOUNDS) }),
        mission: str('Mission.', { enum: MISSIONS }),
        difficulty: { type: 'integer', minimum: 1, maximum: 4 },
      },
      required: ['id'],
      additionalProperties: false,
    },
    run: async (a) => {
      const patch = {};
      if (a.enabled != null) patch.enabled = a.enabled;
      if (a.time) patch.time = parseTime(a.time);
      if (a.label != null) patch.label = a.label;
      const repeat = parseDays(a.days);
      if (repeat) patch.repeat = repeat;
      if (a.sound) patch.sound = a.sound;
      const missions = missionFor(a.mission, a.difficulty);
      if (missions) patch.missions = missions;
      if (!Object.keys(patch).length) throw new ApiError(400, 'Nothing to change.');
      const alarm = await api('PATCH', `/v1/alarms/${encodeURIComponent(a.id)}`, patch);
      return `Updated. ${describe(alarm)}`;
    },
  },
  {
    name: 'skip_next',
    description: "Skip an alarm's next ring only (it rings as usual after that). Call again to undo.",
    inputSchema: { type: 'object', properties: { id: str('Alarm id.') }, required: ['id'], additionalProperties: false },
    run: async (a) => {
      const alarm = await api('POST', `/v1/alarms/${encodeURIComponent(a.id)}/skip`);
      if (alarm.skipDate) return `Skipping ${alarm.skipDate}. ${describe(alarm)}`;
      return alarm.enabled ? `Not skipping any more. ${describe(alarm)}` : `It's off, so there's nothing to skip. ${describe(alarm)}`;
    },
  },
  {
    name: 'delete_alarm',
    description: 'Delete an alarm for good. Confirm with the user first.',
    inputSchema: { type: 'object', properties: { id: str('Alarm id.') }, required: ['id'], additionalProperties: false },
    annotations: { destructiveHint: true },
    run: async (a) => {
      await api('DELETE', `/v1/alarms/${encodeURIComponent(a.id)}`);
      return 'Deleted.';
    },
  },
  {
    name: 'ring_now',
    description: "Ring the user's alarm right now on all their devices (to wake them, or to find a device). Loud. Only when the user asked for it or set this up.",
    inputSchema: {
      type: 'object',
      properties: {
        message: str('Shown on the ringing screen, e.g. "Your cab is here".', { maxLength: 120 }),
        sound: str('Sound id.', { enum: Object.keys(SOUNDS) }),
        mission: { type: 'boolean', description: 'Require a math mission to turn it off. Default true.' },
      },
      additionalProperties: false,
    },
    run: async (a) => {
      const r = await api('POST', '/v1/ring', { message: a.message ?? '', sound: a.sound ?? 'klaxon', useMission: a.mission ?? true });
      return r.devicesReached > 0 ? `Ringing on ${r.devicesReached} device${r.devicesReached === 1 ? '' : 's'}. event=${r.eventId}` : `Sent, but no device was online to ring right now. event=${r.eventId}`;
    },
  },
  {
    name: 'list_sounds',
    description: 'The built-in alarm sounds.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async () => Object.entries(SOUNDS).map(([id, d]) => `${id}: ${d}`).join('\n'),
  },
];

export async function handle(msg) {
  const { id, method, params } = msg;
  const ok = (result) => (id === undefined ? null : { jsonrpc: '2.0', id, result });
  const err = (code, message) => (id === undefined ? null : { jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      return ok({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'jaago', version: VERSION },
        instructions: 'Jaago is the user\'s alarm app. Times are local to the user. Ask before deleting alarms or ringing them now.',
      });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS.map(({ run, ...t }) => t) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return err(-32602, `Unknown tool ${params?.name}`);
      try {
        const text = await tool.run(params.arguments ?? {});
        return ok({ content: [{ type: 'text', text }], isError: false });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: e instanceof ApiError ? e.message : `Failed: ${e.message}` }], isError: true });
      }
    }
    default:
      if (method?.startsWith('notifications/')) return null;
      return err(-32601, `Method not found: ${method}`);
  }
}

async function main() {
  let buf = '';
  const send = (o) => o && process.stdout.write(JSON.stringify(o) + '\n');
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
      const batch = Array.isArray(msg) ? msg : [msg];
      for (const m of batch) handle(m).then(send, (e) => send({ jsonrpc: '2.0', id: m.id ?? null, error: { code: -32603, message: e.message } }));
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) main();

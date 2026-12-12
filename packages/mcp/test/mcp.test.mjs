import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDays, parseTime, handle } from '../jaago-mcp.mjs';

const here = dirname(fileURLToPath(import.meta.url));

test('parses times people actually type', () => {
  assert.equal(parseTime('6:30'), '06:30');
  assert.equal(parseTime('06:30'), '06:30');
  assert.equal(parseTime('6:30am'), '06:30');
  assert.equal(parseTime('12am'), '00:00');
  assert.equal(parseTime('7 pm'), '19:00');
  assert.equal(parseTime('2359'), '23:59');
  assert.throws(() => parseTime('25:00'));
  assert.throws(() => parseTime('soon'));
});

test('parses days', () => {
  assert.deepEqual(parseDays('weekdays'), [1, 2, 3, 4, 5]);
  assert.deepEqual(parseDays(['sat', 'Sunday']), [0, 6]);
  assert.deepEqual(parseDays('mon, wed fri'), [1, 3, 5]);
  assert.deepEqual(parseDays('once'), []);
  assert.equal(parseDays(undefined), undefined);
  assert.throws(() => parseDays(['funday']));
});

test('speaks MCP basics', async () => {
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'jaago');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = list.result.tools.map((t) => t.name);
  assert.deepEqual(names, ['list_alarms', 'upcoming_alarms', 'set_alarm', 'update_alarm', 'skip_next', 'delete_alarm', 'ring_now', 'list_sounds']);
  assert.ok(list.result.tools.every((t) => t.inputSchema.type === 'object' && !('run' in t)));
  const bad = await handle({ jsonrpc: '2.0', id: 3, method: 'nope' });
  assert.equal(bad.error.code, -32601);
});

// ---------- end to end against a real Jaago server ----------
const serverEntry = join(here, '../../server/dist/index.js');
const live = existsSync(serverEntry);
let srv, dataDir, base, key;

function rpcClient(env) {
  const p = spawn(process.execPath, [join(here, '../jaago-mcp.mjs')], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  const waiting = new Map();
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(m.id)?.(m);
    }
  });
  let n = 0;
  return {
    call: (method, params) => new Promise((res) => { const id = ++n; waiting.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); }),
    tool: async function (name, args = {}) { const r = await this.call('tools/call', { name, arguments: args }); return r.result; },
    close: () => p.stdin.end(),
  };
}

before(async () => {
  if (!live) return;
  dataDir = mkdtempSync(join(tmpdir(), 'jaago-mcp-'));
  const port = 18000 + Math.floor(Math.random() * 1000);
  base = `http://127.0.0.1:${port}`;
  srv = spawn(process.execPath, [serverEntry], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, PUBLIC_URL: base, HOST: '127.0.0.1' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base + '/v1/health')).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  const reg = await (await fetch(base + '/v1/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'mcptest', password: 'correct horse battery', tz: 'Asia/Kolkata', deviceName: 'Test', deviceKind: 'web' }) })).json();
  const k = await (await fetch(base + '/v1/keys', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${reg.token}` }, body: JSON.stringify({ name: 'Claude', scopes: ['alarms:read', 'alarms:write', 'wake:ring'] }) })).json();
  key = k.key;
});

after(() => {
  srv?.kill();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

test('an assistant sets, changes, skips, rings and deletes alarms', { skip: !live && 'build packages/server first' }, async (t) => {
  const c = rpcClient({ JAAGO_URL: base, JAAGO_KEY: key });
  t.after(() => c.close());
  await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });

  const set = await c.tool('set_alarm', { time: '6:45am', label: 'Gym', days: 'weekdays', mission: 'typing', difficulty: 3, note: 'Leg day' });
  assert.equal(set.isError, false, set.content[0].text);
  assert.match(set.content[0].text, /Gym at 06:45 \(Asia\/Kolkata\), Mon Tue Wed Thu Fri, on; sound klaxon; typing/);
  const id = set.content[0].text.match(/id=(\S+)/)[1];

  const list = await c.tool('list_alarms');
  assert.match(list.content[0].text, /Gym at 06:45/);

  const up = await c.tool('upcoming_alarms');
  assert.match(up.content[0].text, new RegExp(`Gym: in \\d+ min \\(id=${id}\\)`));

  const skip = await c.tool('skip_next', { id });
  assert.match(skip.content[0].text, /Skipping \d{4}-\d{2}-\d{2}/);
  const unskip = await c.tool('skip_next', { id });
  assert.match(unskip.content[0].text, /^Not skipping any more/);

  const upd = await c.tool('update_alarm', { id, time: '07:10', enabled: false, sound: 'siren' });
  assert.match(upd.content[0].text, /07:10.*off; sound siren/);
  const skipOff = await c.tool('skip_next', { id });
  assert.match(skipOff.content[0].text, /^It's off/);

  const ring = await c.tool('ring_now', { message: 'Cab is here' });
  assert.equal(ring.isError, false);
  assert.match(ring.content[0].text, /event=/);

  const del = await c.tool('delete_alarm', { id });
  assert.equal(del.content[0].text, 'Deleted.');
  const gone = await c.tool('update_alarm', { id, enabled: true });
  assert.equal(gone.isError, true);
  assert.match(gone.content[0].text, /not found/i);

  const badTime = await c.tool('set_alarm', { time: '31:00' });
  assert.equal(badTime.isError, true);
});

test('a wrong or missing key gets a clear message', { skip: !live && 'build packages/server first' }, async (t) => {
  const c = rpcClient({ JAAGO_URL: base, JAAGO_KEY: 'jg_live_wrong' });
  t.after(() => c.close());
  const r = await c.tool('list_alarms');
  assert.equal(r.isError, true);
  const none = rpcClient({ JAAGO_URL: '', JAAGO_KEY: '' });
  t.after(() => none.close());
  const r2 = await none.tool('list_alarms');
  assert.match(r2.content[0].text, /JAAGO_URL is not set/);
});

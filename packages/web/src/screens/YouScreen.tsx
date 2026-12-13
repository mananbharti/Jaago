import { useEffect, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import { Bell, Bot, Check, ShieldCheck, CheckCircle2, ChevronRight, Copy, Download, Laptop, LogOut, MapPin, Plus, Server, Smartphone, Trash2, TriangleAlert, Upload, Globe, Wrench } from 'lucide-react';
import { AlarmSchema, type Alarm } from '@jaago/core';
import { api, getState, serverConfigured, signIn, signOut, pairWithCode, syncNow, toast, updateSession, updateSettings, useStore } from '../lib/store';
import { ApiError, type ApiKey, type Device } from '../lib/api';
import { platform, type DesktopSettings, type SystemCheck } from '../platform';
import { disablePush, enablePush, needsHomeScreen, pushState, pushSupported } from '../lib/push';
import { searchCity } from '../lib/weather';
import { useAsync, useNow } from '../lib/hooks';
import { relDay, fmtMs } from '../lib/format';
import { Row, Section, Seg, Sheet, Stepper, Switch, copyText } from '../components/ui';
import { BrandMark } from '../components/icons';
import { askConfirm, askText } from '../components/Dialogs';
import { ACCENTS, accentOf, firstName } from '../lib/personal';
import { strictSummary, type StrictStatus } from '../lib/strict';
import type { City } from '../lib/types';

export function YouScreen({ authOpen, setAuthOpen }: { authOpen: boolean; setAuthOpen: (v: boolean) => void }) {
  const session = useStore((s) => s.session);
  return (
    <div className="page">
      <header className="page-head"><h1>You</h1></header>
      <Account onSignIn={() => setAuthOpen(true)} />
      <ThisDevice />
      {session && <Devices />}
      {session && <Assistants />}
      <MakeItYours />
      <Preferences />
      <DataSection />
      <About />
      {authOpen && <AuthSheet onClose={() => setAuthOpen(false)} />}
    </div>
  );
}

// ---------- account ----------
function Account({ onSignIn }: { onSignIn: () => void }) {
  const session = useStore((s) => s.session);
  const conn = useStore((s) => s.conn);
  const lastSync = useStore((s) => s.lastSync);
  const [pw, setPw] = useState(false);
  const [del, setDel] = useState(false);
  if (!session) {
    return (
      <Section title="Account">
        <div className="card stack">
          <p><strong>Alarms work without an account.</strong> Sign in to sync them across your laptop and phone, make wake links for friends, and let an AI assistant set alarms.</p>
          <button className="btn btn-primary" onClick={onSignIn}>Sign in or create an account</button>
        </div>
      </Section>
    );
  }
  const connText = conn === 'online' ? 'Connected' : conn === 'connecting' ? 'Connecting…' : 'Offline, changes will sync later';
  return (
    <Section title="Account">
      <div className="card">
        <div className="account-head">
          <div className="avatar" aria-hidden="true">{session.displayName.slice(0, 1).toUpperCase()}</div>
          <div className="grow">
            <strong>{session.displayName}</strong>
            <div className="hint">@{session.username} · {api().url.replace(/^https?:\/\//, '')}</div>
          </div>
          <span className={`conn-dot ${conn}`} title={connText} />
        </div>
        <p className="hint">{connText}{lastSync ? `. Last synced ${relDay(lastSync)}, ${fmtMs(lastSync, getState().settings.clock)}.` : '.'}</p>
        <ul className="list">
          <Row title="Name friends see" onClick={async () => {
            const n = await askText({ title: 'Name friends see', label: 'Your name', value: session.displayName, hint: 'Shown on your wake links, like “Wake up Manan”.' });
            if (!n) return;
            try { await api().updateMe({ displayName: n }); updateSession({ displayName: n }); } catch (e) { toast((e as Error).message, { tone: 'bad' }); }
          }}><span className="hint">{session.displayName}</span><ChevronRight /></Row>
          <Row title="Sync now" onClick={() => void syncNow().then(() => toast('Synced')).catch((e) => toast((e as Error).message, { tone: 'bad' }))}><ChevronRight /></Row>
          <Row title="Change password" onClick={() => setPw(true)}><ChevronRight /></Row>
          <Row title="Sign out of this device" icon={<LogOut />} onClick={async () => { if (await askConfirm({ title: 'Sign out of this device?', body: 'Your alarms stay on this device and still ring, but they stop syncing with your other devices.', ok: 'Sign out' })) void signOut(); }} />
          <Row title={<span className="danger-text">Delete account</span>} onClick={() => setDel(true)} />
        </ul>
      </div>
      {pw && <PasswordSheet onClose={() => setPw(false)} />}
      {del && <DeleteSheet onClose={() => setDel(false)} />}
    </Section>
  );
}

function PasswordSheet({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    if (next.length < 8) return setErr('Use at least 8 characters.');
    try { const r = await api().changePassword({ current, next }); toast(r.signedOutDevices ? `Password changed. ${r.signedOutDevices} other device${r.signedOutDevices > 1 ? 's were' : ' was'} signed out.` : 'Password changed'); onClose(); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <Sheet title="Change password" onClose={onClose} actions={<button className="btn btn-primary btn-block" onClick={() => void go()}>Change password</button>}>
      <div className="stack">
        <label className="field"><span>Current password</span><input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
        <label className="field"><span>New password</span><input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></label>
        <p className="hint">Your other devices are signed out, this one stays signed in.</p>
        {err && <p className="banner bad">{err}</p>}
      </div>
    </Sheet>
  );
}

function DeleteSheet({ onClose }: { onClose: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    try { await api().deleteAccount(pw); await signOut(); toast('Account deleted'); onClose(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Sheet title="Delete account" onClose={onClose} actions={<button className="btn btn-danger btn-block" onClick={() => void go()}>Delete my account</button>}>
      <div className="stack">
        <p>This deletes your account, synced alarms, wake links, devices and assistant keys from the server. It can’t be undone. Alarms on this device stay.</p>
        <label className="field"><span>Password</span><input className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err && <p className="banner bad">{err}</p>}
      </div>
    </Sheet>
  );
}

export function AuthSheet({ onClose }: { onClose: () => void }) {
  const settings = useStore((s) => s.settings);
  const [mode, setMode] = useState<'login' | 'register' | 'pair'>('login');
  const [server, setServer] = useState(settings.server);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needServer = platform.kind !== 'web';

  const go = async () => {
    setErr(null);
    const url = server.trim().replace(/\/+$/, '');
    if (needServer && !/^https?:\/\/.+/.test(url)) return setErr('Enter your Jaago server address, starting with https://');
    if (url !== settings.server) updateSettings({ server: url });
    setBusy(true);
    try {
      if (mode === 'pair') await pairWithCode(code.replace(/\s/g, ''));
      else {
        if (mode === 'register' && password.length < 8) throw new ApiError(400, 'weak', 'Use at least 8 characters for the password.');
        await signIn(mode, { username: username.trim().toLowerCase(), password, displayName: displayName.trim() || undefined });
      }
      toast('Signed in');
      onClose();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Sheet title={mode === 'register' ? 'Create an account' : mode === 'pair' ? 'Pair with a code' : 'Sign in'} onClose={onClose}
      actions={<button className="btn btn-primary btn-block" disabled={busy} onClick={() => void go()}>{mode === 'register' ? 'Create account' : mode === 'pair' ? 'Pair this device' : 'Sign in'}</button>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Seg label="How" value={mode} onChange={setMode} options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'New account' }, { value: 'pair', label: 'Pair code' }]} />
        {(needServer || settings.server) && (
          <label className="field"><span>Jaago server</span><input className="input" type="url" inputMode="url" placeholder="https://jaago.example.com" value={server} onChange={(e) => setServer(e.target.value)} />
            <span className="hint">The address of the Jaago server you or a friend run. The phone and laptop must use the same one.</span></label>
        )}
        {mode === 'pair' ? (
          <label className="field"><span>Code from your other device</span><input className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={9} value={code} onChange={(e) => setCode(e.target.value)} placeholder="123 456" />
            <span className="hint">On a device that’s already signed in, open You, then Devices, then Pair a device.</span></label>
        ) : (
          <>
            <label className="field"><span>Username</span><input className="input" autoCapitalize="none" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></label>
            {mode === 'register' && <label className="field"><span>Name friends see</span><input className="input" autoComplete="nickname" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Manan" /></label>}
            <label className="field"><span>Password</span><input className="input" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          </>
        )}
        {err && <p className="banner bad" role="alert">{err}</p>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

// ---------- this device ----------
function ThisDevice() {
  const deviceName = useStore((s) => s.settings.deviceName);
  return (
    <Section title={`This device · ${platform.name}`}>
      <div className="card">
        <ul className="list">
          <Row title="Device name" onClick={async () => { const n = await askText({ title: 'Device name', label: 'Name', value: deviceName, hint: 'Used when you pick which devices an alarm rings on.' }); if (n) updateSettings({ deviceName: n }); }}><span className="hint">{deviceName}</span><ChevronRight /></Row>
        </ul>
        {platform.kind === 'web' && <WebDevice />}
        {platform.desktop && <DesktopOptions />}
        {platform.checks && <Checks />}
      </div>
      {platform.strict && <StrictMode />}
    </Section>
  );
}

/** Android strict mode: an opt-in device admin that blocks uninstalling while an alarm is coming up. */
function StrictMode() {
  const clock = useStore((s) => s.settings.clock);
  const alarms = useStore((s) => s.alarms);
  const st = useAsync<StrictStatus>(() => platform.strict!.status(), [alarms]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible') st.reload(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  const s = st.data;
  if (!s) return null;
  const nextText = s.nextAt ? `${fmtMs(s.nextAt, clock)} ${relDay(s.nextAt)}` : null;
  const off = async () => {
    try { await platform.strict!.off(); toast('Strict mode is off'); } catch (e) { toast((e as Error).message || String(e), { tone: 'bad' }); }
    st.reload();
  };
  return (
    <div className="card strict" style={{ marginTop: 12 }}>
      <ul className="list">
        <Row title={<span className="row" style={{ gap: 8 }}><ShieldCheck className={s.on ? 'good-icon' : 'muted-icon'} />Strict mode</span>} sub={strictSummary(s, nextText)}>
          <Switch label="Strict mode" checked={s.on} disabled={s.on ? s.locked : !s.hasUpcoming} onChange={(v) => (v ? setOpen(true) : void off())} />
        </Row>
      </ul>
      {open && (
        <Sheet title="Turn on strict mode?" onClose={() => setOpen(false)}>
          <div className="stack">
            <p style={{ margin: 0 }}>While you have an alarm coming up, Android won’t let Jaago be uninstalled, so deleting the app can’t silence it.</p>
            <ul className="plain-list">
              <li>Android shows its own screen next. Tap <strong>Activate</strong> there.</li>
              <li>It switches itself off once no alarms are left, so you can uninstall normally.</li>
              <li>You can switch it off here any time, except in the hour before an alarm and while it rings.</li>
              <li>It reads and changes nothing on your phone. It only blocks uninstalling.</li>
              <li>Android always lets you switch it off in Settings, under Device admin apps. That takes a few deliberate steps, which is the point.</li>
            </ul>
            <div className="row">
              <button className="btn btn-quiet grow" onClick={() => setOpen(false)}>Not now</button>
              <button className="btn btn-primary grow" onClick={async () => { setOpen(false); try { await platform.strict!.on(); } catch (e) { toast((e as Error).message || String(e), { tone: 'bad' }); } }}>Continue</button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function WebDevice() {
  const session = useStore((s) => s.session);
  const [state, setState] = useState<'on' | 'off' | 'blocked' | 'unsupported' | null>(null);
  useEffect(() => { void pushState().then(setState); }, []);
  const toggle = async (on: boolean) => {
    try { if (on) await enablePush(); else await disablePush(); setState(await pushState()); toast(on ? 'Notifications on' : 'Notifications off'); }
    catch (e) { toast((e as Error).message, { tone: 'bad' }); }
  };
  return (
    <>
      <div className="banner">
        <strong>What a browser can do.</strong> Alarms ring loudly only while Jaago is open. With Nightstand mode the screen stays on and the alarm rings with its mission. When the page is closed, {session ? 'you get a notification at best' : 'nothing rings'}. For an alarm that always rings, use the laptop or Android app.
        {needsHomeScreen() && <> On iPhone, add Jaago to your Home Screen (Share, then Add to Home Screen) for notifications.</>}
      </div>
      {session && pushSupported() && (
        <ul className="list">
          <Row title="Notifications when closed" sub={state === 'blocked' ? 'Blocked in browser settings' : 'A notification, not a loud alarm'} icon={<Bell />}>
            <Switch label="Notifications" checked={state === 'on'} disabled={state === 'blocked'} onChange={(v) => void toggle(v)} />
          </Row>
        </ul>
      )}
    </>
  );
}

const DESKTOP_ROWS: { key: keyof DesktopSettings; title: string; sub: string; only?: string }[] = [
  { key: 'autostart', title: 'Start with the laptop', sub: 'Jaago sits in the tray so alarms ring after a restart' },
  { key: 'keepAwake', title: 'Keep the laptop awake for alarms', sub: 'Stops sleep when an alarm is due in the next 12 hours. Screen can still turn off.' },
  { key: 'wakeFromSleep', title: 'Wake from sleep for alarms', sub: 'Asks the system to wake the laptop a minute early. Needs the charger on most laptops.' },
  { key: 'hardMode', title: 'Hard mode', sub: 'The alarm window can’t be closed or minimised, and comes back if the app is killed' },
  { key: 'ignoreLid', title: 'Ring with the lid closed', sub: 'Keeps the laptop running with the lid shut while an alarm is due', only: 'linux' },
];

function DesktopOptions() {
  const [s, setS] = useState<DesktopSettings | null>(null);
  useEffect(() => { void platform.desktop!.get().then(setS).catch(() => undefined); }, []);
  if (!s) return null;
  const isLinux = /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
  const set = async (k: keyof DesktopSettings, v: boolean) => {
    try { setS(await platform.desktop!.set({ ...s, [k]: v })); } catch (e) { toast(String(e), { tone: 'bad' }); }
  };
  return (
    <ul className="list">
      {DESKTOP_ROWS.filter((r) => !r.only || (r.only === 'linux' && isLinux)).map((r) => (
        <Row key={r.key} title={r.title} sub={r.sub}><Switch label={r.title} checked={s[r.key]} onChange={(v) => void set(r.key, v)} /></Row>
      ))}
    </ul>
  );
}

function Checks() {
  const checks = useAsync<SystemCheck[]>(() => platform.checks!(), []);
  if (!checks.data) return null;
  const bad = checks.data.filter((c) => !c.ok);
  return (
    <div className="checks">
      <p className="checks-head">{bad.length ? <><TriangleAlert className="warn-icon" />{bad.length} thing{bad.length > 1 ? 's' : ''} could stop an alarm</> : <><CheckCircle2 className="good-icon" />Ready to ring</>}</p>
      <ul className="list">
        {checks.data.map((c) => (
          <li key={c.id} className={`check ${c.ok ? 'ok' : 'bad'}`}>
            {c.ok ? <CheckCircle2 /> : <TriangleAlert />}
            <span className="grow"><strong>{c.title}</strong><span className="hint block">{c.detail}</span></span>
            {!c.ok && c.fix && <button className="btn btn-sm btn-quiet" onClick={() => void platform.fixCheck!(c.id).then(() => setTimeout(checks.reload, 800)).catch((e) => toast(String(e), { tone: 'bad' }))}><Wrench />{c.fix}</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- devices ----------
function Devices() {
  const devices = useAsync<Device[]>(() => api().devices(), []);
  const [pair, setPair] = useState<{ code: string; expiresAt: number } | null>(null);
  const now = useNow(1000);
  const ringAll = async () => {
    try { const r = await api().ringMe({ message: 'Test from Jaago', useMission: false }); toast(r.devicesReached ? `Ringing ${r.devicesReached} device${r.devicesReached > 1 ? 's' : ''}` : 'No device is online right now'); }
    catch (e) { toast((e as Error).message, { tone: 'bad' }); }
  };
  const icon = (k: string) => (k === 'desktop' ? <Laptop /> : k === 'android' ? <Smartphone /> : k === 'cli' ? <Bot /> : <Globe />);
  return (
    <Section title="Devices" aside={<button className="btn btn-ghost btn-sm" onClick={() => void ringAll()}>Ring all</button>}>
      <div className="card">
        <ul className="list">
          {(devices.data ?? []).map((d) => (
            <li key={d.id} className="device-row">
              {icon(d.kind)}
              <span className="grow"><strong>{d.name}{d.current ? ' (this one)' : ''}</strong>
                <span className="hint block">{d.online ? 'Online now' : `Last seen ${relDay(d.lastSeen)}`}{d.push ? ' · notifications on' : ''}</span></span>
              {!d.current && <button className="icon-btn" aria-label={`Remove ${d.name}`} onClick={async () => { if (await askConfirm({ title: `Remove ${d.name}?`, body: 'It is signed out and stops ringing for your synced alarms. Alarms already on it stay there.', ok: 'Remove', danger: true })) { await api().removeDevice(d.id).catch(() => undefined); devices.reload(); } }}><Trash2 /></button>}
            </li>
          ))}
        </ul>
        {pair && pair.expiresAt > now ? (
          <div className="pair-code">
            <span className="num">{pair.code.replace(/(\d{3})(\d{3})/, '$1 $2')}</span>
            <span className="hint">Enter this on the new device under Sign in, then Pair code. It works for {Math.ceil((pair.expiresAt - now) / 1000)} more seconds, once.</span>
          </div>
        ) : (
          <button className="btn btn-quiet btn-block" onClick={async () => { try { setPair(await api().pairCode()); } catch (e) { toast((e as Error).message, { tone: 'bad' }); } }}><Plus />Pair a device</button>
        )}
      </div>
    </Section>
  );
}

// ---------- assistants ----------
const SCOPE_TEXT: Record<string, string> = { 'alarms:read': 'See your alarms', 'alarms:write': 'Add, change and delete alarms', 'wake:ring': 'Ring your devices now', 'links:read': 'See your wake links' };

function Assistants() {
  const keys = useAsync<ApiKey[]>(() => api().keys(), []);
  const [make, setMake] = useState(false);
  const live = (keys.data ?? []).filter((k) => !k.revokedAt);
  return (
    <Section title="AI assistants">
      <div className="card">
        <p className="hint">Give Claude or another assistant its own key. It can then set alarms for you or ring you, and you can switch it off here at any time.</p>
        <ul className="list">
          {live.map((k) => (
            <li key={k.id} className="device-row">
              <Bot />
              <span className="grow"><strong>{k.name}</strong><span className="hint block">{k.scopes.map((s) => SCOPE_TEXT[s] ?? s).join(', ')} · {k.lastUsed ? `used ${relDay(k.lastUsed)}` : 'not used yet'}</span></span>
              <button className="icon-btn" aria-label={`Revoke ${k.name}`} onClick={async () => { if (await askConfirm({ title: `Revoke ${k.name}’s key?`, body: 'The assistant can no longer read or set your alarms. This takes effect right away.', ok: 'Revoke', danger: true })) { await api().revokeKey(k.id).catch(() => undefined); keys.reload(); } }}><Trash2 /></button>
            </li>
          ))}
        </ul>
        <button className="btn btn-quiet btn-block" onClick={() => setMake(true)}><Plus />Connect an assistant</button>
      </div>
      {make && <KeySheet onClose={() => { setMake(false); keys.reload(); }} />}
    </Section>
  );
}

function KeySheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('Claude');
  const [scopes, setScopes] = useState<string[]>(['alarms:read', 'alarms:write', 'wake:ring']);
  const [key, setKey] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const url = api().url;
  const create = async () => {
    try { const r = await api().createKey({ name: name.trim() || 'Assistant', scopes }); setKey(r.key); } catch (e) { setErr((e as Error).message); }
  };
  const mcp = key && JSON.stringify({ mcpServers: { jaago: { command: 'node', args: ['/path/to/jaago-mcp.mjs'], env: { JAAGO_URL: url, JAAGO_KEY: key } } } }, null, 2);
  const curl = key && `curl -X POST ${url}/v1/alarms \\\n  -H "Authorization: Bearer ${key}" -H "Content-Type: application/json" \\\n  -d '{"time":"06:30","days":[],"label":"Gym"}'`;
  return (
    <Sheet title={key ? 'Your assistant key' : 'Connect an assistant'} onClose={onClose} wide
      actions={key ? <button className="btn btn-primary btn-block" onClick={onClose}>Done</button> : <button className="btn btn-primary btn-block" onClick={() => void create()}>Make key</button>}>
      {!key ? (
        <div className="stack">
          <label className="field"><span>Name</span><input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <div className="field"><span>What it may do</span>
            <ul className="list">{Object.entries(SCOPE_TEXT).map(([s, t]) => (
              <Row key={s} title={t}><Switch label={t} checked={scopes.includes(s)} onChange={(v) => setScopes(v ? [...scopes, s] : scopes.filter((x) => x !== s))} /></Row>
            ))}</ul>
          </div>
          {err && <p className="banner bad">{err}</p>}
        </div>
      ) : (
        <div className="stack">
          <p className="banner">Copy the key now. Jaago only keeps a fingerprint of it, so it can’t be shown again.</p>
          <div className="code-block"><code>{key}</code><button className="icon-btn" aria-label="Copy key" onClick={async () => { if (await copyText(key)) toast('Key copied'); }}><Copy /></button></div>
          <p><strong>Claude Desktop or Claude Code (MCP).</strong> Add this to the MCP settings, with the path to the jaago-mcp.mjs file from the download.</p>
          <pre className="code-block"><code>{mcp}</code></pre>
          <p><strong>Any other assistant or script</strong> can use the HTTP API:</p>
          <pre className="code-block"><code>{curl}</code></pre>
        </div>
      )}
    </Sheet>
  );
}

// ---------- preferences ----------
function MakeItYours() {
  const s = useStore((st) => st.settings);
  const account = useStore((st) => st.session?.displayName);
  const name = firstName(s.callMe, account);
  return (
    <Section title="Make it yours">
      <div className="card">
        <ul className="list">
          <Row title="What should Jaago call you?" sub="Used in greetings on this device" onClick={async () => {
            const n = await askText({ title: 'Your name', label: 'Call me', value: s.callMe || name, maxLength: 24, hint: 'Only on this device. Your name on wake links is set under Account.' });
            if (n !== null) updateSettings({ callMe: n });
          }}><span className="hint">{name || 'Not set'}</span><ChevronRight /></Row>
          <Row title="Background" sub="Pure black saves battery on OLED phones">
            <Seg label="Background" value={s.theme} onChange={(v) => updateSettings({ theme: v })} options={[{ value: 'night', label: 'Night' }, { value: 'black', label: 'Black' }]} />
          </Row>
        </ul>
        <div className="field">
          <span>Accent colour</span>
          <div className="swatches" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={accentOf(s.accent).id === a.id} aria-label={a.name} title={a.name}
                className="swatch" style={{ ['--sw' as string]: a.color }} onClick={() => updateSettings({ accent: a.id })}>
                {accentOf(s.accent).id === a.id && <Check />}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Section>
  );
}

function Preferences() {
  const s = useStore((st) => st.settings);
  const [routineText, setRoutineText] = useState('');
  return (
    <Section title="Preferences">
      <div className="card">
        <ul className="list">
          <Row title="Clock"><Seg label="Clock" value={s.clock} onChange={(v) => updateSettings({ clock: v })} options={[{ value: '12h', label: '12 h' }, { value: '24h', label: '24 h' }]} /></Row>
          <Row title="Morning briefing" sub="Weather, a line to start the day and your routine, after the alarm"><Switch label="Morning briefing" checked={s.briefing} onChange={(v) => updateSettings({ briefing: v })} /></Row>
          {s.briefing && <Row title="Morning line" sub="A short line in the briefing"><Switch label="Morning line" checked={s.quotes} onChange={(v) => updateSettings({ quotes: v })} /></Row>}
          {s.briefing && <CityPicker city={s.city} />}
          <Row title="Snooze unlocks after" sub="Makes you look at the screen before you can snooze"><Stepper label="Seconds" value={s.snoozeDelaySeconds} min={0} max={60} step={5} onChange={(v) => updateSettings({ snoozeDelaySeconds: v })} format={(v) => (v ? `${v} s` : 'Off')} /></Row>
        </ul>
        {s.briefing && (
          <div className="field">
            <span>Morning routine</span>
            <ul className="list">
              {s.routine.map((r) => (
                <li key={r.id} className="routine-edit"><span className="grow">{r.text}</span>
                  <button className="icon-btn" aria-label={`Remove ${r.text}`} onClick={() => updateSettings({ routine: s.routine.filter((x) => x.id !== r.id) })}><Trash2 /></button></li>
              ))}
            </ul>
            {s.routine.length < 6 && (
              <form className="row" onSubmit={(e) => { e.preventDefault(); const t = routineText.trim(); if (!t) return; updateSettings({ routine: [...s.routine, { id: Math.random().toString(36).slice(2, 8), text: t }] }); setRoutineText(''); }}>
                <input className="input grow" maxLength={60} value={routineText} placeholder="Add a step, like Stretch for 2 minutes" onChange={(e) => setRoutineText(e.target.value)} />
                <button className="btn btn-quiet" type="submit">Add</button>
              </form>
            )}
          </div>
        )}
        <div className="field">
          <span>Nap buttons</span>
          <div className="row">{[0, 1, 2].map((i) => (
            <Stepper key={i} label={`Nap ${i + 1}`} value={s.naps[i] ?? 20} min={1} max={180} step={i ? 5 : 1} onChange={(v) => { const n = [...s.naps]; n[i] = v; updateSettings({ naps: n }); }} format={(v) => `${v}m`} />
          ))}</div>
        </div>
      </div>
    </Section>
  );
}

function CityPicker({ city }: { city: City | null }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<City[]>([]);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    abort.current?.abort();
    const a = new AbortController(); abort.current = a;
    const t = setTimeout(() => void searchCity(q, a.signal).then(setResults).catch(() => undefined), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <>
      <Row title="Weather for" icon={<MapPin />} onClick={() => setOpen(true)}><span className="hint">{city ? city.name : 'Choose a city'}</span><ChevronRight /></Row>
      {open && (
        <Sheet title="Weather city" onClose={() => setOpen(false)}>
          <div className="stack">
            <input className="input" autoFocus value={q} placeholder="Search a city" onChange={(e) => setQ(e.target.value)} />
            <ul className="list">
              {results.map((c) => <Row key={`${c.lat},${c.lon}`} title={c.name} sub={c.country} onClick={() => { updateSettings({ city: c }); setOpen(false); }} />)}
              {city && <Row title="No weather" onClick={() => { updateSettings({ city: null }); setOpen(false); }} />}
            </ul>
            <p className="hint">Only the city goes to Open-Meteo to get the forecast.</p>
          </div>
        </Sheet>
      )}
    </>
  );
}

// ---------- data ----------
function DataSection() {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const exportAll = () => {
    const st = getState();
    const blob = new Blob([JSON.stringify({ app: 'jaago', version: 1, exportedAt: Date.now(), alarms: st.alarms.filter((a) => !a.deleted), settings: st.settings, history: st.history }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jaago-${DateTime.now().toISODate()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const importFile = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      const list: Alarm[] = (data.alarms ?? []).filter((a: unknown) => AlarmSchema.safeParse(a).success);
      if (!list.length) throw new Error('No alarms found in that file.');
      const { importAlarms } = await import('../lib/store');
      const n = importAlarms(list);
      toast(`Imported ${n} alarm${n === 1 ? '' : 's'}`);
    } catch (e) { toast((e as Error).message || 'That file isn’t a Jaago export.', { tone: 'bad' }); }
  };
  return (
    <Section title="Your data">
      <div className="card">
        <ul className="list">
          <Row title="Export alarms and history" icon={<Download />} onClick={exportAll} />
          <Row title="Import from a file" icon={<Upload />} onClick={() => fileRef.current?.click()} />
        </ul>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
        <p className="hint">Everything is stored on this device first.{serverConfigured() ? ' When signed in, alarms also sync to your Jaago server.' : ''}</p>
      </div>
    </Section>
  );
}

function About() {
  return (
    <Section title="About">
      <div className="card about">
        <div className="row"><BrandMark size={32} /><div><strong>Jaago</strong><div className="hint">Version {__APP_VERSION__} · {platform.name}</div></div></div>
        <p className="hint">Made by Manan Bharti. Open source under the MIT licence.</p>
        <p className="hint">Alarm sounds: made for Jaago, CC0. Fonts: Bricolage Grotesque, Manrope and JetBrains Mono, SIL Open Font Licence. Icons: Lucide, ISC. Weather: Open-Meteo.com, CC BY 4.0.</p>
        <p className="hint"><Server className="inline-icon" /> Jaago never sells or shares your data. Wake links show a friend only your name, the link’s hours and your local time.</p>
      </div>
    </Section>
  );
}

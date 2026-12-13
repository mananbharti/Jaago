import { useEffect, useState } from 'react';
import { AlarmClock, Link2, MoonStar, UserRound } from 'lucide-react';
import { useStore } from './lib/store';
import { applyLook } from './lib/personal';
import { Dialogs } from './components/Dialogs';
import { Toasts } from './components/ui';
import { BrandMark } from './components/icons';
import { AlarmsScreen } from './screens/AlarmsScreen';
import { SleepScreen, Nightstand } from './screens/SleepScreen';
import { FriendsScreen } from './screens/FriendsScreen';
import { YouScreen } from './screens/YouScreen';
import { RingScreen, WakeCheckScreen } from './screens/RingScreen';
import { Briefing } from './screens/Briefing';
import { Onboarding } from './screens/Onboarding';
import { platform } from './platform';

type Tab = 'alarms' | 'sleep' | 'friends' | 'you';
const TABS: { id: Tab; label: string; icon: typeof AlarmClock }[] = [
  { id: 'alarms', label: 'Alarms', icon: AlarmClock },
  { id: 'sleep', label: 'Sleep', icon: MoonStar },
  { id: 'friends', label: 'Wake links', icon: Link2 },
  { id: 'you', label: 'You', icon: UserRound },
];
const fromHash = (): Tab => { const h = location.hash.slice(1) as Tab; return TABS.some((t) => t.id === h) ? h : 'alarms'; };

export function App() {
  const [tab, setTabState] = useState<Tab>(fromHash);
  const [nightstand, setNightstand] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const ring = useStore((s) => s.ring);
  const check = useStore((s) => s.pendingCheck);
  const briefing = useStore((s) => s.briefing);
  const briefingOn = useStore((s) => s.settings.briefing);
  const onboarded = useStore((s) => s.settings.onboarded);
  const accent = useStore((s) => s.settings.accent);
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => applyLook(document.documentElement, accent, theme), [accent, theme]);

  useEffect(() => { const f = () => setTabState(fromHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const setTab = (t: Tab) => { history.replaceState(null, '', t === 'alarms' ? location.pathname : `#${t}`); setTabState(t); document.querySelector('.main')?.scrollTo(0, 0); };
  const signIn = () => { setTab('you'); setAuthOpen(true); };

  // Overlays in priority order: a ringing alarm beats everything.
  const overlay = ring ? <RingScreen /> : check?.asking ? <WakeCheckScreen /> : briefing && briefingOn ? <Briefing /> : nightstand ? <Nightstand onExit={() => setNightstand(false)} /> : !onboarded ? <Onboarding onSignIn={signIn} /> : null;

  return (
    <div className={`shell platform-${platform.kind}`}>
      <nav className="tabbar" aria-label="Main">
        <div className="brand"><BrandMark className="brand-mark" />Jaago</div>
        {TABS.map((t) => (
          <button key={t.id} className="tab" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <t.icon aria-hidden="true" /><span>{t.label}</span><i className="tab-dot" aria-hidden="true" />
          </button>
        ))}
        <div className="tabbar-foot">Jaago {__APP_VERSION__}</div>
      </nav>
      <main className="main" aria-hidden={!!overlay || undefined}>
        {tab === 'alarms' && <AlarmsScreen onNightstand={() => setNightstand(true)} />}
        {tab === 'sleep' && <SleepScreen onNightstand={() => setNightstand(true)} />}
        {tab === 'friends' && <FriendsScreen onSignIn={signIn} />}
        {tab === 'you' && <YouScreen authOpen={authOpen} setAuthOpen={setAuthOpen} />}
      </main>
      {overlay}
      <Dialogs />
      <Toasts />
    </div>
  );
}

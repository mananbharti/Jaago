import { useState } from 'react';
import { AlarmClock, BellRing, Brain, Link2, Laptop } from 'lucide-react';
import { getState, updateSettings, useStore } from '../lib/store';
import { ACCENTS, accentOf } from '../lib/personal';
import { unlockAudio } from '../lib/audio';
import { platform } from '../platform';
import { BrandMark } from '../components/icons';

/** Three short screens: what Jaago is, making it yours, then what this device can and can't do. No account needed. */
export function Onboarding({ onSignIn }: { onSignIn: () => void }) {
  const [step, setStep] = useState(0);
  const accent = useStore((s) => s.settings.accent);
  const [name, setName] = useState(() => getState().settings.callMe);
  const finish = (signIn = false) => {
    void unlockAudio();
    updateSettings({ onboarded: true, callMe: name.trim().slice(0, 24) });
    if (signIn) onSignIn(); else window.dispatchEvent(new Event('jaago:new-alarm'));
  };
  return (
    <div className="onboard" role="dialog" aria-label="Welcome to Jaago">
      <div className="onboard-steps" aria-hidden="true"><i className="on" /><i className={step >= 1 ? 'on' : ''} /><i className={step >= 2 ? 'on' : ''} /></div>
      <BrandMark size={44} />
      {step === 0 ? (
        <>
          <h1>An alarm you can’t sleep through.</h1>
          <p className="lead">Jaago rings loud, and only stops when you’re actually up.</p>
          <div className="onboard-points">
            <div><Brain /><span><strong>Missions to turn it off</strong><span className="hint">Maths, typing, a memory game, your own questions, scanning a code in the kitchen, or shaking the phone.</span></span></div>
            <div><Link2 /><span><strong>Friends can wake you</strong><span className="hint">Send a link. They ring you inside the hours you allow, even when you sleep through calls.</span></span></div>
            <div><Laptop /><span><strong>Laptop and phone together</strong><span className="hint">One alarm rings everywhere you choose. An AI assistant can set them for you.</span></span></div>
          </div>
          <div className="onboard-foot"><button className="btn btn-primary btn-block big" onClick={() => setStep(1)}>Continue</button></div>
        </>
      ) : step === 1 ? (
        <>
          <h1>Make it yours.</h1>
          <p className="lead">You can change these any time under You.</p>
          <form className="stack" style={{ width: '100%' }} onSubmit={(e) => { e.preventDefault(); setStep(2); }}>
            <label className="field"><span>What should Jaago call you?</span><input className="input" value={name} maxLength={24} autoComplete="given-name" placeholder="Your first name" onChange={(e) => setName(e.target.value)} /></label>
            <div className="field">
              <span>Pick a colour</span>
              <div className="swatches" role="radiogroup" aria-label="Accent colour">
                {ACCENTS.map((a) => (
                  <button key={a.id} type="button" role="radio" aria-checked={accentOf(accent).id === a.id} aria-label={a.name} title={a.name}
                    className="swatch" style={{ ['--sw' as string]: a.color }} onClick={() => updateSettings({ accent: a.id })} />
                ))}
              </div>
            </div>
            <div className="onboard-foot"><button className="btn btn-primary btn-block big">Continue</button></div>
          </form>
        </>
      ) : (
        <>
          <h1>{platform.kind === 'web' ? 'One thing about browsers.' : 'Ready to ring.'}</h1>
          {platform.kind === 'web' ? (
            <div className="onboard-points">
              <div><BellRing /><span><strong>Keep Jaago open to ring</strong><span className="hint">A browser can only play an alarm while the page is open. Use Nightstand mode at night: it keeps the screen on, dimmed.</span></span></div>
              <div><AlarmClock /><span><strong>For alarms that always ring</strong><span className="hint">Install the laptop app (Windows, Linux, macOS) or the Android app. They ring even when closed, and turn the volume up.</span></span></div>
            </div>
          ) : (
            <div className="onboard-points">
              <div><BellRing /><span><strong>Rings when closed</strong><span className="hint">{platform.kind === 'desktop' ? 'Jaago stays in the tray. Check You, then This device, for anything that could stop an alarm.' : 'Jaago uses Android’s alarm clock. Allow the permissions it asks for, so it can ring over the lock screen.'}</span></span></div>
              <div><Link2 /><span><strong>Sign in for wake links and sync</strong><span className="hint">Optional. Alarms on this device work without an account.</span></span></div>
            </div>
          )}
          <div className="onboard-foot">
            <button className="btn btn-primary btn-block big" onClick={() => finish()}>Set my first alarm</button>
            <button className="btn btn-ghost btn-block" onClick={() => finish(true)}>I have an account</button>
          </div>
        </>
      )}
    </div>
  );
}

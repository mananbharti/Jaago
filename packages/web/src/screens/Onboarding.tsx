import { useState } from 'react';
import { AlarmClock, BellRing, Brain, Link2, Laptop } from 'lucide-react';
import { updateSettings } from '../lib/store';
import { unlockAudio } from '../lib/audio';
import { platform } from '../platform';
import { BrandMark } from '../components/icons';

/** Two short screens: what Jaago is, then what this device can and can't do. No account needed. */
export function Onboarding({ onSignIn }: { onSignIn: () => void }) {
  const [step, setStep] = useState(0);
  const finish = (signIn = false) => { void unlockAudio(); updateSettings({ onboarded: true }); if (signIn) onSignIn(); };
  return (
    <div className="onboard" role="dialog" aria-label="Welcome to Jaago">
      <div className="onboard-steps" aria-hidden="true"><i className="on" /><i className={step ? 'on' : ''} /></div>
      <BrandMark size={44} />
      {step === 0 ? (
        <>
          <h1>An alarm you can’t sleep through.</h1>
          <p className="lead">Jaago rings loud, and only stops when you’re actually up.</p>
          <div className="onboard-points">
            <div><Brain /><span><strong>Missions to turn it off</strong><span className="hint">Maths, typing, a memory game, scanning a code in the kitchen, or shaking the phone.</span></span></div>
            <div><Link2 /><span><strong>Friends can wake you</strong><span className="hint">Send a link. They ring you inside the hours you allow, even when you sleep through calls.</span></span></div>
            <div><Laptop /><span><strong>Laptop and phone together</strong><span className="hint">One alarm rings everywhere you choose. An AI assistant can set them for you.</span></span></div>
          </div>
          <div className="onboard-foot"><button className="btn btn-primary btn-block big" onClick={() => setStep(1)}>Continue</button></div>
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

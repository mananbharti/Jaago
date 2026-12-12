import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/manrope';
import '@fontsource/jetbrains-mono/400.css';
import './styles/app.css';

const root = createRoot(document.getElementById('root')!);
const waker = location.pathname.match(/^\/w\/([A-Za-z0-9_-]{10,})\/?$/);

if (waker) {
  // A friend's page: no store, no alarms, nothing of the owner's beyond what the link shows.
  void import('./screens/WakerPage').then(({ WakerPage }) => root.render(<StrictMode><WakerPage token={waker[1]} /></StrictMode>));
} else {
  void Promise.all([import('./App'), import('./lib/store')]).then(async ([{ App }, { startStore }]) => {
    root.render(<StrictMode><App /></StrictMode>);
    await startStore();
    // Only the browser version needs the offline worker; the laptop and Android apps ship their files inside.
    const { platform } = await import('./platform');
    const secure = location.protocol === 'https:' || (location.protocol === 'http:' && location.hostname === 'localhost');
    if (platform.kind === 'web' && 'serviceWorker' in navigator && secure) {
      navigator.serviceWorker?.register('/sw.js').catch(() => undefined);
    }
  });
}

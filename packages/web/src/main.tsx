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
    if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
      navigator.serviceWorker?.register('/sw.js').catch(() => undefined);
    }
  });
}

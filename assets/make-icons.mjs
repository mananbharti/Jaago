// Renders every app icon from the three SVGs here. Run: node assets/make-icons.mjs
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const svg = (n) => readFileSync(join(here, n), 'utf8');
const png = (src, size, out) => {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, new Resvg(svg(src), { fitTo: { mode: 'width', value: size } }).render().asPng());
};
const web = join(root, 'packages/web/public/icons');
writeFileSync(join(web, 'icon.svg'), svg('icon.svg'));
png('icon.svg', 192, join(web, 'icon-192.png'));
png('icon.svg', 512, join(web, 'icon-512.png'));
png('icon-fullbleed.svg', 512, join(web, 'icon-maskable-512.png'));
png('icon-fullbleed.svg', 180, join(web, 'apple-touch-icon.png'));
png('badge.svg', 96, join(web, 'badge-96.png'));
// Desktop (Tauri reads apps/desktop/src-tauri/icons; `tauri icon` makes .ico/.icns from the 1024 source)
png('icon.svg', 1024, join(root, 'apps/desktop/icon-source.png'));
png('badge.svg', 64, join(root, 'apps/desktop/tray.png'));
console.log('icons written');

// Android: adaptive foreground (108dp canvas) per density, legacy square and round icons from the full-bleed art.
const res = join(root, 'apps/android/android/app/src/main/res');
for (const [d, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  png('icon-android-fg.svg', 108 * k, join(res, `mipmap-${d}/ic_launcher_foreground.png`));
  png('icon.svg', 48 * k, join(res, `mipmap-${d}/ic_launcher.png`));
  const round = svg('icon-fullbleed.svg').replace('<rect width="32" height="32" fill="#1C1F27"/>', '<circle cx="16" cy="16" r="16" fill="#1C1F27"/>');
  mkdirSync(join(res, `mipmap-${d}`), { recursive: true });
  writeFileSync(join(res, `mipmap-${d}/ic_launcher_round.png`), new Resvg(round, { fitTo: { mode: 'width', value: 48 * k } }).render().asPng());
}
writeFileSync(join(res, 'values/ic_launcher_background.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_launcher_background">#1C1F27</color>\n</resources>\n');
console.log('android icons written');

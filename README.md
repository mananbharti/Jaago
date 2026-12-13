# Jaago

An alarm you can't sleep through, for Windows, Linux, macOS, Android and iPhone (web app).
Friends can wake you with a link you control, and AI assistants can set your alarms.

| Piece | Where | Status |
|---|---|---|
| Alarm engine (shared rules) | `packages/core` | 49 tests |
| Sync and wake-link server | `packages/server` | 23 tests |
| App screens (web, iPhone, laptop, Android) | `packages/web` | 23 unit tests, 12 browser tests |
| AI assistant connector (MCP) | `packages/mcp` | 5 tests |
| Laptop app (Tauri) | `apps/desktop` | Windows, Linux and macOS built by GitHub Actions |
| Android app (Capacitor + native engine) | `apps/android` | Built by GitHub Actions |

What it does: missions to stop the alarm (maths, typing, memory, odd tile, your own questions, QR or
barcode scan, photo, shake, walk, squats), alarm sounds including your own files and recorded voice
clips, a gentle volume ramp, anti-snooze, a wake-up check after you stop it, friends' wake links,
morning briefing, wake-up stats and streaks, Nightstand mode with sleep sounds and snore recording,
your name, accent colour and a black theme, and on Android a next-alarm widget and an opt-in strict
mode that blocks uninstalling while an alarm is coming up.

Docs: `docs/PLAN.md` (research, features, limits), `docs/DESIGN.md` (why it looks the way it
does), `docs/API.md` (REST and MCP), `docs/DEPLOY.md` (free hosting).

## Run it

Needs Node 22+.

```sh
npm install
npm run build
npm test
```

Server: `cd packages/server && DATA_DIR=./data PORT=8787 PUBLIC_URL=http://localhost:8787 node dist/index.js`,
then open http://localhost:8787. The server also serves the web app.

Installers: `apps/desktop/README.md` and `apps/android/README.md`.

## Put it online

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/mananbharti/jaago)

Free on Render with a free Neon database: steps in `docs/DEPLOY.md`.

## Get the apps

Actions → **Build apps** → **Run workflow** builds the Android APK, the Mac .dmg, the Windows
installer and the Linux .deb, .rpm and AppImage. Download them from the finished run.

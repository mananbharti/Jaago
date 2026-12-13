# Jaago — product plan

"Jaago" (जागो, "wake up") is an alarm system that actually gets you out of bed, and that a
friend or an AI assistant can use to wake you, with your permission.

## 1. Research: Alarmy, feature by feature

Alarmy (Delight Room) is the most popular "mission" alarm. Every feature below was checked
against its public pages (sources at the end of this section). For each one: does it work
on each Jaago device, and how. "✓" = built and tested here, "◐" = built, needs a real-device
test, "✗" = not possible or not allowed, with the reason.

| Alarmy feature (verified) | Laptop (Win/Linux/macOS) | Android | iPhone PWA | How Jaago does it / why not |
|---|---|---|---|---|
| Math mission, adjustable difficulty | ✓ | ◐ | ✓ in foreground | 4 levels, answers checked in `@jaago/core` |
| Typing mission | ✓ | ◐ | ✓ | Exact phrase, spaces and curly quotes forgiven |
| Memory mission | ✓ | ◐ | ✓ | Repeat a tile sequence (3–7 taps) |
| Find-the-colour-tile mission | ✓ | ◐ | ✓ | Our own "odd tile" puzzle: one tile is a lighter shade |
| Barcode / QR mission | ◐ webcam | ◐ | ◐ | Register a code (toothpaste, QR on the bathroom mirror); scan it to dismiss |
| Photo mission | ◐ webcam | ◐ | ◐ | Register a photo of a spot; a new photo must match (similarity check, not AI recognition: same spot, similar angle) |
| Shake mission | — no sensor | ◐ | ◐ needs motion permission | Laptops have no accelerometer, so hidden there |
| Walking / steps mission | — | ◐ | ◐ | Step counter on the accelerometer; phone must stay in hand |
| Squat mission | — | ◐ | ◐ | Dip-then-push pattern on the accelerometer; heuristic |
| Combine several missions | ✓ | ◐ | ✓ | Up to 3 per alarm, done in order |
| Wake Up Check (re-rings if you ignore it) | ✓ | ◐ | ◐ | N minutes after dismissal, "Are you up?" — no tap in 60 s → rings again with missions |
| Anti-snooze / snooze limits | ✓ | ◐ | ✓ | Max snoozes; optional shrinking snooze (8 → 4 → 2 → 1 min) |
| Loud tones + your own ringtone | ✓ | ◐ | notification sound only (iOS limit) | 10 synthesized CC0 sounds + import your own file |
| Raise system volume while ringing | Win ◐ / Linux ◐ / macOS ◐ | ◐ alarm stream | ✗ iOS forbids | Restored after dismissal |
| Sleep sounds (rain, waves, white noise, ASMR) | ✓ | ✓ | ✓ while open | Generated live in the browser engine (no files), with a fade-out timer |
| Snore & sleep recorder | ◐ mic | ◐ while app open | ◐ while open | Logs room loudness overnight and keeps short clips of loud moments, on the device only. We do not claim sleep depth: a microphone can't measure it honestly |
| Bedtime alarm / reminder | ✓ | ◐ | ◐ push | From the sleep-cycle calculator or a fixed time |
| Morning / night routines | ✓ | ◐ | ✓ | Your own checklist shown after the alarm, with streaks |
| Weather after waking (needs location) | ✓ | ◐ | ✓ | Morning briefing: weather from Open-Meteo for a city you pick (no GPS needed), next alarm, last night's sleep, your routine |
| Motivational quotes / backgrounds | ✓ | ◐ | ✓ | Our own written lines on the ring screen |
| "Prevent turn off" (Android Accessibility) | Hard mode ✓ | ✗ | ✗ | Desktop: can't quit while ringing, window stays on top, a killed app re-rings on restart. Android: not built — using Accessibility to block power-off is against Google Play policy |
| Prevent uninstall (strict mode, Device Admin) | ✗ | ✓ opt-in (v1.1) | ✗ | Off by default. The person turns it on and approves Android's own Device Admin screen. It asks for no policies, only blocks uninstalling, can't be switched off in Jaago within an hour of an alarm or while one rings, and switches itself off once no alarms are left. Android always allows switching it off in Settings > Device admin apps. Built and compiled, not yet tried on a real phone. Review Play policy before any Play Store listing |
| Auto-stop if ignored | ✓ 30 min | ◐ | — | Alarmy stops after 3 h; we stop after 30 min and log it as missed |
| Clock widget | tray shows next alarm ✓ | ✓ next-alarm widget (v1.1) | ✗ | Shows the next alarm's time, name and day; tap opens Jaago |
| Video alarms / artist ringtones | ✗ | ✗ | ✗ | Licensed content we can't ship |

What Jaago adds that Alarmy doesn't have:
* **Wake links** — a friend wakes you through a link you control (section 7).
* **AI assistant control** — REST API keys + MCP server (section 8).
* **One alarm, every device** — set it on the laptop, it also rings on the phone (or not, per alarm).
* **Sleep-cycle calculator** — bedtimes that end on a 90-minute cycle.
* **Wake report** — how long you took to get up, snoozes used, missed alarms.

Sources (read 12 Dec 2026):
[Alarmy blog: wake-up missions](https://alar.my/en/blog/alarmy-wake-up-mission) ·
[App Store listing](https://apps.apple.com/in/app/alarmy-challenge-alarm-clock/id1163786766) ·
[Google Play description via AppGoblin](https://appgoblin.info/apps/droom.sleepIfUCan) ·
[MakeTechEasier review](https://maketecheasier.com/use-alarmy-get-you-out-of-bed).
Nothing is copied from Alarmy: no name, logo, screens, sounds or text.

### Scenario check (what can go wrong, and what happens)
| Scenario | What happens |
|---|---|
| Wi-Fi drops overnight | Local alarms still ring; scheduled friend wakes were already copied to the device as alarms |
| Laptop restarted / app crashed mid-ring | Autostart + persisted ring state → rings again on launch until dismissed |
| Time zone or DST change | Alarm times are wall-clock in a stored zone; DST gaps move forward, overlaps use the first |
| Volume muted, or at 5% | Override raises it to 100% while ringing; your level comes back afterwards |
| Headphones plugged in | Sound goes to headphones (OS routes it); the ring screen also flashes |
| Two alarms at the same minute | They queue; one ring screen, then the next |
| Friend spams the link | Window, daily cap, cooldown, per-IP rate limit; you see who, and can revoke |
| Link leaked to a stranger | Same limits + optional PIN + expiry; revoke instantly |
| AI key leaked | Keys are scoped and revocable; `wake:ring` can be left off |
| Server down | Desktop and Android keep ringing local alarms; links and remote wakes pause |
| You solve the mission half-asleep and go back to bed | Wake Up Check re-rings |
| Mission impossible (camera broken, QR lost) | After 3 failed scans you can switch to a hard math mission; never locked out |
| Camera mission on a device without camera | That mission is replaced by math level 4 on that device |
| Battery saver kills the Android app | Exact alarms via AlarmManager survive; reboot re-arms them |

## 2. The ecosystem

```
                     ┌────────────────────────────┐
  Friend's browser ─▶│  Jaago server (Node 22)    │◀── AI assistant (REST API key / MCP server)
  (wake link page)   │  accounts · alarms sync ·  │
                     │  wake links · audit log ·  │
                     │  realtime (WebSocket) ·    │
                     │  Web Push · scheduler      │
                     └──────┬───────────┬─────────┘
                    WebSocket│           │Web Push / WebSocket
                  ┌──────────▼──┐   ┌────▼──────────────┐  ┌─────────────────────────┐
                  │ Desktop app │   │ Web app (PWA)     │  │ Android app             │
                  │ Windows,    │   │ iPhone, any phone │  │ exact alarms, full-     │
                  │ Linux, macOS│   │ browser           │  │ screen ringing          │
                  └─────────────┘   └───────────────────┘  └─────────────────────────┘
```

* **Desktop app (main alarm device)** — Tauri 2 (Rust + the shared React UI). Works fully
  offline; the server is optional. Rust owns scheduling, audio, volume override,
  keep-awake and wake-from-sleep, so ringing does not depend on a web view staying awake.
* **Server** — Node 22 + Fastify + SQLite. One process, one file database, Docker image.
  Serves the PWA and the friend wake page.
* **Web app / PWA** — the same React UI. On iPhone it is the remote control (manage alarms
  and links, wake friends) and gets alarms as push notifications.
* **Android app** — Capacitor shell around the same UI plus a native Kotlin alarm engine
  (AlarmManager exact alarms, full-screen ringing activity, foreground sound).
* **AI assistant access** — scoped API keys over REST (OpenAPI spec), plus an MCP server
  so Claude or any MCP client can set, change and ring alarms.

### Why this stack
* Manan already knows TypeScript/React/Node; one React UI serves desktop, web and Android.
* Tauri instead of Electron: ~10 MB installers instead of ~100 MB, and Rust gives direct
  access to Windows audio/power APIs. Trade-off: the Linux build depends on WebKitGTK, the
  Windows build is cross-compiled with MinGW (built here, not run on real Windows), and the
  macOS build has to be made on a Mac (section 5b).
* SQLite instead of a hosted database: free, self-hostable, zero setup. Trade-off: a single
  server instance (fine for personal and small-group use).

## 3. Alarm model

`time` (HH:MM) in an IANA time zone, `repeat` weekdays (empty = once), optional `date`,
`sound`, `volume`, `rampSeconds`, `overrideSystemVolume`, `snooze {enabled, minutes, maxCount}`,
`mission {type, difficulty, rounds}`, `wakeCheck {enabled, afterMinutes}`, `skipDate`,
`devices` ("all" or device ids), `source` (me / ai / link). Time-zone and DST maths happen in
one place only (the shared TypeScript engine, Luxon). It hands the laptop and Android
engines a *plan*: the next 3 occurrences of every alarm as absolute times. Native code
just keeps time, so the three apps can never disagree about when 7:00 is. Every ring
re-plans, so a repeating alarm never runs off the end of its plan.

Sync: last-writer-wins on `updatedAt`, with tombstones for deletes, so offline edits merge.

## 4. Ringing rules
* Volume ramps from 20% to the alarm volume over `rampSeconds` (0 = full at once).
* "Override system volume": unmute and raise the system output to 100% while ringing,
  restore afterwards. Windows: Core Audio endpoint API. Linux: `wpctl` (PipeWire), then
  `pactl` (PulseAudio), then `amixer` (plain ALSA). macOS: `osascript` "set volume".
* Snooze: limited by `maxCount`; when used up, the snooze button disappears.
* Missions must be solved to dismiss: math (4 difficulty levels), typing a phrase exactly,
  memory (repeat a tile sequence), and an "awake check" puzzle. Solving pauses the sound
  for 30 s per step at most, then it rings again (so you can't solve "slowly" while asleep).
* Wake-up check: N minutes after dismissal, a prompt asks "Are you awake?"; no tap within
  60 s → the alarm rings again with its mission.
* Auto-stop safety: an alarm rings at most 30 minutes, then stops and logs "missed".

## 5. Keeping the laptop able to ring
| Situation | Windows | Linux (any distro) | macOS |
|---|---|---|---|
| App running, laptop awake | Rings | Rings | Rings |
| Idle sleep while an alarm is pending | Prevented (`SetThreadExecutionState`) | Prevented with `systemd-inhibit` on systemd distros (Fedora, Ubuntu, Debian, Arch, openSUSE…); not on non-systemd distros | Prevented (`caffeinate -i`) |
| Laptop asleep (lid closed / manual sleep) | Wake timer (`SetWaitableTimer` with resume). Needs "Allow wake timers" in the power plan; many Modern Standby laptops ignore it | Optional RTC wake (`/sys/class/rtc/rtc0/wakealarm`) after a one-time admin step; firmware-dependent | Optional `pmset schedule wake`, which needs your admin password each time the plan changes, so it is off by default |
| Lid closed | Windows lid action must be "Do nothing" | Optional lid-switch inhibitor (`systemd-inhibit --what=handle-lid-switch`) | A MacBook sleeps when the lid closes (unless on power with an external display); wake via `pmset` above |
| Laptop shut down | Cannot ring | Cannot ring | Cannot ring |
| Headphones plugged in | Rings in headphones | Rings in headphones | Rings in headphones |

What we cannot do, stated plainly: ring from a fully powered-off laptop, force speakers
when headphones are connected, or guarantee wake from Modern Standby or a closed MacBook.

### 5a. Linux packaging, for all major distros
* **.rpm** for Fedora, RHEL, openSUSE and **.deb** for Ubuntu, Debian, Mint, Pop!_OS. Both are
  built inside Ubuntu 22.04, so the app needs glibc 2.34 or newer: Fedora 35+, Ubuntu 22.04+,
  Debian 12+, Mint 21+, current Arch and openSUSE Tumbleweed.
* Arch and other distros: the `jaago` binary from the same build runs directly once
  `webkit2gtk-4.1`, `gtk3` and `libayatana-appindicator` are installed.
* **AppImage is not built here**: its packaging tool downloads from GitHub, which this build
  machine can't reach. `npm run desktop:linux` on any Linux machine builds it.
* Sound works on PipeWire, PulseAudio or bare ALSA. Tray icon needs a desktop with
  AppIndicator support (KDE, Cinnamon, XFCE; GNOME needs the AppIndicator extension, which
  Fedora and Ubuntu ship). Without a tray the app keeps a small window instead.

### 5b. macOS: what can and can't be done from here
* The macOS code paths are written and type-checked here (volume via `osascript`, keep-awake
  via `caffeinate`, optional `pmset` wake, menu-bar icon, login item).
* **The .dmg cannot be built here.** Apple's build tools only run on a Mac, and Apple's SDK
  licence only allows use on Apple hardware, so I won't cross-compile around it.
* To build: on any Mac with Xcode Command Line Tools, run `npm run desktop:mac` (one command,
  documented in `apps/desktop/README.md`). Or a free macOS runner on GitHub Actions, which
  needs the code pushed to GitHub (your yes).
* **Signing**: without an Apple Developer account ($99/year) the app is unsigned. It still
  runs: right-click → Open the first time. Signed and notarized builds need that account.
* Nothing macOS-specific is tested here; it needs a run on a real Mac.

## 6. iPhone (PWA) limits, stated plainly
* iOS does not let web apps run in the background or play sound when closed. A PWA alarm on
  iPhone is a **push notification with the normal notification sound**, not a looping loud alarm.
* Push needs iOS 16.4+ and the app added to the Home Screen.
* If the PWA is open in the foreground, it rings properly with the mission.
* For a real loud alarm on iPhone you need a native iOS app (App Store, Apple developer
  account) — out of scope until you decide to pay for that.

## 7. Wake links (friend wakes you) — anti-harassment design
* Only the **sleeper** creates a link. The link holder never needs an account.
* The sleeper sets: label, allowed window (e.g. 05:00–10:00 their time), what the holder may do
  (ring now / schedule a wake inside the window), max wakes per day, cooldown, expiry date,
  optional PIN, and whether the alarm uses a mission.
* Every use is logged with the name the holder typed, time and a hashed IP; the sleeper sees
  the log and gets a notice. The sleeper can revoke a link or pause all wakes instantly.
* Server-side rate limits per link and per IP; tokens are 128-bit random, stored hashed.
* A scheduled wake becomes a one-time alarm on the sleeper's devices right away, so it rings
  even if the network drops later. The holder can cancel their own pending wake.
* The sleeper can always dismiss; a link never disables snooze limits they chose to allow.

## 8. AI assistant access
* API keys (`jg_live_…`) with scopes `alarms:read`, `alarms:write`, `wake:ring`, `links:read`,
  revocable. Full reference in `docs/API.md`.
* REST: `/v1/alarms` CRUD and skip, `/v1/ring` (ring my devices now), public `/v1/w/:token`
  for link holders.
* MCP server (`packages/mcp`, one file, stdio): `list_alarms`, `upcoming_alarms`, `set_alarm`,
  `update_alarm`, `skip_next`, `delete_alarm`, `ring_now`, `list_sounds`. Creating wake links
  stays in the app on purpose: an assistant shouldn't hand out the power to wake you.

## 9. Security & privacy
scrypt password hashes; random session tokens stored as SHA-256; device pairing by 6-digit
code (5 min, 5 tries); CORS locked to the app origin; JSON body size limits; zod validation on
every input; IPs stored only as salted hashes; no analytics or third-party trackers.

## 10. Build, test, ship
* Tests: core unit tests (schedule, DST, missions, policy), server API tests (auth, sync,
  links, rate limits, AI keys, WebSocket delivery), Rust unit tests on the same schedule
  plan tests, web component build, MCP tool tests against a live test server.
* Artifacts built here: Windows NSIS installer, Linux RPM + DEB, PWA, server, MCP file.
  Built on your machine: Android APK (Google's Android build server is blocked here),
  macOS .dmg (needs a Mac), Linux AppImage (optional).
  iPhone stays a web app (PWA): no App Store publishing.
* Not done without Manan's yes: GitHub repo/push, public server deploy, store publishing,
  domain or hosting purchase.

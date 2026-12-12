# Jaago — product plan

"Jaago" (जागो, "wake up") is an alarm system that actually gets you out of bed, and that a
friend or an AI assistant can use to wake you, with your permission.

## 1. Research: Alarmy, feature by feature

Alarmy (Delight Room) is the most popular "mission" alarm. Every feature below was checked
against its public pages (sources at the end of this section). For each one: does it work
on each Jaago device, and how. "✓" = built and tested here, "◐" = built, needs a real-device
test, "✗" = not possible or not allowed, with the reason.

| Alarmy feature (verified) | Desktop (Win/Fedora) | Android | iPhone PWA | How Jaago does it / why not |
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
| Raise system volume while ringing | ✓ Win ◐ / ✓ Fedora ◐ | ◐ alarm stream | ✗ iOS forbids | Restored after dismissal |
| Sleep sounds (rain, waves, white noise, ASMR) | ✓ | ✓ | ✓ while open | Generated live in the browser engine (no files), with a fade-out timer |
| Snore & sleep recorder | ◐ mic | ◐ while app open | ◐ while open | Logs room loudness overnight and keeps short clips of loud moments, on the device only. We do not claim sleep depth: a microphone can't measure it honestly |
| Bedtime alarm / reminder | ✓ | ◐ | ◐ push | From the sleep-cycle calculator or a fixed time |
| Morning / night routines | ✓ | ◐ | ✓ | Your own checklist shown after the alarm, with streaks |
| Weather after waking (needs location) | ✓ | ◐ | ✓ | Morning briefing: weather from Open-Meteo for a city you pick (no GPS needed), next alarm, last night's sleep, your routine |
| Motivational quotes / backgrounds | ✓ | ◐ | ✓ | Our own written lines on the ring screen |
| "Prevent turn off" (Android Accessibility) | Hard mode ✓ | ✗ | ✗ | Desktop: can't quit while ringing, window stays on top, a killed app re-rings on restart. Android: not built — using Accessibility to block power-off is against Google Play policy |
| Prevent uninstall (Device Admin) | ✗ | ✗ | ✗ | Deliberately left out: it is malware-like behaviour and against Play policy |
| Auto-stop if ignored | ✓ 30 min | ◐ | — | Alarmy stops after 3 h; we stop after 30 min and log it as missed |
| Clock widget | tray shows next alarm ✓ | ✗ (not built in v1) | ✗ | |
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
                  │ Windows +   │   │ iPhone, any phone │  │ exact alarms, full-     │
                  │ Fedora      │   │ browser           │  │ screen ringing          │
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
  access to Windows audio/power APIs. Trade-off: the Linux build depends on WebKitGTK and
  the Windows build is cross-compiled with MinGW (tested in CI here, not on real Windows).
* SQLite instead of a hosted database: free, self-hostable, zero setup. Trade-off: a single
  server instance (fine for personal and small-group use).

## 3. Alarm model

`time` (HH:MM) in an IANA time zone, `repeat` weekdays (empty = once), optional `date`,
`sound`, `volume`, `rampSeconds`, `overrideSystemVolume`, `snooze {enabled, minutes, maxCount}`,
`mission {type, difficulty, rounds}`, `wakeCheck {enabled, afterMinutes}`, `skipDate`,
`devices` ("all" or device ids), `source` (me / ai / link). DST is handled by Luxon (TS)
and chrono-tz (Rust); both are checked against the same shared test vectors.

Sync: last-writer-wins on `updatedAt`, with tombstones for deletes, so offline edits merge.

## 4. Ringing rules
* Volume ramps from 20% to the alarm volume over `rampSeconds` (0 = full at once).
* "Override system volume": unmute and raise the system output to 100% while ringing,
  restore afterwards. Windows: Core Audio endpoint API. Linux: `wpctl`, falling back to `pactl`.
* Snooze: limited by `maxCount`; when used up, the snooze button disappears.
* Missions must be solved to dismiss: math (4 difficulty levels), typing a phrase exactly,
  memory (repeat a tile sequence), and an "awake check" puzzle. Solving pauses the sound
  for 30 s per step at most, then it rings again (so you can't solve "slowly" while asleep).
* Wake-up check: N minutes after dismissal, a prompt asks "Are you awake?"; no tap within
  60 s → the alarm rings again with its mission.
* Auto-stop safety: an alarm rings at most 30 minutes, then stops and logs "missed".

## 5. Keeping the laptop able to ring
| Situation | Windows | Fedora |
|---|---|---|
| App running, laptop awake | Rings | Rings |
| Idle sleep while an alarm is pending | Prevented (`SetThreadExecutionState`) | Prevented (`systemd-inhibit`) |
| Laptop asleep (lid closed / manual sleep) | Wake timer (`SetWaitableTimer` with resume). Needs "Allow wake timers" in the power plan; many Modern Standby laptops ignore it | Optional RTC wake (`/sys/class/rtc/rtc0/wakealarm`) after a one-time admin step; firmware-dependent |
| Lid closed | Windows lid action must be "Do nothing" | Optional lid-switch inhibitor (`systemd-inhibit --what=handle-lid-switch`) |
| Laptop shut down | Cannot ring | Cannot ring |
| Headphones plugged in | Rings in headphones | Rings in headphones |

What we cannot do, stated plainly: ring from a fully powered-off laptop, force speakers
when headphones are connected, or guarantee wake from Modern Standby.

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
* API keys (`jg_live_…`) with scopes `alarms:read`, `alarms:write`, `wake:ring`, revocable.
* REST: `/v1/alarms` CRUD, `/v1/ring` (ring my devices now), `/v1/links`, public
  `/v1/w/:token` for link holders. OpenAPI 3.1 spec in `docs/openapi.yaml`.
* MCP server (`packages/mcp`, stdio): `list_alarms`, `set_alarm`, `update_alarm`,
  `delete_alarm`, `skip_next`, `ring_now`, `wake_with_link`.

## 9. Security & privacy
scrypt password hashes; random session tokens stored as SHA-256; device pairing by 6-digit
code (5 min, 5 tries); CORS locked to the app origin; JSON body size limits; zod validation on
every input; IPs stored only as salted hashes; no analytics or third-party trackers.

## 10. Build, test, ship
* Tests: core unit tests (schedule, DST, missions, policy), server API tests (auth, sync,
  links, rate limits, AI keys, WebSocket delivery), Rust unit tests on the same schedule
  vectors, web component build, MCP tool tests against a live test server.
* Artifacts: Linux AppImage + RPM + DEB, Windows NSIS installer (+ portable exe),
  server Docker image, PWA, Android debug APK.
* Not done without Manan's yes: GitHub repo/push, public server deploy, store publishing,
  domain or hosting purchase.

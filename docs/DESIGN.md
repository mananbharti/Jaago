# Jaago — design decisions

Guidance came from the UI UX Pro Max skill's data (product, reasoning, UX-guideline and
typography tables, read as reference). Its "Fitness" and "Wellness" rows point in opposite
directions (energetic dark + orange vs calm pastels + no neon). An alarm app is both: calm at
night, forceful in the morning. So Jaago has two moods, and the switch between them is the
whole idea of the design.

## 1. Two moods: Night and Dawn

| | Night (everything except ringing) | Dawn (ringing, missions, briefing) |
|---|---|---|
| Purpose | You use it in bed, lights off, half asleep | You must wake up |
| Background | `#0E0F13` ink, slightly warm; never pure black (pure black + white text smears on OLED and feels harsh) | Sunrise gradient that brightens with the volume ramp |
| Accent | Ember amber `#F2A65A` — no blue accents at night, since blue light delays melatonin | Coral `#FF6A3D` → sun `#FFC15E` |
| Motion | Almost none. Fades of 160–220 ms; nothing bounces | Slow breathing glow behind the clock to show it is alive; mission feedback is instant |
| Contrast | Body text `#E9E4DA` on ink = 14:1; secondary `#A39E94` = 7:1 (readable with tired eyes) | White on coral at 4.6:1 minimum; the clock is huge |

## 2. Type
* **Bricolage Grotesque** (display, numerals): time is the hero of an alarm app. Its numerals
  are wide with a slight ink-trap character, so 07:30 reads at a glance from the pillow.
  Tabular figures everywhere time changes, so digits don't jitter.
* **Manrope** (UI text): rounded, friendly, very legible at 14–16 px; deliberately not Inter,
  the default of generated UIs.
* **JetBrains Mono**: only for codes (pairing codes, API keys).
* Bundled with the app (no Google Fonts call), so the app works offline and leaks nothing.

## 3. Layout and the psychology behind it
* **The hero is a sentence, not a number**: "You'll be up in 7 h 12 min — 4½ sleep cycles."
  Knowing exactly when you'll be woken lowers bedtime anxiety; the cycle count nudges toward
  a better bedtime without nagging.
* **Thumb zone**: on phones the add button, toggles and primary actions sit in the lower
  third. On desktop the editor opens as a right-hand panel so the list stays visible —
  you can compare alarms while editing.
* **Toggles on the right, time on the left**: the eye scans time first; the hand finds the
  switch where it expects it (platform convention).
* **Mission chips** use small drawn glyphs plus a word (never colour alone) so you know at
  a glance how hard tomorrow morning will be.
* **Snooze is quiet, the mission is loud**: on the ring screen the mission button is large and
  bright; snooze is a smaller outlined button with the count left ("Snooze · 2 left").
  Friction on snooze, not a trap: it is always reachable.
* **No dark patterns**: dismissal can never become impossible (fallback mission), the
  auto-stop exists, and wake links always show who woke you.
* **Destructive actions** (delete alarm, revoke link, delete account) ask once and can be
  undone for 5 seconds where possible.
* **Wake link page for friends** is deliberately plain and fast (one screen, one button,
  your name, done) — the friend is in a hurry and on a phone.

## 4. Details that should look deliberate
* 8-px spacing grid; corners 14 px on cards, 999 px on pills, 22 px on sheets.
* One elevation style: a 1 px hairline `rgba(255,255,255,0.06)` + a soft shadow. No glass blur.
* Icons: one stroke family (Lucide, 1.75 px), never emoji.
* Focus ring: 2 px ember outline, offset 2 px; every control reachable by keyboard.
* Touch targets ≥ 44 px. Body text ≥ 15 px on phones.
* `prefers-reduced-motion` turns off the breathing glow and slide transitions.
* Empty states say what to do next, in one line, with the one button that does it.
* Numbers that change (countdowns) update once a minute, not every second, at night.

## 5. Things we avoid (AI-slop list)
Purple-to-pink gradients · glassmorphism everywhere · emoji as icons · centred hero with
three feature cards · "✨" anything · generic stock illustrations · every card the same
size · motion on everything · grey text below 4.5:1.

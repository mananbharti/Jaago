# Jaago for laptops (Windows, Linux, macOS)

A small native app (Tauri) around the same screens as the web app. The alarm itself runs in
native code, so it rings even if the screen part is closed, and survives a restart.

## Install

| System | File | Notes |
|---|---|---|
| Windows 10/11 | `Jaago_1.0.0_x64-setup.exe` | Unsigned, so SmartScreen says "Windows protected your PC": More info → Run anyway |
| Fedora, RHEL, openSUSE | `Jaago-1.0.0-1.x86_64.rpm` | `sudo dnf install ./Jaago-1.0.0-1.x86_64.rpm` |
| Ubuntu, Debian, Mint, Pop!_OS | `Jaago_1.0.0_amd64.deb` | `sudo apt install ./Jaago_1.0.0_amd64.deb` |
| Arch and others | `jaago` binary | Install `webkit2gtk-4.1 gtk3 libayatana-appindicator`, then run it |
| macOS | build it on a Mac (below) | |

Linux builds need glibc 2.34+ (Fedora 35+, Ubuntu 22.04+, Debian 12+).

Jaago starts with your computer and sits in the tray. Closing the window hides it; quit from
the tray. Open **You → This device** in the app: it checks sound, volume, keeping awake and
waking from sleep, and fixes what it can with one press.

## What it does to make sure you wake up

* **Volume**: turns the system volume up while ringing and puts it back after
  (Windows audio API; Linux `wpctl`, `pactl` or `amixer`; macOS `osascript`).
* **Stays awake**: blocks idle sleep while an alarm is coming
  (Windows `SetThreadExecutionState`, Linux `systemd-inhibit`, macOS `caffeinate`).
* **Wakes from sleep** (optional): Windows wake timers; Linux RTC wake after a one-time
  admin step. macOS can't do this without your admin password each time, so it is off.
* **Hard mode** (optional): full screen, can't be closed, and a guard process reopens Jaago
  if it is killed while ringing.

It can't ring from a laptop that is shut down, and plugged-in headphones get the sound.

## Build

Needs Node 22+ and Rust (stable).

* **Linux**: install `webkit2gtk-4.1` dev headers (Fedora: `sudo dnf install webkit2gtk4.1-devel
  libayatana-appindicator-gtk3-devel alsa-lib-devel librsvg2-devel openssl-devel`), then
  `npm run desktop:linux` from the repo root. Builds .deb, .rpm and AppImage.
* **Windows** (cross-built from Linux): `rustup target add x86_64-pc-windows-gnu`, install
  `mingw-w64` and `nsis`, then `npm run desktop:windows`.
* **macOS**: on a Mac with Xcode Command Line Tools (`xcode-select --install`):
  `rustup target add aarch64-apple-darwin x86_64-apple-darwin`, then `npm run desktop:mac`.
  You get `Jaago.app` and a `.dmg` for both Apple chips and Intel. Without an Apple Developer
  account ($99 a year) it is unsigned: the first time, right-click → Open.

Output is in `src-tauri/target/<target>/release/bundle/`.

## Tests

`cargo test --lib` in `src-tauri` (ring engine and volume parsing).

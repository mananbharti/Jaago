# Jaago for Android

The web app's screens in a Capacitor shell, plus a native alarm engine written in Java
(`android/app/src/main/java/app/jaago/android`), so alarms ring with the app closed, the phone
locked or after a restart.

* **Ringing**: `AlarmManager.setAlarmClock` (exact, shown in the status bar, allowed in Doze)
  starts a foreground service that plays on the alarm stream, turns the alarm volume up and
  back, vibrates and opens the ring screen over the lock screen.
* **Friends and AI**: an optional live connection (no Google services needed) rings the
  phone when a friend uses your wake link or an assistant calls "ring now". Android requires
  a notification while it runs ("Wake links are on"); long-press it to hide it. Signing out
  turns the connection off.
* **After a restart, time-zone or clock change**: alarms are set again.
* Android 8 or newer.

## Build the APK

Google's Android build server isn't reachable from where this was written, so the APK is
built on your computer.

1. Install JDK 21 and Android Studio (or just the Android SDK command-line tools).
2. From the repo root: `npm install`, then `npm run android:apk`.
   For a test build: `npm run apk:debug -w @jaago/android`.
3. The APK is in `android/app/build/outputs/apk/`.

A release APK needs a signing key: Android Studio → Build → Generate Signed Bundle / APK, or
add your keystore to `android/app/build.gradle`. Keep that key safe; updates must use it.

## First run on the phone

Open **You → This device**. It checks and links straight to each setting:
notifications, alarms and reminders, full-screen alerts, battery (set Jaago to
"Unrestricted") and, on Xiaomi, Oppo, Vivo, Realme and some Samsung phones, autostart.

## Not tested yet

The Java code compiles against Android 16, but it hasn't run on a phone. Before trusting it,
test on your phone: an alarm with the screen off, one after a restart, one in battery saver,
and a wake link.

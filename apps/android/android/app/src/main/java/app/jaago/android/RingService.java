package app.jaago.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Plays the alarm. A foreground service so Android keeps it alive with the screen off and the app closed.
 * Alarm audio stream (rings in silent and vibrate mode), alarm volume forced up and restored after,
 * a square-law volume ramp, vibration, and a full-screen notification that opens the ring screen over the lock screen.
 */
public class RingService extends Service {
    static final String CHANNEL = "jaago_ring";
    static final int NOTIF_ID = 42;
    private static final String TAG = "JaagoRing";
    private static final String ACTION_START = "start", ACTION_QUIET = "quiet", ACTION_STOP = "stop";

    private MediaPlayer player;
    private Vibrator vibrator;
    private PowerManager.WakeLock wake;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Engine.ActiveRing current;
    private long rampStart;
    private boolean quiet;
    private int savedVolume = -1;

    static void start(Context c, Engine.ActiveRing a) {
        Intent i = new Intent(c, RingService.class).setAction(ACTION_START);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    static void quiet(Context c, boolean q) {
        send(c, new Intent(c, RingService.class).setAction(ACTION_QUIET).putExtra("quiet", q));
    }

    static void stop(Context c) {
        send(c, new Intent(c, RingService.class).setAction(ACTION_STOP));
    }

    /** The service is in the foreground whenever it matters; if it isn't running there's nothing to tell it. */
    private static void send(Context c, Intent i) {
        try {
            c.startService(i);
        } catch (IllegalStateException e) {
            Log.i(TAG, "Ring service not running; nothing to do");
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            finish();
            return START_NOT_STICKY;
        }
        if (ACTION_QUIET.equals(action)) {
            if (player == null) { stopSelf(); return START_NOT_STICKY; }
            boolean q = intent.getBooleanExtra("quiet", false);
            if (quiet && !q) rampStart = System.currentTimeMillis(); // sound comes back gently, then climbs
            quiet = q;
            applyVolume();
            if (!q) forceVolume();
            if (q) stopVibration(); else startVibration();
            return START_STICKY;
        }
        Engine.ActiveRing a = Engine.active(this);
        if (a == null) {
            // Restarted by the system with nothing to ring.
            goForeground(null);
            finish();
            return START_NOT_STICKY;
        }
        goForeground(a.ring);
        if (current != null && current.ring.key.equals(a.ring.key) && player != null) return START_STICKY;
        play(a);
        return START_STICKY; // if Android kills us mid-ring, it restarts us and the ring resumes
    }

    private void goForeground(Ring r) {
        Notification n = buildNotification(this, r);
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED);
        } else {
            startForeground(NOTIF_ID, n);
        }
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Ringing alarms", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Shows the alarm over your lock screen. Jaago plays its own sound.");
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    static Notification buildNotification(Context c, Ring r) {
        ensureChannel(c);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra("jaagoRing", true);
        PendingIntent pi = PendingIntent.getActivity(c, 3, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        String title = r == null ? "Jaago" : (r.title == null || r.title.isEmpty() ? "Wake up" : r.title);
        String text = r != null && r.from != null ? r.from + " is waking you" : "Open to turn it off";
        b.setSmallIcon(R.drawable.ic_stat_jaago)
                .setContentTitle(title)
                .setContentText(text)
                .setCategory(Notification.CATEGORY_ALARM)
                .setOngoing(true)
                .setAutoCancel(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(pi)
                .setFullScreenIntent(pi, true);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_MAX);
        return b.build();
    }

    private void play(Engine.ActiveRing a) {
        releasePlayer();
        current = a;
        quiet = a.quiet;
        rampStart = System.currentTimeMillis();
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (wake == null) {
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jaago:ring");
            wake.setReferenceCounted(false);
        }
        wake.acquire(Engine.MAX_RING_MS);
        if (a.ring.overrideSystemVolume) {
            savedVolume = a.savedAlarmVolume >= 0 ? (int) a.savedAlarmVolume : currentAlarmVolume();
            a.savedAlarmVolume = savedVolume;
            Engine.setActive(this, a);
            forceVolume();
        }
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            player.setDataSource(soundFile(a.ring.sound).getAbsolutePath());
            player.setLooping(true);
            player.prepare();
            player.start();
        } catch (Exception e) {
            Log.e(TAG, "Couldn't play " + a.ring.sound + ", falling back", e);
            try {
                releasePlayer();
                player = new MediaPlayer();
                player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
                player.setDataSource(soundFile("klaxon").getAbsolutePath());
                player.setLooping(true);
                player.prepare();
                player.start();
            } catch (Exception e2) {
                Log.e(TAG, "No sound at all", e2);
            }
        }
        applyVolume();
        if (!quiet) startVibration();
        handler.removeCallbacks(tick);
        handler.post(tick);
    }

    private final Runnable tick = new Runnable() {
        int n = 0;
        @Override public void run() {
            if (player == null || current == null) return;
            if (System.currentTimeMillis() - current.startedAt > Engine.MAX_RING_MS) {
                Engine.setActive(RingService.this, null);
                finish();
                return;
            }
            applyVolume();
            // Someone turned the alarm volume down: turn it back up every 5 seconds.
            if (++n % 10 == 0 && !quiet && current.ring.overrideSystemVolume) forceVolume();
            handler.postDelayed(this, 500);
        }
    };

    private void applyVolume() {
        if (player == null || current == null) return;
        float v;
        if (quiet) {
            v = 0f;
        } else {
            long ramp = current.ring.rampSeconds * 1000L;
            float f = ramp <= 0 ? 1f : Math.min(1f, (System.currentTimeMillis() - rampStart) / (float) ramp);
            float amp = (float) current.ring.volume * (0.2f + 0.8f * f);
            v = amp * amp; // perceived loudness is roughly amplitude squared
        }
        try { player.setVolume(v, v); } catch (IllegalStateException ignored) { }
    }

    private int currentAlarmVolume() {
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
        return am.getStreamVolume(AudioManager.STREAM_ALARM);
    }

    private void forceVolume() {
        try {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
        } catch (SecurityException e) {
            Log.w(TAG, "Can't change alarm volume (Do Not Disturb policy)", e);
        }
    }

    private void restoreVolume() {
        if (savedVolume < 0) return;
        try {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            am.setStreamVolume(AudioManager.STREAM_ALARM, savedVolume, 0);
        } catch (SecurityException ignored) { }
        savedVolume = -1;
    }

    private void startVibration() {
        if (current == null || !current.ring.vibrate) return;
        Vibrator v = vibrator();
        if (v == null || !v.hasVibrator()) return;
        long[] pattern = {0, 800, 400, 800, 400, 1200, 600};
        AudioAttributes aa = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(pattern, 1), aa);
        else v.vibrate(pattern, 1, aa);
    }

    private void stopVibration() {
        Vibrator v = vibrator();
        if (v != null) v.cancel();
    }

    private Vibrator vibrator() {
        if (vibrator != null) return vibrator;
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager vm = (VibratorManager) getSystemService(VIBRATOR_MANAGER_SERVICE);
            vibrator = vm == null ? null : vm.getDefaultVibrator();
        } else {
            vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        }
        return vibrator;
    }

    /** Built-in sounds ship in the web assets; copy once to a file MediaPlayer can open. Custom sounds live in files/sounds. */
    File soundFile(String id) throws Exception {
        if (id != null && id.startsWith("custom:")) {
            File f = new File(new File(getFilesDir(), "sounds"), safe(id.substring(7)));
            if (f.exists()) return f;
            id = "klaxon";
        }
        String name = safe(id == null ? "klaxon" : id);
        File out = new File(new File(getFilesDir(), "builtin"), name + ".mp3");
        if (out.exists() && out.length() > 0) return out;
        //noinspection ResultOfMethodCallIgnored
        out.getParentFile().mkdirs();
        String asset = "public/sounds/" + name + ".mp3";
        try (InputStream in = openAsset(asset); OutputStream os = new FileOutputStream(out)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
        }
        return out;
    }

    private InputStream openAsset(String path) throws Exception {
        try {
            return getAssets().open(path);
        } catch (Exception e) {
            AssetFileDescriptor fd = getAssets().openFd("public/sounds/klaxon.mp3");
            return fd.createInputStream();
        }
    }

    static String safe(String s) {
        StringBuilder b = new StringBuilder();
        for (char ch : s.toCharArray()) if (Character.isLetterOrDigit(ch) && ch < 128) b.append(ch);
        return b.length() == 0 ? "klaxon" : b.toString();
    }

    private void releasePlayer() {
        if (player != null) {
            try { player.stop(); } catch (IllegalStateException ignored) { }
            player.release();
            player = null;
        }
    }

    private void finish() {
        handler.removeCallbacks(tick);
        releasePlayer();
        stopVibration();
        restoreVolume();
        current = null;
        if (wake != null && wake.isHeld()) wake.release();
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(tick);
        releasePlayer();
        stopVibration();
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}

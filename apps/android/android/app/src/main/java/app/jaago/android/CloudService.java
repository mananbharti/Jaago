package app.jaago.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import org.json.JSONObject;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * Keeps one connection to the Jaago server open so a friend's wake link or an AI assistant can ring the phone
 * while the app is closed (there's no Google push here, on purpose: no Firebase account needed).
 * Shows a quiet, permanent notification, which Android requires for this.
 */
public class CloudService extends Service {
    private static final String TAG = "JaagoCloud";
    private static final String CHANNEL = "jaago_cloud";
    private static final int NOTIF_ID = 43;

    private OkHttpClient http;
    private WebSocket ws;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private long backoff = 2000;
    private boolean stopped;
    static volatile boolean connected;

    static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences("jaago_cloud", Context.MODE_PRIVATE);
    }

    static void configure(Context c, String server, String token) {
        prefs(c).edit().putString("server", server == null ? "" : server).putString("token", token).apply();
        if (token == null || server == null || server.isEmpty()) {
            c.stopService(new Intent(c, CloudService.class));
        } else {
            c.stopService(new Intent(c, CloudService.class));
            startIfSignedIn(c);
        }
    }

    static void startIfSignedIn(Context c) {
        SharedPreferences p = prefs(c);
        if (p.getString("token", null) == null || p.getString("server", "").isEmpty()) return;
        if (!p.getBoolean("enabled", true)) return;
        try {
            Intent i = new Intent(c, CloudService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception e) {
            Log.w(TAG, "Can't start the wake-link listener right now", e);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        http = new OkHttpClient.Builder().pingInterval(25, TimeUnit.SECONDS).retryOnConnectionFailure(true).build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = notification();
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(NOTIF_ID, n);
        stopped = false;
        if (ws == null) connect();
        return START_STICKY;
    }

    private Notification notification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Listening for wake links", NotificationManager.IMPORTANCE_MIN);
            ch.setDescription("Lets friends and your AI assistant ring this phone. You can hide this notification in settings; alarms still work.");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        PendingIntent pi = PendingIntent.getActivity(this, 4, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return b.setSmallIcon(R.drawable.ic_stat_jaago)
                .setContentTitle("Wake links are on")
                .setContentText("Friends can ring this phone with your link.")
                .setOngoing(true)
                .setContentIntent(pi)
                .build();
    }

    private void connect() {
        SharedPreferences p = prefs(this);
        String server = p.getString("server", "");
        String token = p.getString("token", null);
        if (token == null || server.isEmpty()) { stopSelf(); return; }
        String url = server.replaceFirst("^http", "ws").replaceAll("/+$", "") + "/v1/ws?token=" + android.net.Uri.encode(token);
        ws = http.newWebSocket(new Request.Builder().url(url).build(), new WebSocketListener() {
            @Override public void onOpen(WebSocket s, Response r) { connected = true; backoff = 2000; }
            @Override public void onMessage(WebSocket s, String text) { handle(text); }
            @Override public void onClosed(WebSocket s, int code, String reason) { dropped(code); }
            @Override public void onFailure(WebSocket s, Throwable t, Response r) { dropped(r == null ? 0 : r.code()); }
        });
    }

    private void dropped(int code) {
        connected = false;
        ws = null;
        if (stopped) return;
        if (code == 4001 || code == 401) {
            // Signed out elsewhere or the device was removed: stop trying until the app signs in again.
            prefs(this).edit().remove("token").apply();
            stopSelf();
            return;
        }
        handler.postDelayed(this::connect, backoff);
        backoff = Math.min(backoff * 2, 5 * 60_000L);
    }

    private void handle(String text) {
        try {
            JSONObject m = new JSONObject(text);
            String type = m.optString("type");
            if ("ring".equals(type)) {
                Ring r = new Ring();
                r.key = "ev:" + m.getString("eventId");
                r.eventId = m.getString("eventId");
                r.at = m.optLong("at", System.currentTimeMillis());
                r.title = m.optString("title", "Wake up!");
                r.sound = m.optString("sound", "klaxon");
                r.volume = 1.0;
                r.rampSeconds = 10;
                r.overrideSystemVolume = true;
                r.vibrate = true;
                r.from = m.optString("from", null);
                if (Engine.fired(this).has(r.key)) return;
                Engine.markFired(this, r.key, r.at);
                Engine.fire(this, r);
                send("{\"type\":\"status\",\"eventId\":" + JSONObject.quote(r.eventId) + ",\"status\":\"rung\"}");
            } else if ("ring.cancel".equals(type)) {
                Engine.stop(this, "ev:" + m.optString("eventId"));
            } else if ("alarm".equals(type)) {
                // A friend scheduled a wake for later. Plan it natively so it rings even if the app never opens.
                JSONObject a = m.getJSONObject("alarm");
                String id = a.getString("id");
                if (!id.startsWith("w_")) return; // the app's own sync handles everything else when it opens
                if (a.optBoolean("deleted") || !a.optBoolean("enabled", true) || a.isNull("date")) {
                    Engine.removeForAlarm(this, id);
                    return;
                }
                long at = LocalDate.parse(a.getString("date")).atTime(LocalTime.parse(a.getString("time")))
                        .atZone(ZoneId.of(a.getString("tz"))).toInstant().toEpochMilli();
                Ring r = new Ring();
                r.key = id + "@" + at; // same key format the app uses, so it never rings twice
                r.alarmId = id;
                r.eventId = id.substring(2);
                r.at = at;
                r.title = a.optString("label", "Wake up");
                r.sound = a.optString("sound", "klaxon");
                r.volume = a.optDouble("volume", 1.0);
                r.rampSeconds = a.optInt("rampSeconds", 10);
                r.overrideSystemVolume = a.optBoolean("overrideSystemVolume", true);
                r.vibrate = a.optBoolean("vibrate", true);
                Engine.upsert(this, r);
            }
        } catch (Exception e) {
            Log.w(TAG, "Bad message", e);
        }
    }

    private void send(String json) {
        WebSocket s = ws;
        if (s != null) s.send(json);
    }

    @Override
    public void onDestroy() {
        stopped = true;
        connected = false;
        handler.removeCallbacksAndMessages(null);
        if (ws != null) ws.close(1000, "bye");
        ws = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}

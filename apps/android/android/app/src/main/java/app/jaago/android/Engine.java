package app.jaago.android;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;

/**
 * The phone's alarm engine. Keeps the plan the app handed over, sets one exact AlarmManager alarm for the
 * soonest entry (setAlarmClock: exact, survives Doze, shows the alarm icon), and owns the single "ringing" slot.
 * Mirrors apps/desktop/src-tauri/src/engine.rs so both behave the same.
 */
public final class Engine {
    static final long LATE_MS = 10 * 60_000L;
    static final long MAX_RING_MS = 35 * 60_000L;
    private static final String PREFS = "jaago_engine";

    /** Set by the plugin while the app's web layer is alive; receives "ring" events. */
    public interface Listener { void onRing(Ring r); }
    private static volatile Listener listener;

    public static void setListener(Listener l) { listener = l; }

    private Engine() {}

    static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---------- stored state ----------

    static synchronized List<Ring> plan(Context c) {
        List<Ring> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs(c).getString("plan", "[]"));
            for (int i = 0; i < a.length(); i++) out.add(Ring.fromJson(a.getJSONObject(i)));
        } catch (JSONException ignored) { }
        return out;
    }

    static synchronized void setPlan(Context c, List<Ring> plan) {
        long now = System.currentTimeMillis();
        JSONArray a = new JSONArray();
        for (Ring r : plan) if (r.at > now - LATE_MS) a.put(r.toJson());
        prefs(c).edit().putString("plan", a.toString()).apply();
        schedule(c);
    }

    /** Add or replace one entry (a friend's scheduled wake that arrived while the app was closed). */
    static synchronized void upsert(Context c, Ring r) {
        List<Ring> p = plan(c);
        for (Iterator<Ring> it = p.iterator(); it.hasNext();) if (it.next().key.equals(r.key)) it.remove();
        p.add(r);
        setPlan(c, p);
    }

    static synchronized void removeForAlarm(Context c, String alarmId) {
        List<Ring> p = plan(c);
        boolean changed = false;
        for (Iterator<Ring> it = p.iterator(); it.hasNext();) {
            Ring r = it.next();
            if (alarmId.equals(r.alarmId)) { it.remove(); changed = true; }
        }
        if (changed) setPlan(c, p);
    }

    static synchronized JSONObject fired(Context c) {
        try { return new JSONObject(prefs(c).getString("fired", "{}")); } catch (JSONException e) { return new JSONObject(); }
    }

    static synchronized void markFired(Context c, String key, long at) {
        JSONObject f = fired(c);
        long now = System.currentTimeMillis();
        try {
            f.put(key, at);
            List<String> old = new ArrayList<>();
            for (Iterator<String> it = f.keys(); it.hasNext();) {
                String k = it.next();
                if (now - f.optLong(k, 0) > 2 * 86_400_000L) old.add(k);
            }
            for (String k : old) f.remove(k);
        } catch (JSONException ignored) { }
        prefs(c).edit().putString("fired", f.toString()).apply();
    }

    static synchronized ActiveRing active(Context c) {
        String s = prefs(c).getString("active", null);
        if (s == null) return null;
        try { return ActiveRing.fromJson(new JSONObject(s)); } catch (JSONException e) { return null; }
    }

    static synchronized void setActive(Context c, ActiveRing a) {
        SharedPreferences.Editor e = prefs(c).edit();
        if (a == null) e.remove("active"); else e.putString("active", a.toJson().toString());
        e.commit(); // commit, not apply: a kill right after must not lose the ringing state
    }

    static synchronized List<Ring> queue(Context c) {
        List<Ring> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs(c).getString("queue", "[]"));
            for (int i = 0; i < a.length(); i++) out.add(Ring.fromJson(a.getJSONObject(i)));
        } catch (JSONException ignored) { }
        return out;
    }

    static synchronized void setQueue(Context c, List<Ring> q) {
        JSONArray a = new JSONArray();
        for (Ring r : q) a.put(r.toJson());
        prefs(c).edit().putString("queue", a.toString()).apply();
    }

    // ---------- scheduling ----------

    /** Fire anything due now, then set one exact alarm for the soonest remaining entry. */
    static synchronized void schedule(Context c) {
        long now = System.currentTimeMillis();
        JSONObject f = fired(c);
        List<Ring> due = new ArrayList<>();
        Ring next = null;
        for (Ring r : plan(c)) {
            if (f.has(r.key)) continue;
            if (r.at <= now) {
                if (now - r.at <= LATE_MS) due.add(r); else markFired(c, r.key, now);
            } else if (next == null || r.at < next.at) {
                next = r;
            }
        }
        Collections.sort(due, (a, b) -> Long.compare(a.at, b.at));
        for (Ring r : due) {
            markFired(c, r.key, r.at);
            fire(c, r);
        }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent fireIntent = PendingIntent.getBroadcast(c, 1, new Intent(c, AlarmReceiver.class).setAction(AlarmReceiver.ACTION_FIRE),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (next == null) {
            am.cancel(fireIntent);
            return;
        }
        PendingIntent show = PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(next.at, show), fireIntent);
            } else {
                // Exact alarms not allowed (Android 12 without the permission): best effort, may be minutes late.
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.at, fireIntent);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.at, fireIntent);
        }
    }

    // ---------- ringing ----------

    static void fire(Context c, Ring r) {
        ActiveRing a = active(c);
        if (r.key.startsWith("snooze:")) {
            // The snooze is over: sound back on, even if the app's web layer is asleep.
            if (a != null && a.ring.key.equals(r.key.substring(7))) {
                quiet(c, false);
                emit(r);
            }
            return;
        }
        if (a != null && System.currentTimeMillis() - a.startedAt < MAX_RING_MS) {
            if (!a.ring.key.equals(r.key)) {
                List<Ring> q = queue(c);
                boolean has = false;
                for (Ring x : q) if (x.key.equals(r.key)) has = true;
                if (!has) { q.add(r); setQueue(c, q); }
            }
        } else {
            begin(c, r);
        }
        emit(r);
    }

    /** The web layer started a ring itself (a friend's wake while open, a wake check, a restored ring). */
    static void startFromApp(Context c, Ring r) {
        markFired(c, r.key, r.at);
        ActiveRing a = active(c);
        if (a != null && a.ring.key.equals(r.key)) return;
        if (a != null && System.currentTimeMillis() - a.startedAt < MAX_RING_MS) {
            List<Ring> q = queue(c);
            q.add(r);
            setQueue(c, q);
            emit(a.ring);
            return;
        }
        begin(c, r);
    }

    static void begin(Context c, Ring r) {
        ActiveRing a = new ActiveRing(r, false, System.currentTimeMillis());
        setActive(c, a);
        RingService.start(c, a);
    }

    static void quiet(Context c, boolean q) {
        ActiveRing a = active(c);
        if (a == null) return;
        a.quiet = q;
        setActive(c, a);
        RingService.quiet(c, q);
    }

    static boolean stops(String activeKey, String key) {
        return key.equals(activeKey) || key.equals("snooze:" + activeKey);
    }

    static void stop(Context c, String key) {
        ActiveRing a = active(c);
        if (a == null || !stops(a.ring.key, key)) {
            List<Ring> q = queue(c);
            for (Iterator<Ring> it = q.iterator(); it.hasNext();) if (it.next().key.equals(key)) it.remove();
            setQueue(c, q);
            if (a != null && !key.startsWith("snooze:")) emit(a.ring);
            return;
        }
        setActive(c, null);
        RingService.stop(c);
        List<Ring> q = queue(c);
        if (!q.isEmpty()) {
            Ring next = q.remove(0);
            setQueue(c, q);
            begin(c, next);
            emit(next);
        }
        Strict.enforce(c);
        NextAlarmWidget.refresh(c);
    }

    /** After a reboot or a crash: bring back a ring that was still going, or clear a stale one. */
    static void restore(Context c) {
        ActiveRing a = active(c);
        if (a == null) return;
        if (System.currentTimeMillis() - a.startedAt > MAX_RING_MS) {
            setActive(c, null);
            RingService.stop(c);
            return;
        }
        RingService.start(c, a);
    }

    static void emit(Ring r) {
        Listener l = listener;
        if (l != null) l.onRing(r);
    }

    /** The ringing slot, persisted so a crash or reboot can't silence an alarm. */
    public static final class ActiveRing {
        public final Ring ring;
        public boolean quiet;
        public final long startedAt;
        public float savedAlarmVolume = -1;

        ActiveRing(Ring ring, boolean quiet, long startedAt) {
            this.ring = ring;
            this.quiet = quiet;
            this.startedAt = startedAt;
        }

        JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("ring", ring.toJson());
                o.put("quiet", quiet);
                o.put("startedAt", startedAt);
                o.put("savedAlarmVolume", (double) savedAlarmVolume);
            } catch (JSONException ignored) { }
            return o;
        }

        static ActiveRing fromJson(JSONObject o) throws JSONException {
            ActiveRing a = new ActiveRing(Ring.fromJson(o.getJSONObject("ring")), o.optBoolean("quiet"), o.optLong("startedAt"));
            a.savedAlarmVolume = (float) o.optDouble("savedAlarmVolume", -1);
            return a;
        }
    }
}

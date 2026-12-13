package app.jaago.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.text.format.DateFormat;

import org.json.JSONObject;

import java.util.Date;

/**
 * Strict mode: while it is on, Android won't uninstall Jaago until its device admin is switched off,
 * which takes several deliberate steps in Settings. It turns itself off as soon as no alarm is left to guard,
 * and it can't be switched off from inside Jaago while an alarm is ringing or due within the guard window.
 */
public final class Strict {
    /** Inside Jaago, the off switch locks this long before an alarm, and while it rings. */
    static final long GUARD_MS = 60 * 60_000L;
    private static final String INFO_CHANNEL = "jaago_info";

    private Strict() { }

    static ComponentName admin(Context c) { return new ComponentName(c, StrictAdmin.class); }

    static DevicePolicyManager dpm(Context c) { return (DevicePolicyManager) c.getSystemService(Context.DEVICE_POLICY_SERVICE); }

    static boolean active(Context c) {
        DevicePolicyManager d = dpm(c);
        return d != null && d.isAdminActive(admin(c));
    }

    static void setWanted(Context c, boolean on) { Engine.prefs(c).edit().putBoolean("strictWanted", on).apply(); }

    /** The soonest alarm still to ring, from the native plan, or the one ringing now. */
    static Ring nextRing(Context c) {
        Engine.ActiveRing a = Engine.active(c);
        if (a != null) return a.ring;
        long now = System.currentTimeMillis();
        JSONObject fired = Engine.fired(c);
        Ring next = null;
        for (Ring r : Engine.plan(c)) {
            if (fired.has(r.key) || r.at <= now) continue;
            if (next == null || r.at < next.at) next = r;
        }
        if (next == null && !Engine.queue(c).isEmpty()) return Engine.queue(c).get(0);
        return next;
    }

    static boolean hasUpcoming(Context c) { return nextRing(c) != null; }

    /** True while the in-app off switch is locked: an alarm is ringing, queued, or due within the guard window. */
    static boolean guarded(Context c) {
        if (Engine.active(c) != null || !Engine.queue(c).isEmpty()) return true;
        Ring n = nextRing(c);
        return n != null && n.at - System.currentTimeMillis() <= GUARD_MS;
    }

    static String describe(Context c, long at) {
        String time = DateFormat.getTimeFormat(c).format(new Date(at));
        long days = (at - System.currentTimeMillis()) / 86_400_000L;
        return days >= 1 ? time + ", " + DateFormat.format("EEE d MMM", at) : time;
    }

    /** Switch strict mode off by itself once nothing is left to guard. Call after any plan change or stopped ring. */
    static void enforce(Context c) {
        if (!active(c) || hasUpcoming(c)) return;
        try {
            dpm(c).removeActiveAdmin(admin(c));
        } catch (SecurityException ignored) {
            return;
        }
        setWanted(c, false);
        notifyOff(c);
    }

    /** From the app's own switch. Returns null when done, or why it can't be done now. */
    static String turnOff(Context c) {
        if (!active(c)) return null;
        if (guarded(c)) return "Strict mode can't be switched off within an hour of an alarm or while one rings. Try again after it's done.";
        dpm(c).removeActiveAdmin(admin(c));
        setWanted(c, false);
        return null;
    }

    private static void notifyOff(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(INFO_CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(INFO_CHANNEL, "Updates from Jaago", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Quiet notes, like strict mode switching itself off.");
            nm.createNotificationChannel(ch);
        }
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, INFO_CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_jaago)
                .setContentTitle("Strict mode is off")
                .setContentText("No alarms are left, so Jaago can be uninstalled normally again.")
                .setAutoCancel(true);
        try {
            nm.notify(4100, b.build());
        } catch (SecurityException ignored) {
            // Notifications not allowed: the app shows the state next time it opens.
        }
    }
}

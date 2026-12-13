package app.jaago.android;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;

/** The bridge between the web app (packages/web/src/platform/android.ts) and the native engine. */
@CapacitorPlugin(name = "JaagoAlarm")
public class JaagoAlarmPlugin extends Plugin {

    @Override
    public void load() {
        Engine.setListener(r -> notifyListeners("ring", js(r.toJson()), true));
        RingService.ensureChannel(getContext());
        Engine.schedule(getContext());
    }

    /** JSONObject to the bridge's JSObject; the ring JSON is ours, so a failure here is a bug, not user input. */
    private static JSObject js(JSONObject o) {
        try {
            return JSObject.fromJSONObject(o);
        } catch (JSONException e) {
            throw new IllegalStateException("bad ring json", e);
        }
    }

    @Override
    protected void handleOnDestroy() {
        Engine.setListener(null);
    }

    @PluginMethod
    public void setPlan(PluginCall call) {
        JSArray arr = call.getArray("plan", new JSArray());
        List<Ring> plan = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null) plan.add(Ring.fromJson(o));
        }
        Engine.setPlan(getContext(), plan);
        Strict.enforce(getContext());
        NextAlarmWidget.refresh(getContext());
        call.resolve();
    }

    // ---------- strict mode ----------

    @PluginMethod
    public void strictStatus(PluginCall call) {
        Context c = getContext();
        JSObject res = new JSObject();
        boolean on = Strict.active(c);
        Ring next = Strict.nextRing(c);
        res.put("available", true);
        res.put("on", on);
        res.put("locked", on && Strict.guarded(c));
        res.put("hasUpcoming", next != null);
        res.put("nextAt", next == null ? null : next.at);
        call.resolve(res);
    }

    /** Opens Android's own consent screen. The result arrives when the app resumes; the web side re-reads strictStatus. */
    @PluginMethod
    public void strictOn(PluginCall call) {
        Context c = getContext();
        if (Strict.active(c)) { call.resolve(); return; }
        if (!Strict.hasUpcoming(c)) { call.reject("Set an alarm first. Strict mode only runs while an alarm is coming up."); return; }
        Intent i = new Intent(android.app.admin.DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
                .putExtra(android.app.admin.DevicePolicyManager.EXTRA_DEVICE_ADMIN, Strict.admin(c))
                .putExtra(android.app.admin.DevicePolicyManager.EXTRA_ADD_EXPLANATION,
                        "While an alarm is coming up, Jaago can't be uninstalled until you switch this off in Settings. It reads and changes nothing, and switches itself off when no alarms are left.");
        try {
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("This phone doesn't offer that setting to apps.");
        }
    }

    @PluginMethod
    public void strictOff(PluginCall call) {
        String why = Strict.turnOff(getContext());
        if (why != null) call.reject(why); else call.resolve();
    }

    @PluginMethod
    public void ringStart(PluginCall call) {
        JSObject o = call.getObject("ring");
        if (o == null) { call.reject("ring is required"); return; }
        Engine.startFromApp(getContext(), Ring.fromJson(o));
        call.resolve();
    }

    @PluginMethod
    public void ringQuiet(PluginCall call) {
        Engine.quiet(getContext(), Boolean.TRUE.equals(call.getBoolean("quiet", false)));
        call.resolve();
    }

    @PluginMethod
    public void ringStop(PluginCall call) {
        String key = call.getString("key");
        if (key == null) { call.reject("key is required"); return; }
        Engine.stop(getContext(), key);
        call.resolve();
    }

    @PluginMethod
    public void activeRing(PluginCall call) {
        Engine.ActiveRing a = Engine.active(getContext());
        JSObject res = new JSObject();
        if (a != null && System.currentTimeMillis() - a.startedAt < Engine.MAX_RING_MS) {
            res.put("ring", js(a.ring.toJson()));
        } else {
            res.put("ring", JSONObject.NULL);
        }
        call.resolve(res);
    }

    @PluginMethod
    public void storeSound(PluginCall call) {
        String id = call.getString("id");
        String b64 = call.getString("base64");
        if (id == null || b64 == null) { call.reject("id and base64 are required"); return; }
        try {
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            if (data.length == 0 || data.length > 15 * 1024 * 1024) { call.reject("That sound file can't be used (empty or over 15 MB)."); return; }
            File dir = new File(getContext().getFilesDir(), "sounds");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            String name = RingService.safe(id.startsWith("custom:") ? id.substring(7) : id);
            try (FileOutputStream out = new FileOutputStream(new File(dir, name))) { out.write(data); }
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't save the sound: " + e.getMessage());
        }
    }

    @PluginMethod
    public void setCloud(PluginCall call) {
        CloudService.configure(getContext(), call.getString("server", ""), call.getString("token", null));
        call.resolve();
    }

    // ---------- "Will my alarm actually ring?" ----------

    private static JSObject check(String id, String title, boolean ok, String detail, String fix) {
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("title", title);
        o.put("ok", ok);
        o.put("detail", detail);
        if (fix != null) o.put("fix", fix);
        return o;
    }

    @PluginMethod
    public void checks(PluginCall call) {
        Context c = getContext();
        JSONArray list = new JSONArray();
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);

        boolean notif = nm.areNotificationsEnabled();
        list.put(check("notifications", "Notifications", notif,
                notif ? "Alarms can show over your lock screen." : "Without notifications, a ringing alarm can't open its screen.",
                notif ? null : "Allow"));

        boolean exact = Build.VERSION.SDK_INT < 31 || ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).canScheduleExactAlarms();
        list.put(check("exact", "Exact alarms", exact,
                exact ? "Alarms ring on the minute, even in battery saver." : "Android may delay alarms by several minutes. Allow alarms and reminders.",
                exact ? null : "Allow"));

        boolean fsi = Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent();
        list.put(check("fullscreen", "Full-screen alarm", fsi,
                fsi ? "The ring screen opens over your lock screen." : "Alarms would only show as a notification. Allow full-screen alerts.",
                fsi ? null : "Allow"));

        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        boolean battery = pm.isIgnoringBatteryOptimizations(c.getPackageName());
        String maker = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase();
        boolean strictMaker = maker.contains("xiaomi") || maker.contains("oppo") || maker.contains("vivo") || maker.contains("realme")
                || maker.contains("oneplus") || maker.contains("huawei") || maker.contains("honor") || maker.contains("samsung");
        list.put(check("battery", "Battery optimisation", battery,
                battery ? (strictMaker ? "Allowed. On " + Build.MANUFACTURER + " phones also turn on Autostart for Jaago in the phone's own settings." : "Jaago can run in the background.")
                        : "Your phone may stop Jaago in the background, which can break friends' wake links. Allow it to run.",
                battery ? null : "Allow"));

        AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        int vol = am.getStreamVolume(AudioManager.STREAM_ALARM);
        list.put(check("volume", "Alarm volume", true,
                vol == 0 ? "Alarm volume is at zero now; Jaago turns it up while ringing." : "Jaago turns the alarm volume up while ringing, then puts it back.", null));

        boolean signedIn = CloudService.prefs(c).getString("token", null) != null;
        if (signedIn) {
            list.put(check("cloud", "Wake links", CloudService.connected,
                    CloudService.connected ? "Connected. Friends and your assistant can ring this phone." : "Not connected right now. It retries on its own when you're online.", null));
        }
        JSObject res = new JSObject();
        res.put("checks", list);
        call.resolve(res);
    }

    @PluginMethod
    public void fixCheck(PluginCall call) {
        String id = call.getString("id", "");
        Activity act = getActivity();
        Context c = getContext();
        Uri pkg = Uri.parse("package:" + c.getPackageName());
        try {
            switch (id) {
                case "notifications":
                    if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        act.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7001);
                    } else {
                        act.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()));
                    }
                    break;
                case "exact":
                    if (Build.VERSION.SDK_INT >= 31) act.startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg));
                    break;
                case "fullscreen":
                    if (Build.VERSION.SDK_INT >= 34) act.startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg));
                    break;
                case "battery":
                    act.startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg));
                    break;
                default:
                    call.reject("Nothing to fix here.");
                    return;
            }
            call.resolve();
        } catch (Exception e) {
            // Some phones hide these screens; fall back to the app's own settings page.
            try {
                act.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg));
                call.resolve();
            } catch (Exception e2) {
                call.reject("Open Settings > Apps > Jaago and allow it there.");
            }
        }
    }
}

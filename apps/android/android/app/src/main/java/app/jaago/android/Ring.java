package app.jaago.android;

import org.json.JSONException;
import org.json.JSONObject;

/** One planned or active ring. Same shape as NativeRing in packages/web/src/platform/types.ts. */
public final class Ring {
    public String key;
    public String alarmId;
    public String eventId;
    public long at;
    public String title;
    public String sound;
    public double volume;
    public int rampSeconds;
    public boolean overrideSystemVolume;
    public boolean vibrate;
    public String from;

    public static Ring fromJson(JSONObject o) {
        Ring r = new Ring();
        r.key = o.optString("key", "");
        r.alarmId = o.isNull("alarmId") ? null : o.optString("alarmId", null);
        r.eventId = o.isNull("eventId") ? null : o.optString("eventId", null);
        r.at = o.optLong("at", System.currentTimeMillis());
        r.title = o.optString("title", "Wake up");
        r.sound = o.optString("sound", "klaxon");
        r.volume = Math.max(0.05, Math.min(1.0, o.optDouble("volume", 1.0)));
        r.rampSeconds = Math.max(0, Math.min(300, o.optInt("rampSeconds", 20)));
        r.overrideSystemVolume = o.optBoolean("overrideSystemVolume", true);
        r.vibrate = o.optBoolean("vibrate", true);
        r.from = o.isNull("from") ? null : o.optString("from", null);
        return r;
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("key", key);
            o.put("alarmId", alarmId == null ? JSONObject.NULL : alarmId);
            o.put("eventId", eventId == null ? JSONObject.NULL : eventId);
            o.put("at", at);
            o.put("title", title);
            o.put("sound", sound);
            o.put("volume", volume);
            o.put("rampSeconds", rampSeconds);
            o.put("overrideSystemVolume", overrideSystemVolume);
            o.put("vibrate", vibrate);
            o.put("from", from == null ? JSONObject.NULL : from);
        } catch (JSONException ignored) {
            // put() only throws for NaN/Infinity, which volume can't be after clamping.
        }
        return o;
    }

    public Ring copyWithKey(String newKey) {
        Ring r = fromJson(toJson());
        r.key = newKey;
        return r;
    }
}

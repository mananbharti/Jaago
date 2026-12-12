package app.jaago.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** AlarmManager calls this at the planned time. Fires what's due and sets the next alarm. */
public class AlarmReceiver extends BroadcastReceiver {
    public static final String ACTION_FIRE = "app.jaago.android.FIRE";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!ACTION_FIRE.equals(intent.getAction())) return;
        Engine.schedule(context);
    }
}

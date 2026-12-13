package app.jaago.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Alarms set with AlarmManager are wiped by a reboot, an app update or a clock change: set them again. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent.getAction();
        if (a == null) return;
        switch (a) {
            case Intent.ACTION_BOOT_COMPLETED:
            case Intent.ACTION_MY_PACKAGE_REPLACED:
            case Intent.ACTION_TIME_CHANGED:
            case Intent.ACTION_TIMEZONE_CHANGED:
            case "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED":
                Engine.restore(context);
                Engine.schedule(context);
                Strict.enforce(context);
                NextAlarmWidget.refresh(context);
                CloudService.startIfSignedIn(context);
                break;
            default:
                break;
        }
    }
}

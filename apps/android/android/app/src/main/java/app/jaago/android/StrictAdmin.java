package app.jaago.android;

import android.app.admin.DeviceAdminReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Strict mode's device admin. It asks for no policies at all: being an active admin is only what makes
 * Android refuse to uninstall Jaago until the admin is switched off first. It can't read or change anything.
 */
public class StrictAdmin extends DeviceAdminReceiver {

    @Override
    public CharSequence onDisableRequested(Context context, Intent intent) {
        Ring next = Strict.nextRing(context);
        String when = next == null ? "" : " for " + Strict.describe(context, next.at);
        return "Strict mode is guarding your alarm" + when + ". If you switch it off, Jaago can be uninstalled and the alarm may not ring.";
    }

    @Override
    public void onDisabled(Context context, Intent intent) {
        Strict.setWanted(context, false);
    }

    @Override
    public void onEnabled(Context context, Intent intent) {
        Strict.setWanted(context, true);
        // Turned on with nothing to guard: switch straight back off so it never lingers.
        Strict.enforce(context);
    }
}

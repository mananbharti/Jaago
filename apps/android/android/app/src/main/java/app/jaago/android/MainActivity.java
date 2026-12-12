package app.jaago.android;

import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(JaagoAlarmPlugin.class);
        super.onCreate(savedInstanceState);
        // Ask once for notifications (needed for the ring screen) on Android 13+.
        if (android.os.Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 7000);
        }
        Engine.restore(this);
        CloudService.startIfSignedIn(this);
        updateLockScreen();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        updateLockScreen();
    }

    @Override
    public void onResume() {
        super.onResume();
        updateLockScreen();
    }

    /** While an alarm rings, show over the lock screen and turn the screen on; otherwise behave normally. */
    private void updateLockScreen() {
        boolean ringing = Engine.active(this) != null;
        setShowWhenLocked(ringing);
        setTurnScreenOn(ringing);
        if (ringing) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
}

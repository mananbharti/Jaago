package app.jaago.android;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.text.format.DateFormat;
import android.text.format.DateUtils;
import android.widget.RemoteViews;

import java.util.Date;

/** Home-screen widget: the next alarm's time, its name and day. Tapping it opens Jaago. */
public class NextAlarmWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids);
    }

    /** Redraw every placed widget. Cheap; called whenever the alarm plan changes or a ring stops. */
    static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        int[] ids = m.getAppWidgetIds(new ComponentName(c, NextAlarmWidget.class));
        if (ids != null && ids.length > 0) render(c, m, ids);
    }

    private static void render(Context c, AppWidgetManager m, int[] ids) {
        Ring next = Strict.nextRing(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_next);
        if (next == null) {
            v.setTextViewText(R.id.widget_time, "--:--");
            v.setTextViewText(R.id.widget_label, "No alarms set");
        } else {
            v.setTextViewText(R.id.widget_time, DateFormat.getTimeFormat(c).format(new Date(next.at)));
            String day = DateUtils.isToday(next.at) ? "Today"
                    : DateUtils.isToday(next.at - DateUtils.DAY_IN_MILLIS) ? "Tomorrow"
                    : DateFormat.format("EEE d MMM", next.at).toString();
            String title = next.title == null || next.title.isEmpty() || next.title.equals("Wake up") ? "Alarm" : next.title;
            v.setTextViewText(R.id.widget_label, title + " · " + day);
        }
        PendingIntent open = PendingIntent.getActivity(c, 5, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.widget_root, open);
        m.updateAppWidget(ids, v);
    }
}

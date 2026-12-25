package app.ritm.habits;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import java.time.*;
import java.time.temporal.ChronoUnit;
import org.json.*;

public final class ReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL = "habit_reminders";
    private static final String ALARMS = "habit_fullscreen_alarms";
    private static final String MARKS = "habit_marks";
    private static final String FIRE = "app.ritm.habits.REMIND";

    static void channel(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(CHANNEL, "Напоминания о привычках", NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(
            new NotificationChannel(MARKS, "Напоминания отметиться", NotificationManager.IMPORTANCE_DEFAULT));
        NotificationChannel alarms = new NotificationChannel(ALARMS, "Будильники привычек", NotificationManager.IMPORTANCE_HIGH);
        alarms.setSound(null, null);
        alarms.enableVibration(true);
        manager.createNotificationChannel(alarms);
    }

    static void replace(Context context, String json) {
        JSONArray fresh = parse(json);
        if (fresh == null) return;
        if (json.equals(context.getSharedPreferences(CHANNEL, 0).getString("habits", ""))) return;
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        JSONArray old = stored(context);
        for (int i = 0; i < old.length(); i++) {
            JSONObject habit = old.optJSONObject(i);
            if (habit == null) continue;
            PendingIntent pending = pending(context, habit.optString("id"), PendingIntent.FLAG_NO_CREATE, "");
            if (pending != null) { alarms.cancel(pending); pending.cancel(); }
        }
        context.getSharedPreferences(CHANNEL, 0).edit().putString("habits", json).apply();
        scheduleAll(context, fresh);
    }

    private static JSONArray parse(String json) {
        try { return new JSONArray(json); } catch (JSONException error) { return null; }
    }

    private static JSONArray stored(Context context) {
        JSONArray result = parse(context.getSharedPreferences(CHANNEL, 0).getString("habits", "[]"));
        return result == null ? new JSONArray() : result;
    }

    private static PendingIntent pending(Context context, String id, int flag, String day) {
        Intent intent = new Intent(context, ReminderReceiver.class).setAction(FIRE)
            .setData(Uri.fromParts("ritm", id, null)).putExtra("day", day);
        return PendingIntent.getBroadcast(context, 0, intent, flag | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void scheduleAll(Context context, JSONArray habits) {
        for (int i = 0; i < habits.length(); i++) schedule(context, habits.optJSONObject(i));
    }

    private static boolean done(JSONObject habit, String date) {
        JSONObject days = habit.optJSONObject("days");
        JSONObject entry = days == null ? null : days.optJSONObject(date);
        return entry != null && entry.optBoolean("done");
    }

    private static void schedule(Context context, JSONObject habit) {
        if (habit == null || habit.optString("time").isEmpty()) return;
        try {
            ZonedDateTime now = ZonedDateTime.now();
            LocalDate start = LocalDate.parse(habit.getString("start"));
            LocalDate candidate = now.toLocalDate().isBefore(start) ? start : now.toLocalDate();
            LocalTime time = LocalTime.parse(habit.getString("time"));
            int interval = Math.max(1, habit.getInt("interval"));
            long elapsed = ChronoUnit.DAYS.between(start, candidate);
            candidate = candidate.plusDays((interval - elapsed % interval) % interval);
            while (!candidate.atTime(time).atZone(now.getZone()).isAfter(now) || done(habit, candidate.toString())) {
                candidate = candidate.plusDays(interval);
            }
            String end = habit.optString("end");
            if (!end.isEmpty() && candidate.isAfter(LocalDate.parse(end))) return;
            long when = candidate.atTime(time).atZone(now.getZone()).toInstant().toEpochMilli();
            AlarmManager manager = context.getSystemService(AlarmManager.class);
            PendingIntent delivery = pending(context, habit.getString("id"), PendingIntent.FLAG_UPDATE_CURRENT, candidate.toString());
            if (habit.optBoolean("alarm") && (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms())) {
                try { manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, delivery); return; }
                catch (SecurityException ignored) { /* Access can change while scheduling. */ }
            }
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, delivery);
        } catch (JSONException | DateTimeException ignored) {
            // A malformed record cannot prevent other reminders from being scheduled.
        }
    }

    @Override public void onReceive(Context context, Intent intent) {
        JSONArray habits = stored(context);
        if (!FIRE.equals(intent.getAction())) { scheduleAll(context, habits); return; }
        if (intent.getData() == null) return;
        String id = intent.getData().getSchemeSpecificPart();
        String today = LocalDate.now().toString();
        for (int i = 0; i < habits.length(); i++) {
            JSONObject habit = habits.optJSONObject(i);
            if (habit == null || !id.equals(habit.optString("id"))) continue;
            if (today.equals(intent.getStringExtra("day")) && !done(habit, today)) {
                boolean alarm = habit.optBoolean("alarm");
                boolean mark = "mark".equals(habit.optString("kind"));
                String title = habit.optString("title");
                Intent screen = new Intent(context, AlarmActivity.class).setData(Uri.fromParts("ritm-alarm", id, null))
                    .putExtra("habitId", id).putExtra("title", title).putExtra("time", habit.optString("time"))
                    .putExtra("color", habit.optString("color"));
                if (alarm && MainActivity.showAlarm(screen)) { schedule(context, habit); return; }
                channel(context);
                NotificationManager manager = context.getSystemService(NotificationManager.class);
                if (manager.areNotificationsEnabled()) {
                    PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
                    Notification.Builder notification = new Notification.Builder(context, alarm ? ALARMS : mark ? MARKS : CHANNEL)
                        .setSmallIcon(android.R.drawable.ic_menu_my_calendar).setContentTitle(mark ? "Пора отметить привычку" : "Время для привычки")
                        .setContentText(title).setContentIntent(open).setAutoCancel(true);
                    if (alarm) {
                        PendingIntent show = PendingIntent.getActivity(context, 0, screen,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                        notification.setCategory(Notification.CATEGORY_ALARM).setContentIntent(show).setFullScreenIntent(show, true);
                    }
                    manager.notify(id, 1, notification.build());
                }
            }
            schedule(context, habit);
            return;
        }
    }
}

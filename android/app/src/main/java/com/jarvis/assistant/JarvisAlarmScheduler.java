package com.jarvis.assistant;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

public final class JarvisAlarmScheduler {

    private static final String PREFS_NAME = "jarvis_alarms_prefs";
    private static final String KEY_ALARMS = "alarms_json";

    private JarvisAlarmScheduler() {}

    public static boolean canScheduleExact(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    public static long computeNextTriggerMillis(int hour, int minute, String daysLabel) {
        Calendar now = Calendar.getInstance();
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= now.getTimeInMillis()) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
        }
        if ("Weekdays".equalsIgnoreCase(daysLabel)) {
            while (cal.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY
                || cal.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY) {
                cal.add(Calendar.DAY_OF_YEAR, 1);
            }
        }
        return cal.getTimeInMillis();
    }

    public static boolean scheduleAlarm(
        Context context,
        String id,
        String label,
        int hour,
        int minute,
        String daysLabel
    ) {
        if (id == null || id.trim().isEmpty()) return false;
        saveAlarmToPrefs(context, id, label, hour, minute, daysLabel, true);
        return scheduleAlarmInternal(context, id, label, hour, minute, daysLabel);
    }

    private static boolean scheduleAlarmInternal(
        Context context,
        String id,
        String label,
        int hour,
        int minute,
        String daysLabel
    ) {
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return false;

            long triggerAt = computeNextTriggerMillis(hour, minute, daysLabel);
            Intent intent = new Intent(context, JarvisAlarmReceiver.class);
            intent.setAction("com.jarvis.assistant.ACTION_ALARM_TRIGGER");
            intent.putExtra("alarmId", id);
            intent.putExtra("alarmLabel", label != null ? label : "JARVIS Alarm");
            intent.putExtra("hour", hour);
            intent.putExtra("minute", minute);
            intent.putExtra("daysLabel", daysLabel != null ? daysLabel : "Daily");

            int reqCode = Math.abs(id.hashCode());
            PendingIntent alarmPi = PendingIntent.getBroadcast(
                context,
                reqCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, alarmPi);
                return true;
            }

            Intent showIntent = new Intent(context, MainActivity.class);
            showIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent showPi = PendingIntent.getActivity(
                context,
                reqCode,
                showIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            am.setAlarmClock(new AlarmManager.AlarmClockInfo(triggerAt, showPi), alarmPi);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static void cancelAlarm(Context context, String id) {
        if (id == null || id.trim().isEmpty()) return;
        removeAlarmFromPrefs(context, id);
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(context, JarvisAlarmReceiver.class);
            intent.setAction("com.jarvis.assistant.ACTION_ALARM_TRIGGER");
            PendingIntent pi = PendingIntent.getBroadcast(
                context,
                Math.abs(id.hashCode()),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            am.cancel(pi);
            pi.cancel();
        } catch (Exception ignored) {
            // Ignore cancel errors
        }
    }

    public static void disableOnceAlarmInPrefs(Context context, String id) {
        removeAlarmFromPrefs(context, id);
    }

    public static void rescheduleAllFromPrefs(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_ALARMS, "[]");
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null || !obj.optBoolean("enabled", true)) continue;
                scheduleAlarmInternal(
                    context,
                    obj.optString("id", ""),
                    obj.optString("label", "JARVIS Alarm"),
                    obj.optInt("hour", 6),
                    obj.optInt("minute", 0),
                    obj.optString("daysLabel", "Daily")
                );
            }
        } catch (Exception ignored) {
            // Ignore malformed prefs
        }
    }

    private static synchronized void saveAlarmToPrefs(
        Context context,
        String id,
        String label,
        int hour,
        int minute,
        String daysLabel,
        boolean enabled
    ) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_ALARMS, "[]"));
            JSONArray next = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null && !id.equals(item.optString("id"))) {
                    next.put(item);
                }
            }
            JSONObject obj = new JSONObject();
            obj.put("id", id);
            obj.put("label", label != null ? label : "JARVIS Alarm");
            obj.put("hour", hour);
            obj.put("minute", minute);
            obj.put("daysLabel", daysLabel != null ? daysLabel : "Daily");
            obj.put("enabled", enabled);
            next.put(obj);
            prefs.edit().putString(KEY_ALARMS, next.toString()).apply();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }

    private static synchronized void removeAlarmFromPrefs(Context context, String id) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_ALARMS, "[]"));
            JSONArray next = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null && !id.equals(item.optString("id"))) {
                    next.put(item);
                }
            }
            prefs.edit().putString(KEY_ALARMS, next.toString()).apply();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }
}

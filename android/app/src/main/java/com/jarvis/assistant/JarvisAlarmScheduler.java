package com.jarvis.assistant;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.Calendar;
import java.util.TimeZone;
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

    // -----------------------------------------------------------------------
    // Phase 03: Friend Mode One-Shot Exact Alarms & Durable Preferences
    // -----------------------------------------------------------------------

    public static final String ACTION_FRIEND_MODE_GREETING_TRIGGER =
        "com.jarvis.assistant.ACTION_FRIEND_MODE_GREETING_TRIGGER";
    private static final String FRIEND_MODE_PREFS = "jarvis_friend_mode_prefs";
    private static final String KEY_FRIEND_MODE_STATE = "jarvis_wa_friend_mode_v1";
    private static final String KEY_FRIEND_MODE_GREETINGS = "jarvis_wa_friend_mode_greetings_v1";
    private static final String KEY_ONESHOT_ALARMS = "friend_mode_oneshot_alarms_json";

    public interface GreetingDueListener {
        void onGreetingDue(JSONObject payloadJson);
    }

    private static volatile GreetingDueListener greetingDueListener;

    public static void setGreetingDueListener(GreetingDueListener listener) {
        greetingDueListener = listener;
    }

    public static void notifyGreetingDue(JSONObject payloadJson) {
        GreetingDueListener listener = greetingDueListener;
        if (listener != null && payloadJson != null) {
            listener.onGreetingDue(payloadJson);
        }
    }

    public static synchronized void saveFriendModeState(Context context, String json) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            if (json == null || json.isEmpty()) {
                prefs.edit().remove(KEY_FRIEND_MODE_STATE).commit();
            } else {
                prefs.edit().putString(KEY_FRIEND_MODE_STATE, json).commit();
            }
        } catch (Exception ignored) {
            // Ignore prefs failure
        }
    }

    public static String loadFriendModeState(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            return prefs.getString(KEY_FRIEND_MODE_STATE, null);
        } catch (Exception ignored) {
            return null;
        }
    }

    public static synchronized void saveFriendModeGreetings(Context context, String json) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            if (json == null || json.isEmpty()) {
                prefs.edit().remove(KEY_FRIEND_MODE_GREETINGS).commit();
            } else {
                prefs.edit().putString(KEY_FRIEND_MODE_GREETINGS, json).commit();
            }
        } catch (Exception ignored) {
            // Ignore prefs failure
        }
    }

    public static String loadFriendModeGreetings(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            return prefs.getString(KEY_FRIEND_MODE_GREETINGS, null);
        } catch (Exception ignored) {
            return null;
        }
    }

    public static JSONObject scheduleOneShotExactMillis(
        Context context,
        String id,
        String label,
        long triggerAtMs,
        String payloadJson
    ) {
        JSONObject result = new JSONObject();
        try {
            if (id == null || id.trim().isEmpty()) {
                result.put("ok", false);
                result.put("scheduled", false);
                result.put("reason", "One-shot alarm ID cannot be empty.");
                return result;
            }
            if (triggerAtMs <= System.currentTimeMillis()) {
                result.put("ok", false);
                result.put("scheduled", false);
                result.put("reason", "Trigger timestamp is in the past.");
                return result;
            }
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) {
                result.put("ok", false);
                result.put("scheduled", false);
                result.put("reason", "Android AlarmManager is unavailable.");
                return result;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                result.put("ok", false);
                result.put("scheduled", false);
                result.put("reason", "Exact alarm permission is denied. Enable Alarms & Reminders in Android Settings.");
                return result;
            }

            Intent intent = new Intent(context, JarvisAlarmReceiver.class);
            intent.setAction(ACTION_FRIEND_MODE_GREETING_TRIGGER);
            intent.putExtra("alarmId", id);
            intent.putExtra("alarmLabel", label != null ? label : "JARVIS New Year 2027 Check");
            intent.putExtra("triggerAtMs", triggerAtMs);
            intent.putExtra("payloadJson", payloadJson != null ? payloadJson : "{}");

            int reqCode = Math.abs(("fm_" + id).hashCode());
            PendingIntent pi = PendingIntent.getBroadcast(
                context,
                reqCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }

            saveOneShotAlarmToPrefs(context, id, label, triggerAtMs, payloadJson);
            result.put("ok", true);
            result.put("scheduled", true);
            result.put("reason", "Exact one-shot Android alarm scheduled.");
        } catch (Exception e) {
            try {
                result.put("ok", false);
                result.put("scheduled", false);
                result.put("reason", e.getMessage() != null ? e.getMessage() : "Failed to schedule exact alarm.");
            } catch (Exception ignored) {
                // Ignore JSON error
            }
        }
        return result;
    }

    public static JSONObject cancelOneShotAlarm(Context context, String id) {
        JSONObject result = new JSONObject();
        try {
            if (id == null || id.trim().isEmpty()) {
                result.put("ok", false);
                result.put("reason", "Alarm ID cannot be empty.");
                return result;
            }
            removeOneShotAlarmFromPrefs(context, id);
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                Intent intent = new Intent(context, JarvisAlarmReceiver.class);
                intent.setAction(ACTION_FRIEND_MODE_GREETING_TRIGGER);
                int reqCode = Math.abs(("fm_" + id).hashCode());
                PendingIntent pi = PendingIntent.getBroadcast(
                    context,
                    reqCode,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                am.cancel(pi);
                pi.cancel();
            }
            result.put("ok", true);
            result.put("reason", "One-shot alarm cancelled.");
        } catch (Exception e) {
            try {
                result.put("ok", false);
                result.put("reason", e.getMessage() != null ? e.getMessage() : "Failed to cancel one-shot alarm.");
            } catch (Exception ignored) {
                // Ignore JSON error
            }
        }
        return result;
    }

    public static void rescheduleOneShotGreetingsFromPrefs(Context context) {
        if (isFriendModeEmergencyStopActive(context)) {
            return;
        }
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            // Strictly require a persisted, armed, preview-confirmed schedule with >= 1 scheduled entry.
            String greetingsRaw = prefs.getString(KEY_FRIEND_MODE_GREETINGS, null);
            if (greetingsRaw == null || greetingsRaw.isEmpty()) {
                return;
            }
            JSONObject sched = new JSONObject(greetingsRaw);
            if (!sched.optBoolean("armed", false) || !sched.optBoolean("userConfirmedPreview", false)) {
                return;
            }
            JSONArray entries = sched.optJSONArray("entries");
            boolean hasScheduledEntry = false;
            if (entries != null) {
                for (int i = 0; i < entries.length(); i++) {
                    JSONObject entry = entries.optJSONObject(i);
                    if (entry != null && "scheduled".equals(entry.optString("state", ""))) {
                        hasScheduledEntry = true;
                        break;
                    }
                }
            }
            if (!hasScheduledEntry) {
                return;
            }
            JSONArray arr = new JSONArray(prefs.getString(KEY_ONESHOT_ALARMS, "[]"));
            long now = System.currentTimeMillis();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                long triggerAtMs = obj.optLong("triggerAtMs", 0L);
                if (triggerAtMs <= now) continue;
                scheduleOneShotExactMillis(
                    context,
                    obj.optString("id", ""),
                    obj.optString("label", "JARVIS New Year 2027 Check"),
                    triggerAtMs,
                    obj.optString("payloadJson", "{}")
                );
            }
        } catch (Exception ignored) {
            // Ignore malformed prefs
        }
    }

    public static synchronized void removeOneShotAlarmFromPrefs(Context context, String id) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_ONESHOT_ALARMS, "[]"));
            JSONArray next = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null && !id.equals(item.optString("id"))) {
                    next.put(item);
                }
            }
            prefs.edit().putString(KEY_ONESHOT_ALARMS, next.toString()).commit();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }

    private static synchronized void saveOneShotAlarmToPrefs(
        Context context,
        String id,
        String label,
        long triggerAtMs,
        String payloadJson
    ) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_ONESHOT_ALARMS, "[]"));
            JSONArray next = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null && !id.equals(item.optString("id"))) {
                    next.put(item);
                }
            }
            JSONObject obj = new JSONObject();
            obj.put("id", id);
            obj.put("label", label != null ? label : "JARVIS New Year 2027 Check");
            obj.put("triggerAtMs", triggerAtMs);
            obj.put("payloadJson", payloadJson != null ? payloadJson : "{}");
            next.put(obj);
            prefs.edit().putString(KEY_ONESHOT_ALARMS, next.toString()).commit();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }

    // -----------------------------------------------------------------------
    // Phase 04: Durable Recovery, Emergency Stop, Greeting & Event Queues
    // -----------------------------------------------------------------------

    private static final String KEY_EMERGENCY_STOP = "friend_mode_emergency_stop_active";
    private static final String KEY_EMERGENCY_STOP_REASON = "friend_mode_emergency_stop_reason";
    private static final String KEY_RUNTIME_SNAPSHOT = "friend_mode_runtime_snapshot_v1";
    private static final String KEY_PENDING_GREETING_REQS = "friend_mode_pending_greeting_reqs_v1";
    private static final String KEY_PENDING_INCOMING_EVENTS = "friend_mode_pending_incoming_events_v1";
    private static final int MAX_PENDING_GREETING_REQS = 20;
    private static final int MAX_PENDING_INCOMING_EVENTS = 40;

    /**
     * Computes 2027-01-01 00:00:00 in Asia/Kolkata using Java TimeZone (API 24+ safe).
     * Never depends on a hardcoded UTC offset string.
     */
    public static long computeNewYear2027MillisAsiaKolkata() {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
        cal.set(Calendar.YEAR, 2027);
        cal.set(Calendar.MONTH, Calendar.JANUARY);
        cal.set(Calendar.DAY_OF_MONTH, 1);
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    public static synchronized void setFriendModeEmergencyStop(Context context, boolean active, String reason) {
        if (context == null) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            prefs.edit()
                .putBoolean(KEY_EMERGENCY_STOP, active)
                .putString(KEY_EMERGENCY_STOP_REASON, reason != null ? reason : "")
                .commit();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }

    public static boolean isFriendModeEmergencyStopActive(Context context) {
        if (context == null) return false;
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            return prefs.getBoolean(KEY_EMERGENCY_STOP, false);
        } catch (Exception ignored) {
            return false;
        }
    }

    public static synchronized void saveFriendModeRuntimeSnapshot(Context context, String json) {
        if (context == null) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            if (json == null || json.isEmpty()) {
                prefs.edit().remove(KEY_RUNTIME_SNAPSHOT).commit();
            } else {
                prefs.edit().putString(KEY_RUNTIME_SNAPSHOT, json).commit();
            }
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }

    public static String loadFriendModeRuntimeSnapshot(Context context) {
        if (context == null) return null;
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            return prefs.getString(KEY_RUNTIME_SNAPSHOT, null);
        } catch (Exception ignored) {
            return null;
        }
    }

    public static synchronized void enqueuePendingGreetingRequest(
        Context context,
        String requestId,
        String scheduleId,
        String alarmId,
        long triggerAtMs,
        long firedAtMs,
        String timeZone
    ) {
        if (context == null || requestId == null || requestId.trim().isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            JSONArray existing = new JSONArray(prefs.getString(KEY_PENDING_GREETING_REQS, "[]"));
            JSONArray next = new JSONArray();
            String safeScheduleId = scheduleId != null ? scheduleId : "ny-2027-asia-kolkata";
            String safeAlarmId = alarmId != null ? alarmId : "jarvis_ny_2027_ist";
            JSONObject obj = new JSONObject();
            obj.put("requestId", requestId);
            obj.put("scheduleId", safeScheduleId);
            obj.put("alarmId", safeAlarmId);
            obj.put("triggerAtMs", triggerAtMs);
            obj.put("firedAtMs", firedAtMs);
            obj.put("timeZone", timeZone != null ? timeZone : "Asia/Kolkata");
            obj.put("status", "pending");
            next.put(obj);

            for (int i = 0; i < existing.length() && next.length() < MAX_PENDING_GREETING_REQS; i++) {
                JSONObject item = existing.optJSONObject(i);
                if (item == null) continue;
                if (requestId.equals(item.optString("requestId"))) continue;
                if (safeScheduleId.equals(item.optString("scheduleId"))
                    && safeAlarmId.equals(item.optString("alarmId"))
                    && triggerAtMs == item.optLong("triggerAtMs", -1L)) {
                    continue;
                }
                next.put(item);
            }
            prefs.edit().putString(KEY_PENDING_GREETING_REQS, next.toString()).commit();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }

    public static String getPendingGreetingRequestsJson(Context context) {
        if (context == null) return "[]";
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            return prefs.getString(KEY_PENDING_GREETING_REQS, "[]");
        } catch (Exception ignored) {
            return "[]";
        }
    }

    public static synchronized void markPendingGreetingRequestStatus(Context context, String requestId, String status) {
        if (context == null || requestId == null || requestId.isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_PENDING_GREETING_REQS, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null && requestId.equals(item.optString("requestId"))) {
                    item.put("status", status != null ? status : "done");
                }
            }
            prefs.edit().putString(KEY_PENDING_GREETING_REQS, arr.toString()).commit();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }

    public static synchronized void enqueuePendingIncomingEvent(Context context, JSONObject rawNotif) {
        if (context == null || rawNotif == null) return;
        String eventId = rawNotif.optString("id", "").trim();
        if (eventId.isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            JSONArray existing = new JSONArray(prefs.getString(KEY_PENDING_INCOMING_EVENTS, "[]"));
            for (int i = 0; i < existing.length(); i++) {
                JSONObject old = existing.optJSONObject(i);
                if (old != null && eventId.equals(old.optString("eventId"))) {
                    return; // Duplicate event ID — do not re-enqueue
                }
            }
            JSONObject clean = new JSONObject();
            clean.put("eventId", eventId);
            clean.put("packageName", rawNotif.optString("packageName", ""));
            clean.put("sender", rawNotif.optString("sender", ""));
            clean.put("preview", rawNotif.optString("preview", ""));
            clean.put("notificationKey", rawNotif.optString("notificationKey", ""));
            clean.put("chatKey", rawNotif.optString("chatKey", ""));
            clean.put("timestampMs", rawNotif.optLong("timestamp", System.currentTimeMillis()));
            clean.put("hasQuickReply", rawNotif.optBoolean("hasQuickReply", false));
            clean.put("status", "persisted");

            JSONArray next = new JSONArray();
            next.put(clean);
            for (int i = 0; i < existing.length() && next.length() < MAX_PENDING_INCOMING_EVENTS; i++) {
                JSONObject item = existing.optJSONObject(i);
                if (item != null) next.put(item);
            }
            prefs.edit().putString(KEY_PENDING_INCOMING_EVENTS, next.toString()).commit();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }

    public static String getPendingIncomingEventsJson(Context context) {
        if (context == null) return "[]";
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            return prefs.getString(KEY_PENDING_INCOMING_EVENTS, "[]");
        } catch (Exception ignored) {
            return "[]";
        }
    }

    public static synchronized void markPendingIncomingEventStatus(
        Context context,
        String eventId,
        String status,
        String reason
    ) {
        if (context == null || eventId == null || eventId.isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(FRIEND_MODE_PREFS, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_PENDING_INCOMING_EVENTS, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null && eventId.equals(item.optString("eventId"))) {
                    item.put("status", status != null ? status : "processed");
                    if (reason != null && !reason.isEmpty()) {
                        item.put("statusReason", reason);
                    }
                }
            }
            prefs.edit().putString(KEY_PENDING_INCOMING_EVENTS, arr.toString()).commit();
        } catch (Exception ignored) {
            // Ignore prefs error
        }
    }
}


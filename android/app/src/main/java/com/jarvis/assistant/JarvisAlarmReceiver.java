package com.jarvis.assistant;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;

public class JarvisAlarmReceiver extends BroadcastReceiver {

    private static final String FRIEND_MODE_CHANNEL_ID = "jarvis_friend_mode_greetings";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();

        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
            || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
            || Intent.ACTION_TIME_CHANGED.equals(action)
            || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
            JarvisAlarmScheduler.rescheduleAllFromPrefs(context);
            JarvisAlarmScheduler.rescheduleOneShotGreetingsFromPrefs(context);
            return;
        }

        if (JarvisAlarmScheduler.ACTION_FRIEND_MODE_GREETING_TRIGGER.equals(action)) {
            handleFriendModeGreetingTrigger(context, intent);
            return;
        }

        String alarmId = intent.getStringExtra("alarmId");
        String alarmLabel = intent.getStringExtra("alarmLabel");
        int hour = intent.getIntExtra("hour", 6);
        int minute = intent.getIntExtra("minute", 0);
        String daysLabel = intent.getStringExtra("daysLabel");

        Intent serviceIntent = new Intent(context, JarvisAlarmService.class);
        serviceIntent.putExtra("alarmId", alarmId);
        serviceIntent.putExtra("alarmLabel", alarmLabel != null ? alarmLabel : "JARVIS Alarm");
        serviceIntent.putExtra("hour", hour);
        serviceIntent.putExtra("minute", minute);
        ContextCompat.startForegroundService(context, serviceIntent);

        if (alarmId != null && !alarmId.isEmpty()) {
            if ("Once".equalsIgnoreCase(daysLabel)) {
                JarvisAlarmScheduler.disableOnceAlarmInPrefs(context, alarmId);
            } else {
                JarvisAlarmScheduler.scheduleAlarm(context, alarmId, alarmLabel, hour, minute, daysLabel);
            }
        }
    }

    private void handleFriendModeGreetingTrigger(Context context, Intent intent) {
        String alarmId = intent.getStringExtra("alarmId");
        String label = intent.getStringExtra("alarmLabel");
        long triggerAtMs = intent.getLongExtra("triggerAtMs", System.currentTimeMillis());
        long firedAtMs = System.currentTimeMillis();
        String payloadJsonStr = intent.getStringExtra("payloadJson");

        if (alarmId != null && !alarmId.isEmpty()) {
            JarvisAlarmScheduler.removeOneShotAlarmFromPrefs(context, alarmId);
        }

        // Respect durable native Emergency Stop immediately inside BroadcastReceiver
        if (JarvisAlarmScheduler.isFriendModeEmergencyStopActive(context)) {
            return;
        }

        String scheduleId = "ny-2027-asia-kolkata";
        String timeZone = "Asia/Kolkata";
        try {
            if (payloadJsonStr != null && !payloadJsonStr.isEmpty()) {
                JSONObject p = new JSONObject(payloadJsonStr);
                scheduleId = p.optString("scheduleId", scheduleId);
                timeZone = p.optString("timeZone", timeZone);
            }
        } catch (Exception ignored) {
            // Keep safe defaults
        }

        // Persist durable execution request BEFORE notifying UI or returning from onReceive()
        // so suspended/dead WebView processes recover it reliably on next launch/resume.
        String safeAlarmId = alarmId != null && !alarmId.isEmpty() ? alarmId : "jarvis_ny_2027_ist";
        String requestId = "fm-ny-req-" + scheduleId + "-" + safeAlarmId + "-" + triggerAtMs;
        JarvisAlarmScheduler.enqueuePendingGreetingRequest(
            context,
            requestId,
            scheduleId,
            safeAlarmId,
            triggerAtMs,
            firedAtMs,
            timeZone
        );

        // Notify live WebView session if active so the TS greeting executor runs capability checks.
        try {
            JSONObject event = new JSONObject();
            event.put("requestId", requestId);
            event.put("scheduleId", scheduleId);
            event.put("alarmId", alarmId != null ? alarmId : "");
            event.put("label", label != null ? label : "JARVIS New Year 2027 Check");
            event.put("triggerAtMs", triggerAtMs);
            event.put("firedAtMs", firedAtMs);
            event.put("timeZone", timeZone);
            event.put("payloadJson", payloadJsonStr != null ? payloadJsonStr : "{}");
            event.put("dispatchStatus", "not_dispatched");
            JarvisAlarmScheduler.notifyGreetingDue(event);
        } catch (Exception ignored) {
            // Ignore JSON event failure
        }

        // Post an honest actionable notification (never claims WhatsApp messages were already sent).
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return;
            }
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                    FRIEND_MODE_CHANNEL_ID,
                    "JARVIS Friend Mode Greetings",
                    NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("Scheduled greeting alerts requiring review or active WhatsApp dispatch.");
                nm.createNotificationChannel(ch);
            }
            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.putExtra("openFriendModeNewYear", true);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent openPi = PendingIntent.getActivity(
                context,
                Math.abs((alarmId != null ? alarmId : "ny2027").hashCode()),
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, FRIEND_MODE_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(label != null ? label : "New Year 2027 Greeting Due")
                .setContentText("Tap to review & dispatch scheduled greetings in WhatsApp (not sent silently in background).")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(openPi);
            nm.notify(Math.abs((alarmId != null ? alarmId : "ny2027").hashCode()), builder.build());
        } catch (Exception ignored) {
            // Ignore notification permission denial
        }
    }
}


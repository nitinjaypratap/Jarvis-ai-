package com.jarvis.assistant;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

public class JarvisAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();

        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
            || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
            JarvisAlarmScheduler.rescheduleAllFromPrefs(context);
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
}

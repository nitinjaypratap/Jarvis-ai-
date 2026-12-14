package com.jarvis.assistant;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

public class JarvisNotificationListenerService extends NotificationListenerService {

    private static final String PREFS_NAME = "jarvis_whatsapp_notifs";
    private static final String KEY_ITEMS = "items_json";
    private static final int MAX_ITEMS = 25;

    private static volatile ListenerCallback activeCallback;

    public interface ListenerCallback {
        void onWhatsAppNotification(JSONObject notificationJson);
    }

    public static void setCallback(ListenerCallback callback) {
        activeCallback = callback;
    }

    public static String getStoredNotificationsJson(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_ITEMS, "[]");
    }

    public static void markStoredNotificationRead(Context context, String id) {
        if (id == null || id.isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_ITEMS, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null && id.equals(obj.optString("id"))) {
                    obj.put("unread", false);
                }
            }
            prefs.edit().putString(KEY_ITEMS, arr.toString()).apply();
        } catch (Exception ignored) {
            // Ignore persistence errors
        }
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        try {
            StatusBarNotification[] active = getActiveNotifications();
            if (active != null) {
                for (StatusBarNotification sbn : active) {
                    handleStatusBarNotification(sbn, false);
                }
            }
        } catch (Exception ignored) {
            // Ignore active notification sync errors
        }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        handleStatusBarNotification(sbn, true);
    }

    private void handleStatusBarNotification(StatusBarNotification sbn, boolean notifyLive) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (!"com.whatsapp".equals(pkg) && !"com.whatsapp.w4b".equals(pkg)) {
            return;
        }

        Notification notification = sbn.getNotification();
        if (notification == null || notification.extras == null) return;

        // Skip group summary headers when individual message notifications exist
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) {
            return;
        }

        Bundle extras = notification.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (TextUtils.isEmpty(textCs)) {
            textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        }

        String sender = titleCs != null ? titleCs.toString().trim() : "";
        String preview = textCs != null ? textCs.toString().trim() : "";

        if (sender.isEmpty() || preview.isEmpty()) return;
        String lowerSender = sender.toLowerCase(Locale.US);
        String lowerPreview = preview.toLowerCase(Locale.US);
        if (lowerSender.equals("whatsapp") && (lowerPreview.contains("checking for new messages") || lowerPreview.matches("^\\d+ new messages?.*"))) {
            return;
        }

        long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
        String timeLabel = new SimpleDateFormat("h:mm a", Locale.US).format(new Date(postTime));
        String id = "wa_" + postTime + "_" + Math.abs((sender + "|" + preview).hashCode());

        try {
            JSONObject item = new JSONObject();
            item.put("id", id);
            item.put("app", "WhatsApp");
            item.put("sender", sender);
            item.put("preview", preview);
            item.put("timeLabel", timeLabel);
            item.put("unread", true);

            saveItem(getApplicationContext(), item);
            if (notifyLive && activeCallback != null) {
                activeCallback.onWhatsAppNotification(item);
            }
        } catch (Exception ignored) {
            // Ignore malformed notification extras
        }
    }

    private static synchronized void saveItem(Context context, JSONObject newItem) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray existing = new JSONArray(prefs.getString(KEY_ITEMS, "[]"));
            JSONArray updated = new JSONArray();
            updated.put(newItem);

            String newId = newItem.optString("id");
            String newSender = newItem.optString("sender");
            String newPreview = newItem.optString("preview");
            String newTime = newItem.optString("timeLabel");

            for (int i = 0; i < existing.length() && updated.length() < MAX_ITEMS; i++) {
                JSONObject old = existing.optJSONObject(i);
                if (old == null) continue;
                boolean duplicate = newId.equals(old.optString("id"))
                    || (newSender.equals(old.optString("sender"))
                        && newPreview.equals(old.optString("preview"))
                        && newTime.equals(old.optString("timeLabel")));
                if (!duplicate) {
                    updated.put(old);
                }
            }
            prefs.edit().putString(KEY_ITEMS, updated.toString()).apply();
        } catch (Exception ignored) {
            // Ignore storage errors
        }
    }
}

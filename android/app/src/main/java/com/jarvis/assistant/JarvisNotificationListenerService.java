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
    private static final String KEY_EXCLUDED_SENDERS = "excluded_senders_json";
    private static final String KEY_EXCLUDED_IDS = "excluded_chat_ids_json";
    private static final int MAX_ITEMS = 25;
    private static final int MAX_EXCLUDED_ENTRIES = 100;

    private static volatile ListenerCallback activeCallback;
    private static volatile CallCallback activeCallCallback;

    public interface ListenerCallback {
        void onWhatsAppNotification(JSONObject notificationJson);
    }

    public interface CallCallback {
        void onIncomingCall(JSONObject callJson);
    }

    public static void setCallback(ListenerCallback callback) {
        activeCallback = callback;
    }

    public static void setCallCallback(CallCallback callback) {
        activeCallCallback = callback;
    }

    public static String getExcludedSendersJson(Context context) {
        if (context == null) return "[]";
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_EXCLUDED_SENDERS, "[]");
    }

    public static String getExcludedIdsJson(Context context) {
        if (context == null) return "[]";
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_EXCLUDED_IDS, "[]");
    }

    public static void setExcludedChats(Context context, String sendersJson, String idsJson) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        if (sendersJson != null) {
            editor.putString(KEY_EXCLUDED_SENDERS, sanitizeExclusionArray(sendersJson));
        }
        if (idsJson != null) {
            editor.putString(KEY_EXCLUDED_IDS, sanitizeExclusionArray(idsJson));
        }
        editor.apply();
    }

    private static String sanitizeExclusionArray(String rawJson) {
        JSONArray clean = new JSONArray();
        try {
            JSONArray parsed = new JSONArray(rawJson);
            for (int i = 0; i < parsed.length() && clean.length() < MAX_EXCLUDED_ENTRIES; i++) {
                String val = parsed.optString(i, "").trim();
                if (!val.isEmpty() && val.length() <= 160) {
                    clean.put(val);
                }
            }
        } catch (Exception ignored) {
            // Return empty array on malformed input
        }
        return clean.toString();
    }

    public static boolean isExcludedChat(Context context, String sender, String chatId) {
        if (context == null) return false;
        String normSender = sender != null ? sender.trim().toLowerCase(Locale.US) : "";
        String normId = chatId != null ? chatId.trim().toLowerCase(Locale.US) : "";
        if (normSender.isEmpty() && normId.isEmpty()) return false;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!normId.isEmpty()) {
            try {
                JSONArray ids = new JSONArray(prefs.getString(KEY_EXCLUDED_IDS, "[]"));
                for (int i = 0; i < ids.length(); i++) {
                    String entry = ids.optString(i, "").trim().toLowerCase(Locale.US);
                    if (!entry.isEmpty() && entry.equals(normId)) {
                        return true;
                    }
                }
            } catch (Exception ignored) {
                // Ignore malformed exclusion list
            }
        }
        if (!normSender.isEmpty()) {
            try {
                JSONArray senders = new JSONArray(prefs.getString(KEY_EXCLUDED_SENDERS, "[]"));
                for (int i = 0; i < senders.length(); i++) {
                    String entry = senders.optString(i, "").trim().toLowerCase(Locale.US);
                    if (entry.isEmpty()) continue;
                    if (normSender.equals(entry) || (entry.length() >= 3 && normSender.contains(entry))) {
                        return true;
                    }
                }
            } catch (Exception ignored) {
                // Ignore malformed exclusion list
            }
        }
        return false;
    }

    public static String getStoredNotificationsJson(Context context) {
        if (context == null) return "[]";
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ITEMS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            JSONArray filtered = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String sender = obj.optString("sender", "");
                String id = obj.optString("id", "");
                String chatKey = obj.optString("chatKey", "");
                if (isExcludedChat(context, sender, id) || (!chatKey.isEmpty() && isExcludedChat(context, sender, chatKey))) {
                    continue;
                }
                filtered.put(obj);
            }
            return filtered.toString();
        } catch (Exception ignored) {
            return raw;
        }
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
        Notification notification = sbn.getNotification();
        if (notification == null || notification.extras == null) return;

        Bundle extras = notification.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (TextUtils.isEmpty(textCs)) {
            textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        }

        String sender = titleCs != null ? titleCs.toString().trim() : "";
        String preview = textCs != null ? textCs.toString().trim() : "";
        String lowerPreview = preview.toLowerCase(Locale.US);
        String lowerSender = sender.toLowerCase(Locale.US);

        boolean isWhatsApp = "com.whatsapp".equals(pkg) || "com.whatsapp.w4b".equals(pkg);
        boolean isIncomingCall = Notification.CATEGORY_CALL.equals(notification.category)
            || lowerPreview.contains("incoming call")
            || lowerPreview.contains("incoming voice call")
            || lowerPreview.contains("incoming video call");

        if (notifyLive && isIncomingCall && activeCallCallback != null && !sender.isEmpty()) {
            try {
                long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
                String timeLabel = new SimpleDateFormat("h:mm a", Locale.US).format(new Date(postTime));
                JSONObject callJson = new JSONObject();
                callJson.put("sender", sender);
                callJson.put("detail", preview.isEmpty() ? "Incoming call" : preview);
                callJson.put("app", isWhatsApp ? "WhatsApp" : "Phone");
                callJson.put("channel", isWhatsApp ? (lowerPreview.contains("video") ? "whatsapp_video" : "whatsapp_voice") : "phone");
                callJson.put("timeLabel", timeLabel);
                activeCallCallback.onIncomingCall(callJson);
            } catch (Exception ignored) {
                // Ignore malformed call notification
            }
        }

        if (!isWhatsApp) {
            return;
        }

        // Skip group summary headers when individual message notifications exist
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) {
            return;
        }

        if (sender.isEmpty() || preview.isEmpty()) return;
        if (lowerSender.equals("whatsapp") && (lowerPreview.contains("checking for new messages") || lowerPreview.matches("^\\d+ new messages?.*"))) {
            return;
        }

        long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
        String timeLabel = new SimpleDateFormat("h:mm a", Locale.US).format(new Date(postTime));
        String id = "wa_" + postTime + "_" + Math.abs((sender + "|" + preview).hashCode());
        String chatKey = sbn.getKey() != null ? sbn.getKey() : "";

        // Privacy Shield: drop excluded OTP/bank/private chats before storing or dispatching
        if (isExcludedChat(getApplicationContext(), sender, chatKey)
            || isExcludedChat(getApplicationContext(), sender, id)) {
            return;
        }

        try {
            JSONObject item = new JSONObject();
            item.put("id", id);
            item.put("app", "WhatsApp");
            item.put("sender", sender);
            item.put("preview", preview);
            item.put("timeLabel", timeLabel);
            item.put("unread", true);
            if (!chatKey.isEmpty()) {
                item.put("chatKey", chatKey);
            }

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

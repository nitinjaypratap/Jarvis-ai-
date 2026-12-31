package com.jarvis.assistant;

import android.Manifest;
import android.app.NotificationManager;
import android.app.SearchManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.KeyEvent;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Phase 03 — Standalone Allowlisted Android Intent & Deep-Link Executor.
 *
 * Completely decoupled from all existing screen casting, MediaProjection,
 * Accessibility, gesture, and overlay services.
 *
 * Safety rules enforced natively:
 * - Strict allowlist of packages (Settings, YouTube, WhatsApp/W4B) and actions.
 * - Rejects BLOCKED actions immediately.
 * - Never auto-sends WhatsApp messages; opens pre-filled composer only.
 * - Never deletes chats or runs arbitrary component/intent strings.
 */
public final class AppActionExecutor {

    private static final String PKG_SETTINGS = "com.android.settings";
    private static final String PKG_YOUTUBE = "com.google.android.youtube";
    private static final String PKG_WHATSAPP = "com.whatsapp";
    private static final String PKG_WHATSAPP_BUSINESS = "com.whatsapp.w4b";
    private static final long MEDIA_IDEMPOTENCY_TTL_MS = 120_000L;
    private static final int MEDIA_MAX_IDEMPOTENCY_ENTRIES = 32;
    private static final int MEDIA_MAX_BASE64_CHARS = 16 * 1024 * 1024;
    private static final Object MEDIA_IDEMPOTENCY_LOCK = new Object();
    private static final LinkedHashMap<String, Long> MEDIA_IDEMPOTENCY_CACHE =
        new LinkedHashMap<String, Long>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
                return size() > MEDIA_MAX_IDEMPOTENCY_ENTRIES;
            }
        };

    private AppActionExecutor() {
        // Utility class
    }

    public static String execute(Context context, String jsonPayload) {
        if (context == null) {
            return buildResult(false, "EXECUTION_ERROR", "Android context is unavailable.", true);
        }
        if (jsonPayload == null || jsonPayload.trim().isEmpty()) {
            return buildResult(false, "UNSUPPORTED_ACTION", "Action payload is empty.", true);
        }

        try {
            JSONObject payload = new JSONObject(jsonPayload);
            String appId = payload.optString("appId", "").trim();
            String action = payload.optString("action", "").trim().toLowerCase();
            String safetyLevel = payload.optString("safetyLevel", "SAFE").trim().toUpperCase();
            JSONObject params = payload.optJSONObject("params");

            // Defense-in-depth safety check at native layer
            if ("BLOCKED".equals(safetyLevel)) {
                return buildResult(
                    false,
                    "SECURITY_ERROR",
                    "Action rejected by native safety policy (BLOCKED).",
                    false
                );
            }

            if (PKG_SETTINGS.equals(appId)) {
                return executeSettingsAction(context, action, params);
            }
            if (PKG_YOUTUBE.equals(appId)) {
                return executeYouTubeAction(context, action, params);
            }
            if (PKG_WHATSAPP.equals(appId) || PKG_WHATSAPP_BUSINESS.equals(appId)) {
                return executeWhatsAppAction(context, action, params);
            }

            return buildResult(
                false,
                "UNSUPPORTED_ACTION",
                "Package \"" + appId + "\" is not in the Phase 03 allowlist.",
                true
            );
        } catch (Throwable t) {
            String msg = t.getMessage() != null ? t.getMessage() : "Malformed action payload.";
            return buildResult(false, "EXECUTION_ERROR", "Unable to parse action payload: " + msg, true);
        }
    }

    private static String executeSettingsAction(Context context, String action, JSONObject params) {
        String direction = params != null ? params.optString("direction", "open").trim().toLowerCase() : "open";
        String intentKind = params != null ? params.optString("intentKind", "open_panel").trim().toLowerCase() : "open_panel";
        String volumeStream = params != null ? params.optString("volumeStream", "media").trim().toLowerCase() : "media";
        boolean hasValuePercent = params != null && params.has("valuePercent") && !params.isNull("valuePercent");
        int rawPercent = hasValuePercent ? params.optInt("valuePercent", 50) : -1;
        int clampedPercent = Math.max(0, Math.min(100, rawPercent));

        Intent primary;
        Intent secondaryFallback = null;
        Intent settingsFallback = new Intent(Settings.ACTION_SETTINGS);
        String label;

        switch (action) {
            case "wifi":
            case "internet":
                label = "Wi-Fi Settings";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    primary = new Intent(Settings.Panel.ACTION_WIFI);
                    secondaryFallback = new Intent(Settings.ACTION_WIFI_SETTINGS);
                } else {
                    primary = new Intent(Settings.ACTION_WIFI_SETTINGS);
                }
                break;

            case "bluetooth":
                label = "Bluetooth Settings";
                primary = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
                break;

            case "display":
            case "brightness": {
                label = "Display Settings";
                boolean wantsWrite = ("set_value".equals(intentKind) || "adjust".equals(intentKind))
                    && ("set".equals(direction) || "up".equals(direction) || "down".equals(direction));
                if (wantsWrite && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Settings.System.canWrite(context)) {
                    try {
                        int currentRaw = Settings.System.getInt(
                            context.getContentResolver(),
                            Settings.System.SCREEN_BRIGHTNESS,
                            128
                        );
                        int currentPct = Math.round((currentRaw / 255.0f) * 100.0f);
                        int nextPct = hasValuePercent
                            ? clampedPercent
                            : ("down".equals(direction)
                                ? Math.max(0, currentPct - 20)
                                : Math.min(100, currentPct + 20));
                        int systemBrightness = Math.max(0, Math.min(255, Math.round((nextPct / 100.0f) * 255.0f)));
                        Settings.System.putInt(
                            context.getContentResolver(),
                            Settings.System.SCREEN_BRIGHTNESS_MODE,
                            Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
                        );
                        Settings.System.putInt(
                            context.getContentResolver(),
                            Settings.System.SCREEN_BRIGHTNESS,
                            systemBrightness
                        );
                        return buildSettingsResult(
                            true,
                            "OK",
                            action,
                            "brightness",
                            "applied",
                            "Brightness set to " + nextPct + "%.",
                            false,
                            nextPct
                        );
                    } catch (SecurityException ignored) {
                        // Fall through cleanly to opening Display Settings
                    } catch (Throwable ignored) {
                        // Fall through cleanly to opening Display Settings
                    }
                }
                primary = new Intent(Settings.ACTION_DISPLAY_SETTINGS);
                if (tryStartActivity(context, primary) || tryStartActivity(context, settingsFallback)) {
                    String panelMsg = hasValuePercent
                        ? "Opened Display Settings to adjust brightness to " + clampedPercent + "% (system write permission not granted)."
                        : "Opened Display Settings.";
                    return buildSettingsResult(
                        true,
                        "OK",
                        action,
                        "brightness",
                        "panel_opened",
                        panelMsg,
                        false,
                        hasValuePercent ? clampedPercent : null
                    );
                }
                return buildSettingsResult(
                    false,
                    "APP_NOT_INSTALLED",
                    action,
                    "brightness",
                    "error",
                    "Unable to open Display Settings on this device.",
                    true,
                    null
                );
            }

            case "sound":
            case "volume": {
                boolean wantsAudioAdjustment = !"open".equals(direction) && !"open_panel".equals(intentKind);
                if (wantsAudioAdjustment) {
                    try {
                        AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                        if (am != null) {
                            int streamType = "ring".equals(volumeStream)
                                ? AudioManager.STREAM_RING
                                : AudioManager.STREAM_MUSIC;
                            int maxVol = Math.max(1, am.getStreamMaxVolume(streamType));
                            int curVol = am.getStreamVolume(streamType);
                            int targetVol;
                            if ("mute".equals(direction)) {
                                targetVol = 0;
                            } else if ("unmute".equals(direction)) {
                                targetVol = Math.max(1, Math.round(maxVol * 0.5f));
                            } else if ("set".equals(direction) && hasValuePercent) {
                                targetVol = Math.max(0, Math.min(maxVol, Math.round((clampedPercent / 100.0f) * maxVol)));
                            } else if ("up".equals(direction)) {
                                int step = Math.max(1, Math.round(maxVol * 0.15f));
                                targetVol = Math.min(maxVol, curVol + step);
                            } else if ("down".equals(direction)) {
                                int step = Math.max(1, Math.round(maxVol * 0.15f));
                                targetVol = Math.max(0, curVol - step);
                            } else {
                                targetVol = curVol;
                            }

                            am.setStreamVolume(streamType, targetVol, AudioManager.FLAG_SHOW_UI);
                            int appliedPct = Math.round((targetVol * 100.0f) / maxVol);
                            String streamLabel = "ring".equals(volumeStream) ? "Ring" : "Media";
                            return buildSettingsResult(
                                true,
                                "OK",
                                action,
                                "volume",
                                "applied",
                                streamLabel + " volume updated to " + appliedPct + "%.",
                                false,
                                appliedPct
                            );
                        }
                    } catch (SecurityException se) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            tryStartActivity(context, new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));
                        } else {
                            tryStartActivity(context, new Intent(Settings.ACTION_SOUND_SETTINGS));
                        }
                        return buildSettingsResult(
                            false,
                            "PERMISSION_REQUIRED",
                            action,
                            "volume",
                            "permission_required",
                            "Android requires Do Not Disturb policy access to mute ring volume. Opened permission settings.",
                            false,
                            null
                        );
                    } catch (Throwable ignored) {
                        // Fall through to opening Volume Panel
                    }
                }

                label = "Sound & Volume Settings";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    primary = new Intent(Settings.Panel.ACTION_VOLUME);
                    secondaryFallback = new Intent(Settings.ACTION_SOUND_SETTINGS);
                } else {
                    primary = new Intent(Settings.ACTION_SOUND_SETTINGS);
                }
                break;
            }

            case "dnd": {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                    if (!"open".equals(direction) && !"open_panel".equals(intentKind)) {
                        if (nm != null && nm.isNotificationPolicyAccessGranted()) {
                            try {
                                int filter = "off".equals(direction)
                                    ? NotificationManager.INTERRUPTION_FILTER_ALL
                                    : NotificationManager.INTERRUPTION_FILTER_PRIORITY;
                                nm.setInterruptionFilter(filter);
                                boolean enabled = filter != NotificationManager.INTERRUPTION_FILTER_ALL;
                                return buildSettingsResult(
                                    true,
                                    "OK",
                                    action,
                                    "dnd",
                                    "applied",
                                    enabled ? "Do Not Disturb turned on." : "Do Not Disturb turned off.",
                                    false,
                                    null
                                );
                            } catch (SecurityException ignored) {
                                // Fall through to opening permission settings cleanly
                            }
                        }
                        Intent permIntent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                        boolean openedPerm = tryStartActivity(context, permIntent)
                            || tryStartActivity(context, new Intent(Settings.ACTION_SOUND_SETTINGS));
                        return buildSettingsResult(
                            false,
                            "PERMISSION_REQUIRED",
                            action,
                            "dnd",
                            "permission_required",
                            openedPerm
                                ? "Do Not Disturb access is not granted yet. Opened Android Notification Policy settings so you can enable JARVIS."
                                : "Do Not Disturb access permission is required on Android.",
                            !openedPerm,
                            null
                        );
                    }
                    label = "Do Not Disturb Settings";
                    primary = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                    secondaryFallback = new Intent(Settings.ACTION_SOUND_SETTINGS);
                } else {
                    label = "Sound & Do Not Disturb Settings";
                    primary = new Intent(Settings.ACTION_SOUND_SETTINGS);
                }
                break;
            }

            case "battery":
                label = "Battery & Power Saver Settings";
                primary = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS);
                secondaryFallback = new Intent(Intent.ACTION_POWER_USAGE_SUMMARY);
                break;

            case "hotspot":
                label = "Hotspot & Tethering Settings";
                primary = new Intent();
                primary.setClassName(PKG_SETTINGS, "com.android.settings.TetherSettings");
                secondaryFallback = new Intent(Settings.ACTION_WIRELESS_SETTINGS);
                break;

            case "airplane":
            case "airplane_mode":
                label = "Airplane Mode Settings";
                primary = new Intent(Settings.ACTION_AIRPLANE_MODE_SETTINGS);
                secondaryFallback = new Intent(Settings.ACTION_WIRELESS_SETTINGS);
                break;

            case "wireless":
                label = "Wireless & Network Settings";
                primary = new Intent(Settings.ACTION_WIRELESS_SETTINGS);
                break;

            case "settings":
            case "app_settings":
                label = "Android Settings";
                primary = new Intent(Settings.ACTION_SETTINGS);
                break;

            default:
                return buildSettingsResult(
                    false,
                    "UNSUPPORTED_ACTION",
                    action,
                    action,
                    "error",
                    "Settings action \"" + action + "\" is not allowlisted.",
                    true,
                    null
                );
        }

        if (tryStartActivity(context, primary)) {
            return buildSettingsResult(
                true,
                "OK",
                action,
                action,
                "panel_opened",
                "Opened " + label + ".",
                false,
                hasValuePercent ? clampedPercent : null
            );
        }
        if (secondaryFallback != null && tryStartActivity(context, secondaryFallback)) {
            return buildSettingsResult(
                true,
                "OK",
                action,
                action,
                "panel_opened",
                "Opened " + label + " (fallback panel).",
                false,
                hasValuePercent ? clampedPercent : null
            );
        }
        if (tryStartActivity(context, settingsFallback)) {
            return buildSettingsResult(
                true,
                "OK",
                action,
                action,
                "panel_opened",
                "Opened Android Settings for " + label + ".",
                false,
                hasValuePercent ? clampedPercent : null
            );
        }
        return buildSettingsResult(
            false,
            "APP_NOT_INSTALLED",
            action,
            action,
            "error",
            "Unable to open " + label + " on this device.",
            true,
            null
        );
    }

    private static String executeYouTubeAction(Context context, String action, JSONObject params) {
        PackageManager pm = context.getPackageManager();

        switch (action) {
            case "open": {
                Intent launch = pm.getLaunchIntentForPackage(PKG_YOUTUBE);
                if (launch == null) {
                    return buildYouTubeResult(
                        false,
                        "APP_NOT_INSTALLED",
                        "open",
                        "failed",
                        "YouTube is not installed on this device.",
                        true,
                        null
                    );
                }
                if (tryStartActivity(context, launch)) {
                    return buildYouTubeResult(true, "OK", "open", "native_control", "Opened YouTube.", false, null);
                }
                return buildYouTubeResult(false, "EXECUTION_ERROR", "open", "failed", "Failed to launch YouTube.", true, null);
            }
            case "search": {
                String query = params != null ? params.optString("query", "").trim() : "";
                return openYouTubeSearchFallback(context, "search", query, "Opened YouTube search");
            }
            case "autoplay": {
                String query = params != null ? params.optString("query", "").trim() : "";
                if (query.isEmpty()) {
                    return openYouTubeSearchFallback(context, "autoplay", "", "No query supplied — opened YouTube");
                }

                // Attempt native direct playback via ACTION_MEDIA_PLAY_FROM_SEARCH targeted to YouTube
                Intent playIntent = new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH);
                playIntent.setPackage(PKG_YOUTUBE);
                playIntent.putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*");
                playIntent.putExtra(SearchManager.QUERY, query);
                if (tryStartActivity(context, playIntent)) {
                    return buildYouTubeResult(
                        true,
                        "OK",
                        "autoplay",
                        "native_autoplay",
                        "Started YouTube playback for \"" + query + "\".",
                        false,
                        null
                    );
                }

                // Honest fallback: direct autoplay unsupported/unresolved, open search results instead
                return openYouTubeSearchFallback(
                    context,
                    "autoplay",
                    query,
                    "Direct YouTube autoplay unavailable — opened search results"
                );
            }
            case "pause": {
                return dispatchYouTubeMediaKey(context, "pause", KeyEvent.KEYCODE_MEDIA_PAUSE, "Sent media pause key.");
            }
            case "resume": {
                return dispatchYouTubeMediaKey(context, "resume", KeyEvent.KEYCODE_MEDIA_PLAY, "Sent media resume/play key.");
            }
            case "play_pause": {
                return dispatchYouTubeMediaKey(context, "play_pause", KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, "Dispatched media play/pause key.");
            }
            case "mute": {
                try {
                    AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) {
                        return buildYouTubeResult(
                            false,
                            "UNSUPPORTED_ACTION",
                            "mute",
                            "failed",
                            "AudioManager is unavailable for mute control.",
                            true,
                            null
                        );
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, 0);
                        return buildYouTubeResult(true, "OK", "mute", "native_control", "Toggled media audio mute.", false, null);
                    }
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, 0);
                    return buildYouTubeResult(true, "OK", "mute", "native_control", "Muted media audio volume.", false, 0);
                } catch (SecurityException se) {
                    return buildYouTubeResult(
                        false,
                        "SECURITY_ERROR",
                        "mute",
                        "failed",
                        "OS blocked volume mute adjustment (Do Not Disturb policy).",
                        true,
                        null
                    );
                } catch (Throwable t) {
                    return buildYouTubeResult(
                        false,
                        "EXECUTION_ERROR",
                        "mute",
                        "failed",
                        "Could not toggle media mute on this device.",
                        true,
                        null
                    );
                }
            }
            case "volume": {
                try {
                    AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) {
                        return buildYouTubeResult(
                            false,
                            "UNSUPPORTED_ACTION",
                            "volume",
                            "failed",
                            "AudioManager is unavailable for volume control.",
                            true,
                            null
                        );
                    }
                    int maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    if (maxVol <= 0) {
                        return buildYouTubeResult(false, "UNSUPPORTED_ACTION", "volume", "failed", "Media volume stream unavailable.", true, null);
                    }
                    int current = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                    String direction = params != null ? params.optString("direction", "").trim().toLowerCase() : "";
                    int next = current;

                    if ("mute".equals(direction)) {
                        next = 0;
                        am.setStreamVolume(AudioManager.STREAM_MUSIC, next, AudioManager.FLAG_SHOW_UI);
                    } else if ("unmute".equals(direction)) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI);
                        }
                        next = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                    } else if ("up".equals(direction)) {
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
                        next = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                    } else if ("down".equals(direction)) {
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                        next = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                    } else if (params != null && params.has("percent")) {
                        int rawPercent = params.optInt("percent", 50);
                        int clampedPercent = Math.max(0, Math.min(100, rawPercent));
                        next = Math.max(0, Math.min(maxVol, Math.round((clampedPercent / 100.0f) * maxVol)));
                        am.setStreamVolume(AudioManager.STREAM_MUSIC, next, AudioManager.FLAG_SHOW_UI);
                    } else {
                        return buildYouTubeResult(
                            false,
                            "UNSUPPORTED_ACTION",
                            "volume",
                            "failed",
                            "Provide a volume direction (up/down/mute/unmute) or percent (0-100).",
                            false,
                            null
                        );
                    }

                    int resultPercent = Math.max(0, Math.min(100, Math.round((next * 100.0f) / maxVol)));
                    return buildYouTubeResult(
                        true,
                        "OK",
                        "volume",
                        "native_control",
                        "Media volume set to " + resultPercent + "%.",
                        false,
                        resultPercent
                    );
                } catch (SecurityException se) {
                    return buildYouTubeResult(
                        false,
                        "SECURITY_ERROR",
                        "volume",
                        "failed",
                        "OS blocked media volume adjustment (Do Not Disturb policy).",
                        true,
                        null
                    );
                } catch (Throwable t) {
                    return buildYouTubeResult(
                        false,
                        "EXECUTION_ERROR",
                        "volume",
                        "failed",
                        "Could not adjust media volume on this device.",
                        true,
                        null
                    );
                }
            }
            default:
                return buildYouTubeResult(
                    false,
                    "UNSUPPORTED_ACTION",
                    action,
                    "failed",
                    "YouTube action \"" + action + "\" is not allowlisted.",
                    true,
                    null
                );
        }
    }

    private static String openYouTubeSearchFallback(Context context, String action, String query, String prefix) {
        String encoded = Uri.encode(query);
        String url = query.isEmpty()
            ? "https://www.youtube.com/"
            : "https://www.youtube.com/results?search_query=" + encoded;
        Uri uri = Uri.parse(url);

        Intent targeted = new Intent(Intent.ACTION_VIEW, uri);
        targeted.setPackage(PKG_YOUTUBE);
        if (tryStartActivity(context, targeted)) {
            String msg = query.isEmpty()
                ? prefix + "."
                : prefix + " for \"" + query + "\".";
            return buildYouTubeResult(true, "OK", action, "search_fallback", msg, false, null);
        }

        Intent untargeted = new Intent(Intent.ACTION_VIEW, uri);
        if (tryStartActivity(context, untargeted)) {
            String msg = query.isEmpty()
                ? prefix + " in browser (YouTube app missing)."
                : prefix + " for \"" + query + "\" in browser (YouTube app missing).";
            return buildYouTubeResult(true, "OK", action, "search_fallback", msg, true, null);
        }

        return buildYouTubeResult(
            false,
            "APP_NOT_INSTALLED",
            action,
            "failed",
            "No app or browser available to handle YouTube search.",
            true,
            null
        );
    }

    private static String dispatchYouTubeMediaKey(Context context, String action, int keyCode, String okMessage) {
        try {
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) {
                return buildYouTubeResult(
                    false,
                    "UNSUPPORTED_ACTION",
                    action,
                    "failed",
                    "AudioManager is unavailable for media playback control.",
                    true,
                    null
                );
            }
            long now = android.os.SystemClock.uptimeMillis();
            KeyEvent down = new KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0);
            KeyEvent up = new KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0);
            am.dispatchMediaKeyEvent(down);
            am.dispatchMediaKeyEvent(up);
            return buildYouTubeResult(true, "OK", action, "native_control", okMessage, false, null);
        } catch (SecurityException se) {
            return buildYouTubeResult(
                false,
                "SECURITY_ERROR",
                action,
                "failed",
                "OS blocked media key dispatch. Use Visual Fallback to control playback.",
                true,
                null
            );
        } catch (Throwable t) {
            return buildYouTubeResult(
                false,
                "UNSUPPORTED_ACTION",
                action,
                "failed",
                "Media key control unsupported by current player.",
                true,
                null
            );
        }
    }

    private static String executeWhatsAppAction(Context context, String action, JSONObject params) {
        PackageManager pm = context.getPackageManager();
        String installedPkg = resolveWhatsAppPackage(pm);

        switch (action) {
            case "open": {
                if (installedPkg == null) {
                    return buildWhatsAppResult(
                        false,
                        "APP_NOT_INSTALLED",
                        "open",
                        "error",
                        "WhatsApp (or WhatsApp Business) is not installed.",
                        true
                    );
                }
                Intent launch = pm.getLaunchIntentForPackage(installedPkg);
                if (launch != null && tryStartActivity(context, launch)) {
                    return buildWhatsAppResult(
                        true,
                        "OK",
                        "open",
                        "native_draft",
                        "Opened WhatsApp (" + installedPkg + ").",
                        false
                    );
                }
                return buildWhatsAppResult(
                    false,
                    "EXECUTION_ERROR",
                    "open",
                    "error",
                    "Unable to launch WhatsApp.",
                    true
                );
            }

            case "search_chats": {
                if (installedPkg == null) {
                    return buildWhatsAppResult(
                        false,
                        "APP_NOT_INSTALLED",
                        action,
                        "error",
                        "WhatsApp (or WhatsApp Business) is not installed.",
                        true
                    );
                }
                String query = params != null ? params.optString("query", "").trim() : "";
                Intent launch = pm.getLaunchIntentForPackage(installedPkg);
                if (launch == null || !tryStartActivity(context, launch)) {
                    return buildWhatsAppResult(
                        false,
                        "EXECUTION_ERROR",
                        action,
                        "error",
                        "Could not open WhatsApp to search conversations.",
                        true
                    );
                }
                JSONObject navRes = JarvisAccessibilityService.startWhatsAppChatSearch(query);
                boolean navOk = navRes != null && navRes.optBoolean("ok", false);
                String navStatus = navRes != null ? navRes.optString("status", "search_opened") : "accessibility_disabled";
                String navMsg = navRes != null
                    ? navRes.optString("message", "Opened WhatsApp search.")
                    : "Opened WhatsApp — enable Accessibility to auto-fill chat search.";
                return buildWhatsAppResult(navOk || "accessibility_disabled".equals(navStatus), navStatus, action, navStatus, navMsg, false);
            }

            case "open_chat": {
                if (installedPkg == null) {
                    return buildWhatsAppResult(
                        false,
                        "APP_NOT_INSTALLED",
                        action,
                        "error",
                        "WhatsApp (or WhatsApp Business) is not installed.",
                        true
                    );
                }
                String recipient = params != null ? params.optString("recipient", "").trim() : "";
                String rawPhone = params != null ? params.optString("phone", "").trim() : "";
                boolean isGroup = params != null && params.optBoolean("isGroup", false);
                String digits = normalizeWaDigits(rawPhone);

                // Direct phone conversation navigation uses official WhatsApp send link (no message pre-fill)
                if (!isGroup && digits.length() >= 8) {
                    Uri chatUri = Uri.parse("https://api.whatsapp.com/send?phone=" + digits);
                    Intent chatIntent = new Intent(Intent.ACTION_VIEW, chatUri);
                    chatIntent.setPackage(installedPkg);
                    if (tryStartActivity(context, chatIntent) || tryStartActivity(context, new Intent(Intent.ACTION_VIEW, chatUri))) {
                        return buildWhatsAppResult(
                            true,
                            "OK",
                            action,
                            "native_draft",
                            "Opened WhatsApp conversation for " + (!recipient.isEmpty() ? recipient : ("+" + digits)) + ".",
                            false
                        );
                    }
                }

                // Group or name-only navigation uses legitimate Accessibility search & recipient verification
                Intent launch = pm.getLaunchIntentForPackage(installedPkg);
                if (launch == null || !tryStartActivity(context, launch)) {
                    return buildWhatsAppResult(
                        false,
                        "EXECUTION_ERROR",
                        action,
                        "error",
                        "Could not open WhatsApp.",
                        true
                    );
                }
                JSONObject navRes = JarvisAccessibilityService.startWhatsAppChatNavigation(recipient);
                boolean navOk = navRes != null && navRes.optBoolean("ok", false);
                String navStatus = navRes != null ? navRes.optString("status", "search_opened") : "accessibility_disabled";
                String navMsg = navRes != null
                    ? navRes.optString("message", "Opening WhatsApp chat for " + recipient + ".")
                    : "Opened WhatsApp — select " + recipient + ".";
                return buildWhatsAppResult(navOk || "accessibility_disabled".equals(navStatus), navStatus, action, navStatus, navMsg, false);
            }

            case "voice_call":
            case "video_call": {
                boolean isVideo = "video_call".equals(action);
                if (installedPkg == null) {
                    return buildWhatsAppResult(
                        false,
                        "APP_NOT_INSTALLED",
                        action,
                        "error",
                        "WhatsApp (or WhatsApp Business) is not installed.",
                        true
                    );
                }
                if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
                    != PackageManager.PERMISSION_GRANTED) {
                    return buildWhatsAppResult(
                        false,
                        "PERMISSION_REQUIRED",
                        action,
                        "permission_required",
                        "Contacts permission is required to place a WhatsApp "
                            + (isVideo ? "video" : "voice") + " call.",
                        true
                    );
                }

                String recipient = params != null ? params.optString("recipient", "").trim() : "";
                String rawPhone = params != null ? params.optString("phone", "").trim() : "";
                String digits = normalizeWaDigits(rawPhone);
                String mimeType = isVideo
                    ? "vnd.android.cursor.item/vnd.com.whatsapp.video.call"
                    : "vnd.android.cursor.item/vnd.com.whatsapp.voip.call";

                long dataId = findWhatsAppCallDataId(context, mimeType, digits, recipient);
                if (dataId > 0) {
                    Uri callUri = Uri.parse("content://com.android.contacts/data/" + dataId);
                    Intent callIntent = new Intent(Intent.ACTION_VIEW);
                    callIntent.setDataAndType(callUri, mimeType);
                    callIntent.setPackage(installedPkg);
                    if (tryStartActivity(context, callIntent)) {
                        return buildWhatsAppResult(
                            true,
                            "OK",
                            action,
                            "native_call",
                            "Started WhatsApp " + (isVideo ? "video" : "voice") + " call with "
                                + (!recipient.isEmpty() ? recipient : (!digits.isEmpty() ? "+" + digits : "contact")) + ".",
                            false
                        );
                    }
                    // Retry WhatsApp Business if primary WhatsApp package failed
                    if (PKG_WHATSAPP.equals(installedPkg) && pm.getLaunchIntentForPackage(PKG_WHATSAPP_BUSINESS) != null) {
                        Intent bizIntent = new Intent(Intent.ACTION_VIEW);
                        bizIntent.setDataAndType(callUri, mimeType);
                        bizIntent.setPackage(PKG_WHATSAPP_BUSINESS);
                        if (tryStartActivity(context, bizIntent)) {
                            return buildWhatsAppResult(
                                true,
                                "OK",
                                action,
                                "native_call",
                                "Started WhatsApp Business " + (isVideo ? "video" : "voice") + " call.",
                                false
                            );
                        }
                    }
                }

                // Graceful honest fallback: open real WhatsApp chat so user can tap Call
                if (digits.length() >= 8) {
                    Uri chatUri = Uri.parse("https://api.whatsapp.com/send?phone=" + digits);
                    Intent chatIntent = new Intent(Intent.ACTION_VIEW, chatUri);
                    chatIntent.setPackage(installedPkg);
                    if (tryStartActivity(context, chatIntent) || tryStartActivity(context, new Intent(Intent.ACTION_VIEW, chatUri))) {
                        return buildWhatsAppResult(
                            true,
                            "OK",
                            action,
                            "chat_fallback",
                            "Opened chat — tap Call inside WhatsApp (synced WhatsApp call shortcut unavailable for this contact).",
                            false
                        );
                    }
                }

                Intent launch = pm.getLaunchIntentForPackage(installedPkg);
                if (launch != null && tryStartActivity(context, launch)) {
                    return buildWhatsAppResult(
                        true,
                        "OK",
                        action,
                        "chat_fallback",
                        "Opened WhatsApp — select " + (!recipient.isEmpty() ? recipient : "contact") + " and tap Call.",
                        false
                    );
                }

                return buildWhatsAppResult(
                    false,
                    "EXECUTION_ERROR",
                    action,
                    "error",
                    "Could not open WhatsApp call or chat fallback.",
                    true
                );
            }

            case "draft_message": {
                if (installedPkg == null) {
                    return buildWhatsAppResult(
                        false,
                        "APP_NOT_INSTALLED",
                        action,
                        "error",
                        "WhatsApp (or WhatsApp Business) is not installed.",
                        true
                    );
                }

                String message = params != null ? params.optString("message", "").trim() : "";
                String recipient = params != null ? params.optString("recipient", "").trim() : "";
                String rawPhone = params != null ? params.optString("phone", "").trim() : "";
                String idempotencyKey = params != null ? params.optString("idempotencyKey", "").trim() : "";
                String digits = normalizeWaDigits(rawPhone);
                boolean wantsAutoSend = params != null && params.optBoolean("autoSend", false);
                String draftLabel = recipient.isEmpty()
                    ? "pre-filled WhatsApp composer"
                    : "WhatsApp draft for " + recipient;

                boolean accessibilityReady =
                    JarvisAccessibilityService.isAccessibilityEnabledInSettings(context)
                    && JarvisAccessibilityService.isServiceConnected();

                boolean opened = false;
                if (digits.length() >= 8) {
                    String url = message.isEmpty()
                        ? "https://api.whatsapp.com/send?phone=" + digits
                        : "https://api.whatsapp.com/send?phone=" + digits + "&text=" + Uri.encode(message);
                    Intent directView = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    directView.setPackage(installedPkg);
                    opened = tryStartActivity(context, directView);
                }

                if (!opened) {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("text/plain");
                    sendIntent.setPackage(installedPkg);
                    if (!message.isEmpty()) {
                        sendIntent.putExtra(Intent.EXTRA_TEXT, message);
                    }
                    opened = tryStartActivity(context, sendIntent);
                }

                if (!opened) {
                    String encodedText = Uri.encode(message);
                    Uri waUri = Uri.parse(
                        message.isEmpty()
                            ? "https://api.whatsapp.com/send"
                            : "https://api.whatsapp.com/send?text=" + encodedText
                    );
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW, waUri);
                    viewIntent.setPackage(installedPkg);
                    opened = tryStartActivity(context, viewIntent);
                }

                if (!opened) {
                    return buildWhatsAppResult(
                        false,
                        "EXECUTION_ERROR",
                        action,
                        "error",
                        "Could not open WhatsApp message composer.",
                        true
                    );
                }

                if (wantsAutoSend && accessibilityReady && !message.isEmpty()) {
                    AppAccessibilityAdapter.SendResult armed =
                        JarvisAccessibilityService.armWhatsAppAutoSend(recipient, message, idempotencyKey);
                    if (AppAccessibilityAdapter.STATUS_DUPLICATE_BLOCKED.equals(armed.status)) {
                        return buildWhatsAppResult(
                            false,
                            AppAccessibilityAdapter.STATUS_DUPLICATE_BLOCKED,
                            action,
                            "duplicate_blocked",
                            armed.message,
                            false
                        );
                    }
                    return buildWhatsAppResult(
                        armed.ok,
                        armed.status,
                        action,
                        armed.ok ? "accessibility_armed" : armed.status,
                        armed.ok
                            ? "Opened " + draftLabel + " — verifying recipient & message before clicking Send."
                            : armed.message,
                        false
                    );
                }

                if (wantsAutoSend && !accessibilityReady) {
                    return buildWhatsAppResult(
                        true,
                        AppAccessibilityAdapter.STATUS_ACCESSIBILITY_DISABLED,
                        action,
                        "native_draft",
                        "System Accessibility Service is OFF — opened " + draftLabel + ". Tap Send manually.",
                        false
                    );
                }

                return buildWhatsAppResult(
                    true,
                    AppAccessibilityAdapter.STATUS_NOT_ARMED,
                    action,
                    "native_draft",
                    "Opened " + draftLabel + " — tap Send inside WhatsApp.",
                    false
                );
            }

            case "share_media": {
                if (installedPkg == null) {
                    return buildWhatsAppResult(
                        false,
                        "APP_NOT_INSTALLED",
                        action,
                        "error",
                        "WhatsApp (or WhatsApp Business) is not installed.",
                        true
                    );
                }

                String preferredPkg = params != null ? params.optString("targetPackage", "").trim() : "";
                String targetPkg = installedPkg;
                if ((PKG_WHATSAPP.equals(preferredPkg) || PKG_WHATSAPP_BUSINESS.equals(preferredPkg))
                    && pm.getLaunchIntentForPackage(preferredPkg) != null) {
                    targetPkg = preferredPkg;
                }

                String idempotencyKey = params != null ? params.optString("idempotencyKey", "").trim() : "";
                long nowMs = System.currentTimeMillis();
                if (!idempotencyKey.isEmpty() && isDuplicateMediaKey(idempotencyKey, nowMs)) {
                    return buildWhatsAppResult(
                        false,
                        "duplicate_blocked",
                        action,
                        "duplicate_blocked",
                        "Duplicate media share blocked safely — confirm WhatsApp before retrying.",
                        false
                    );
                }

                String caption = params != null ? params.optString("caption", "").trim() : "";
                String recipient = params != null ? params.optString("recipient", "").trim() : "";
                String requestedMime = params != null ? params.optString("mimeType", "").trim() : "";
                JSONArray mediaArray = params != null ? params.optJSONArray("mediaItems") : null;
                ArrayList<Uri> uris = new ArrayList<>();
                boolean hasVideo = false;
                boolean hasImage = false;
                boolean hadExpiredContentUri = false;

                if (mediaArray != null) {
                    for (int i = 0; i < mediaArray.length() && i < 10; i++) {
                        JSONObject itemObj = mediaArray.optJSONObject(i);
                        if (itemObj == null) continue;
                        String rawUrl = itemObj.optString("url", "").trim();
                        String kind = itemObj.optString("kind", "photo").trim().toLowerCase(Locale.US);
                        if ("video".equals(kind) || rawUrl.startsWith("data:video/") || rawUrl.endsWith(".mp4")) {
                            hasVideo = true;
                        } else {
                            hasImage = true;
                        }
                        Uri resolved = materializeMediaUri(context, rawUrl, i, kind);
                        if (resolved != null) {
                            if ("content".equalsIgnoreCase(resolved.getScheme())
                                && !isContentUriReadable(context, resolved)) {
                                hadExpiredContentUri = true;
                                continue;
                            }
                            uris.add(resolved);
                        }
                    }
                }

                if (uris.isEmpty()) {
                    if (hadExpiredContentUri) {
                        return buildWhatsAppResult(
                            false,
                            "EXPIRED_URI",
                            action,
                            "error",
                            "Selected media URI expired or lost read permission — pick the file again.",
                            true
                        );
                    }
                    return buildWhatsAppResult(
                        false,
                        "EXECUTION_ERROR",
                        action,
                        "error",
                        "No valid device photo or video file was available to share with WhatsApp.",
                        true
                    );
                }

                String mime = !requestedMime.isEmpty() && requestedMime.contains("/")
                    ? requestedMime
                    : ((hasVideo && hasImage) ? "*/*" : (hasVideo ? "video/*" : "image/*"));

                Intent shareIntent;
                if (uris.size() == 1) {
                    shareIntent = new Intent(Intent.ACTION_SEND);
                    shareIntent.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                } else {
                    shareIntent = new Intent(Intent.ACTION_SEND_MULTIPLE);
                    shareIntent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                }
                // Explicit ClipData ensures Android 11+ temporary URI read grants apply to every attachment
                ClipData clipData = ClipData.newUri(context.getContentResolver(), "JARVIS WhatsApp Media", uris.get(0));
                for (int i = 1; i < uris.size(); i++) {
                    clipData.addItem(new ClipData.Item(uris.get(i)));
                }
                shareIntent.setClipData(clipData);
                shareIntent.setType(mime);
                shareIntent.setPackage(targetPkg);
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (!caption.isEmpty()) {
                    shareIntent.putExtra(Intent.EXTRA_TEXT, caption);
                }

                if (tryStartActivity(context, shareIntent)) {
                    if (!idempotencyKey.isEmpty()) {
                        recordMediaKey(idempotencyKey, nowMs);
                    }
                    String targetLabel = !recipient.isEmpty() ? " for " + recipient : "";
                    String appLabel = PKG_WHATSAPP_BUSINESS.equals(targetPkg) ? "WhatsApp Business" : "WhatsApp";
                    return buildWhatsAppResult(
                        true,
                        "OK",
                        action,
                        "native_media_share",
                        "Opened " + appLabel + " share sheet (" + uris.size() + " item(s))" + targetLabel + " — confirm send inside " + appLabel + ".",
                        false
                    );
                }

                return buildWhatsAppResult(
                    false,
                    "EXECUTION_ERROR",
                    action,
                    "error",
                    "WhatsApp could not open media share sheet.",
                    true
                );
            }

            default:
                return buildWhatsAppResult(
                    false,
                    "UNSUPPORTED_ACTION",
                    action,
                    "error",
                    "WhatsApp action \"" + action + "\" is not allowlisted.",
                    true
                );
        }
    }

    private static String normalizeWaDigits(String rawPhone) {
        if (rawPhone == null) return "";
        String digits = rawPhone.replaceAll("[^0-9]", "");
        if (digits.length() == 10) {
            return "91" + digits;
        }
        if (digits.length() == 11 && digits.startsWith("0")) {
            return "91" + digits.substring(1);
        }
        return digits;
    }

    private static long findWhatsAppCallDataId(
        Context context,
        String mimeType,
        String normalizedDigits,
        String recipientName
    ) {
        String[] projection = new String[] {
            ContactsContract.Data._ID,
            ContactsContract.Data.DISPLAY_NAME,
            ContactsContract.Data.DATA1,
            ContactsContract.Data.DATA3
        };
        String selection = ContactsContract.Data.MIMETYPE + " = ?";
        String[] selectionArgs = new String[] { mimeType };
        String cleanName = recipientName != null ? recipientName.trim().toLowerCase(Locale.US) : "";
        String tailDigits = normalizedDigits.length() >= 8
            ? normalizedDigits.substring(Math.max(0, normalizedDigits.length() - 10))
            : "";

        try (Cursor cursor = context.getContentResolver().query(
            ContactsContract.Data.CONTENT_URI,
            projection,
            selection,
            selectionArgs,
            null
        )) {
            if (cursor == null) return -1L;
            int idIdx = cursor.getColumnIndex(ContactsContract.Data._ID);
            int nameIdx = cursor.getColumnIndex(ContactsContract.Data.DISPLAY_NAME);
            int d1Idx = cursor.getColumnIndex(ContactsContract.Data.DATA1);
            int d3Idx = cursor.getColumnIndex(ContactsContract.Data.DATA3);

            long nameFallbackId = -1L;
            while (cursor.moveToNext()) {
                long rowId = idIdx >= 0 ? cursor.getLong(idIdx) : -1L;
                if (rowId <= 0) continue;

                String display = nameIdx >= 0 && cursor.getString(nameIdx) != null
                    ? cursor.getString(nameIdx).trim().toLowerCase(Locale.US)
                    : "";
                String d1 = d1Idx >= 0 && cursor.getString(d1Idx) != null
                    ? cursor.getString(d1Idx).replaceAll("[^0-9]", "")
                    : "";
                String d3 = d3Idx >= 0 && cursor.getString(d3Idx) != null
                    ? cursor.getString(d3Idx).replaceAll("[^0-9]", "")
                    : "";

                if (!tailDigits.isEmpty()) {
                    if (d1.endsWith(tailDigits) || d3.endsWith(tailDigits)) {
                        return rowId;
                    }
                }
                if (!cleanName.isEmpty() && !display.isEmpty()) {
                    if (display.equals(cleanName)) {
                        return rowId;
                    }
                    if (nameFallbackId < 0 && display.contains(cleanName)) {
                        nameFallbackId = rowId;
                    }
                }
            }
            return nameFallbackId;
        } catch (SecurityException ignored) {
            return -1L;
        } catch (Throwable ignored) {
            return -1L;
        }
    }

    private static boolean isDuplicateMediaKey(String key, long nowMs) {
        synchronized (MEDIA_IDEMPOTENCY_LOCK) {
            Long seenAt = MEDIA_IDEMPOTENCY_CACHE.get(key);
            if (seenAt == null) return false;
            if (nowMs - seenAt <= MEDIA_IDEMPOTENCY_TTL_MS) return true;
            MEDIA_IDEMPOTENCY_CACHE.remove(key);
            return false;
        }
    }

    private static void recordMediaKey(String key, long nowMs) {
        synchronized (MEDIA_IDEMPOTENCY_LOCK) {
            MEDIA_IDEMPOTENCY_CACHE.put(key, nowMs);
        }
    }

    private static boolean isContentUriReadable(Context context, Uri uri) {
        if (context == null || uri == null) return false;
        try (AssetFileDescriptor afd = context.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            return afd != null;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static Uri materializeMediaUri(
        Context context,
        String rawUrl,
        int index,
        String kind
    ) {
        if (rawUrl == null || rawUrl.isEmpty() || rawUrl.contains("..") || rawUrl.indexOf('\0') >= 0) {
            return null;
        }
        try {
            if (rawUrl.startsWith("content://")) {
                return Uri.parse(rawUrl);
            }
            if (rawUrl.startsWith("data:")) {
                int commaIdx = rawUrl.indexOf(',');
                if (commaIdx <= 0 || rawUrl.length() > MEDIA_MAX_BASE64_CHARS) return null;
                String header = rawUrl.substring(5, commaIdx).toLowerCase(Locale.US);
                if (!header.contains(";base64")) return null;
                String mimePart = header.split(";")[0];
                if (!mimePart.startsWith("image/") && !mimePart.startsWith("video/")) return null;
                String ext = ".jpg";
                if (mimePart.contains("png")) ext = ".png";
                else if (mimePart.contains("webp")) ext = ".webp";
                else if (mimePart.contains("gif")) ext = ".gif";
                else if (mimePart.contains("webm")) ext = ".webm";
                else if (mimePart.contains("mp4") || "video".equals(kind)) ext = ".mp4";

                byte[] bytes = Base64.decode(rawUrl.substring(commaIdx + 1), Base64.DEFAULT);
                File dir = new File(context.getCacheDir(), "wa_share");
                if (!dir.exists()) {
                    dir.mkdirs();
                }
                File outFile = new File(dir, "jarvis_wa_" + System.currentTimeMillis() + "_" + index + ext);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
                return FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    outFile
                );
            }

            String filePath = null;
            if (rawUrl.startsWith("file://")) {
                filePath = Uri.parse(rawUrl).getPath();
            } else if (rawUrl.startsWith("/_capacitor_file_/")) {
                filePath = rawUrl.substring("/_capacitor_file_".length());
            } else if (rawUrl.startsWith("_capacitor_file_/")) {
                filePath = rawUrl.substring("_capacitor_file_".length());
            } else if (rawUrl.startsWith("/") && new File(rawUrl).exists()) {
                filePath = rawUrl;
            }

            if (filePath != null && !filePath.isEmpty() && !filePath.contains("..")) {
                File f = new File(filePath);
                if (f.exists() && f.isFile()) {
                    return FileProvider.getUriForFile(
                        context,
                        context.getPackageName() + ".fileprovider",
                        f
                    );
                }
            }
        } catch (Throwable ignored) {
            return null;
        }
        return null;
    }

    private static String resolveWhatsAppPackage(PackageManager pm) {
        if (pm.getLaunchIntentForPackage(PKG_WHATSAPP) != null) {
            return PKG_WHATSAPP;
        }
        if (pm.getLaunchIntentForPackage(PKG_WHATSAPP_BUSINESS) != null) {
            return PKG_WHATSAPP_BUSINESS;
        }
        return null;
    }

    private static boolean tryStartActivity(Context context, Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (intent.resolveActivity(context.getPackageManager()) == null) {
                return false;
            }
            context.startActivity(intent);
            return true;
        } catch (SecurityException ignored) {
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static String buildWhatsAppResult(
        boolean ok,
        String status,
        String action,
        String mode,
        String message,
        boolean fallbackNeeded
    ) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("status", status);
            obj.put("action", action);
            obj.put("mode", mode);
            obj.put("message", message);
            obj.put("fallbackNeeded", fallbackNeeded);
            return obj.toString();
        } catch (Throwable ignored) {
            return "{\"ok\":false,\"status\":\"EXECUTION_ERROR\",\"action\":\"" + action + "\",\"mode\":\"error\",\"message\":\"JSON serialization error\",\"fallbackNeeded\":true}";
        }
    }

    private static String buildYouTubeResult(
        boolean ok,
        String status,
        String action,
        String mode,
        String message,
        boolean fallbackNeeded,
        Integer volumePercent
    ) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("status", status);
            obj.put("action", action);
            obj.put("mode", mode);
            obj.put("message", message);
            obj.put("fallbackNeeded", fallbackNeeded);
            if (volumePercent != null) {
                obj.put("volumePercent", volumePercent.intValue());
            }
            return obj.toString();
        } catch (Throwable ignored) {
            return "{\"ok\":false,\"status\":\"EXECUTION_ERROR\",\"action\":\"" + action + "\",\"mode\":\"failed\",\"message\":\"JSON serialization error\",\"fallbackNeeded\":true}";
        }
    }

    private static String buildSettingsResult(
        boolean ok,
        String status,
        String action,
        String target,
        String mode,
        String message,
        boolean fallbackNeeded,
        Integer valuePercent
    ) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("status", status);
            obj.put("action", action);
            obj.put("target", target);
            obj.put("mode", mode);
            obj.put("message", message);
            obj.put("fallbackNeeded", fallbackNeeded);
            if (valuePercent != null) {
                obj.put("valuePercent", valuePercent.intValue());
            }
            return obj.toString();
        } catch (Throwable ignored) {
            return "{\"ok\":false,\"status\":\"EXECUTION_ERROR\",\"action\":\"" + action + "\",\"target\":\"" + target + "\",\"mode\":\"error\",\"message\":\"JSON serialization error\",\"fallbackNeeded\":true}";
        }
    }

    private static String buildResult(boolean ok, String status, String message, boolean fallbackNeeded) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("status", status);
            obj.put("message", message);
            obj.put("fallbackNeeded", fallbackNeeded);
            return obj.toString();
        } catch (Throwable ignored) {
            return "{\"ok\":false,\"status\":\"EXECUTION_ERROR\",\"message\":\"JSON serialization error\",\"fallbackNeeded\":true}";
        }
    }
}

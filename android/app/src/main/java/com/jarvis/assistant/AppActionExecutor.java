package com.jarvis.assistant;

import android.app.NotificationManager;
import android.app.SearchManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.KeyEvent;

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
                    return buildResult(
                        false,
                        "APP_NOT_INSTALLED",
                        "WhatsApp (or WhatsApp Business) is not installed.",
                        true
                    );
                }
                Intent launch = pm.getLaunchIntentForPackage(installedPkg);
                if (launch != null && tryStartActivity(context, launch)) {
                    return buildResult(true, "OK", "Opened WhatsApp (" + installedPkg + ").", false);
                }
                return buildResult(false, "EXECUTION_ERROR", "Unable to launch WhatsApp.", true);
            }
            case "draft_message": {
                if (installedPkg == null) {
                    return buildResult(
                        false,
                        "APP_NOT_INSTALLED",
                        "WhatsApp (or WhatsApp Business) is not installed.",
                        true
                    );
                }

                String message = params != null ? params.optString("message", "").trim() : "";
                String recipient = params != null ? params.optString("recipient", "").trim() : "";
                String draftLabel = recipient.isEmpty()
                    ? "pre-filled WhatsApp composer"
                    : "WhatsApp draft for " + recipient + " (select contact & tap Send manually)";

                // Prefer ACTION_SEND text/plain directly to WhatsApp so it ALWAYS pre-fills without auto-sending
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType("text/plain");
                sendIntent.setPackage(installedPkg);
                if (!message.isEmpty()) {
                    sendIntent.putExtra(Intent.EXTRA_TEXT, message);
                }
                if (tryStartActivity(context, sendIntent)) {
                    return buildResult(
                        true,
                        "OK",
                        "Opened " + draftLabel + ". Auto-send is disabled by safety policy.",
                        false
                    );
                }

                // Fallback to official wa.me / api.whatsapp.com deep link (still opens composer only)
                String encodedText = Uri.encode(message);
                Uri waUri = Uri.parse(
                    message.isEmpty()
                        ? "https://api.whatsapp.com/send"
                        : "https://api.whatsapp.com/send?text=" + encodedText
                );
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, waUri);
                viewIntent.setPackage(installedPkg);
                if (tryStartActivity(context, viewIntent)) {
                    return buildResult(
                        true,
                        "OK",
                        "Opened " + draftLabel + " via deep link. Auto-send is disabled by safety policy.",
                        false
                    );
                }

                return buildResult(
                    false,
                    "EXECUTION_ERROR",
                    "Could not open WhatsApp message composer.",
                    true
                );
            }
            default:
                // Never implement delete-chat or silent background send
                return buildResult(
                    false,
                    "UNSUPPORTED_ACTION",
                    "WhatsApp action \"" + action + "\" is not allowlisted (only open & draft_message are permitted).",
                    true
                );
        }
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

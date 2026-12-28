package com.jarvis.assistant;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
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
                return executeSettingsAction(context, action);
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

    private static String executeSettingsAction(Context context, String action) {
        Intent primary;
        Intent fallback = new Intent(Settings.ACTION_SETTINGS);
        String label;

        switch (action) {
            case "wifi":
                label = "Wi-Fi Settings";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    primary = new Intent(Settings.Panel.ACTION_WIFI);
                    fallback = new Intent(Settings.ACTION_WIFI_SETTINGS);
                } else {
                    primary = new Intent(Settings.ACTION_WIFI_SETTINGS);
                }
                break;
            case "bluetooth":
                label = "Bluetooth Settings";
                primary = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
                break;
            case "display":
            case "brightness":
                label = "Display Settings";
                primary = new Intent(Settings.ACTION_DISPLAY_SETTINGS);
                break;
            case "sound":
            case "volume":
                label = "Sound Settings";
                primary = new Intent(Settings.ACTION_SOUND_SETTINGS);
                break;
            case "battery":
                label = "Battery Saver Settings";
                primary = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS);
                break;
            case "settings":
            case "app_settings":
                label = "Android Settings";
                primary = new Intent(Settings.ACTION_SETTINGS);
                break;
            default:
                return buildResult(
                    false,
                    "UNSUPPORTED_ACTION",
                    "Settings action \"" + action + "\" is not allowlisted.",
                    true
                );
        }

        if (tryStartActivity(context, primary)) {
            return buildResult(true, "OK", "Opened " + label + ".", false);
        }
        if (tryStartActivity(context, fallback)) {
            return buildResult(true, "OK", "Opened " + label + " (fallback panel).", false);
        }
        return buildResult(
            false,
            "APP_NOT_INSTALLED",
            "Unable to open " + label + " on this device.",
            true
        );
    }

    private static String executeYouTubeAction(Context context, String action, JSONObject params) {
        PackageManager pm = context.getPackageManager();

        switch (action) {
            case "open": {
                Intent launch = pm.getLaunchIntentForPackage(PKG_YOUTUBE);
                if (launch == null) {
                    return buildResult(
                        false,
                        "APP_NOT_INSTALLED",
                        "YouTube is not installed on this device.",
                        true
                    );
                }
                if (tryStartActivity(context, launch)) {
                    return buildResult(true, "OK", "Opened YouTube.", false);
                }
                return buildResult(false, "EXECUTION_ERROR", "Failed to launch YouTube.", true);
            }
            case "search": {
                String query = params != null ? params.optString("query", "").trim() : "";
                String encoded = Uri.encode(query);
                String url = query.isEmpty()
                    ? "https://www.youtube.com/"
                    : "https://www.youtube.com/results?search_query=" + encoded;
                Uri uri = Uri.parse(url);

                Intent targeted = new Intent(Intent.ACTION_VIEW, uri);
                targeted.setPackage(PKG_YOUTUBE);
                if (tryStartActivity(context, targeted)) {
                    return buildResult(
                        true,
                        "OK",
                        query.isEmpty()
                            ? "Opened YouTube."
                            : "Opened YouTube search for \"" + query + "\".",
                        false
                    );
                }

                Intent untargeted = new Intent(Intent.ACTION_VIEW, uri);
                if (tryStartActivity(context, untargeted)) {
                    return buildResult(
                        true,
                        "OK",
                        query.isEmpty()
                            ? "Opened YouTube in browser."
                            : "Opened YouTube search for \"" + query + "\" in browser (YouTube app missing).",
                        false
                    );
                }

                return buildResult(
                    false,
                    "APP_NOT_INSTALLED",
                    "No app or browser available to handle YouTube search.",
                    true
                );
            }
            case "play_pause": {
                try {
                    AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) {
                        return buildResult(
                            false,
                            "UNSUPPORTED_ACTION",
                            "AudioManager is unavailable for media playback control.",
                            true
                        );
                    }
                    long now = android.os.SystemClock.uptimeMillis();
                    KeyEvent down = new KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 0);
                    KeyEvent up = new KeyEvent(now, now, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 0);
                    am.dispatchMediaKeyEvent(down);
                    am.dispatchMediaKeyEvent(up);
                    return buildResult(true, "OK", "Dispatched media play/pause key.", false);
                } catch (SecurityException se) {
                    return buildResult(
                        false,
                        "SECURITY_ERROR",
                        "OS blocked media key dispatch. Use Visual Fallback to tap play/pause.",
                        true
                    );
                } catch (Throwable t) {
                    return buildResult(
                        false,
                        "UNSUPPORTED_ACTION",
                        "Media play/pause key unsupported by current player.",
                        true
                    );
                }
            }
            case "mute": {
                try {
                    AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) {
                        return buildResult(
                            false,
                            "UNSUPPORTED_ACTION",
                            "AudioManager is unavailable for mute control.",
                            true
                        );
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, 0);
                        return buildResult(true, "OK", "Toggled media audio mute.", false);
                    }
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, 0);
                    return buildResult(true, "OK", "Muted media audio volume.", false);
                } catch (SecurityException se) {
                    return buildResult(
                        false,
                        "SECURITY_ERROR",
                        "OS blocked volume mute adjustment (Do Not Disturb policy).",
                        true
                    );
                } catch (Throwable t) {
                    return buildResult(
                        false,
                        "EXECUTION_ERROR",
                        "Could not toggle media mute on this device.",
                        true
                    );
                }
            }
            default:
                return buildResult(
                    false,
                    "UNSUPPORTED_ACTION",
                    "YouTube action \"" + action + "\" is not allowlisted.",
                    true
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

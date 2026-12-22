package com.jarvis.assistant;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

/**
 * Secure repository for user-managed JARVIS settings (personal Gemini API key,
 * default model, and persisted private sandbox path for offline LiteRT models).
 * Uses AndroidX EncryptedSharedPreferences backed by Android Keystore (AES-256-GCM)
 * with a safe app-private fallback if a device Keystore fails.
 */
public final class SettingsRepository {

    private static final String TAG = "JarvisSettingsRepo";
    private static final String SECURE_PREFS_NAME = "jarvis_secure_settings_enc";
    private static final String FALLBACK_PREFS_NAME = "jarvis_secure_settings_fallback";
    private static final String META_PREFS_NAME = "jarvis_model_meta_prefs";

    private static final String KEY_GEMINI_API_KEY = "gemini_api_key";
    private static final String KEY_GEMINI_MODEL = "gemini_model";
    private static final String KEY_GEMINI_VISION_MODEL = "gemini_vision_model";
    private static final String KEY_AUTO_SMART_ROUTING = "gemini_auto_smart_routing";
    private static final String KEY_AGENT_MEMORY_JSON = "local_agent_memory_json";
    private static final String KEY_AGENT_MEMORY_ENABLED = "local_agent_memory_enabled";
    private static final String KEY_SCREEN_COACH_PRIVACY_PAUSED = "screen_coach_privacy_paused";
    private static final String KEY_SCREEN_COACH_OVERLAY_SEC = "screen_coach_overlay_sec";
    private static final String KEY_SCREEN_COACH_CONTROL_MODE = "screen_coach_control_mode";
    private static final String KEY_LOCAL_MODEL_PATH = "local_model_abs_path";
    private static final String KEY_LOCAL_MODEL_NAME = "local_model_name";
    private static final String KEY_LOCAL_MODEL_SIZE = "local_model_size_bytes";
    private static final String KEY_LOCAL_MODEL_SOURCE_URI = "local_model_source_uri";

    public static final String DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
    public static final String DEFAULT_GEMINI_VISION_MODEL = "gemini-4-hydrogen";
    public static final int DEFAULT_SCREEN_COACH_OVERLAY_SEC = 5;
    public static final String CONTROL_MODE_GUIDE = "guide";
    public static final String CONTROL_MODE_AUTO = "auto";

    private static volatile SettingsRepository instance;

    private final SharedPreferences securePrefs;
    private final SharedPreferences metaPrefs;
    private final boolean usingEncryptedStorage;

    private SettingsRepository(Context context) {
        Context appContext = context.getApplicationContext();
        SharedPreferences enc = null;
        boolean encryptedOk = false;
        try {
            MasterKey masterKey = new MasterKey.Builder(appContext)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build();
            enc = EncryptedSharedPreferences.create(
                appContext,
                SECURE_PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            );
            encryptedOk = true;
        } catch (Throwable t) {
            Log.w(TAG, "EncryptedSharedPreferences unavailable; falling back to MODE_PRIVATE prefs", t);
        }
        this.usingEncryptedStorage = encryptedOk;
        this.securePrefs = enc != null
            ? enc
            : appContext.getSharedPreferences(FALLBACK_PREFS_NAME, Context.MODE_PRIVATE);
        this.metaPrefs = appContext.getSharedPreferences(META_PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static SettingsRepository getInstance(Context context) {
        if (instance == null) {
            synchronized (SettingsRepository.class) {
                if (instance == null) {
                    instance = new SettingsRepository(context);
                }
            }
        }
        return instance;
    }

    public boolean isUsingEncryptedStorage() {
        return usingEncryptedStorage;
    }

    public synchronized void saveGeminiApiKey(String rawKey) {
        String clean = rawKey == null ? "" : rawKey.trim();
        securePrefs.edit().putString(KEY_GEMINI_API_KEY, clean).apply();
    }

    public synchronized String getGeminiApiKey() {
        String val = securePrefs.getString(KEY_GEMINI_API_KEY, "");
        return val != null ? val.trim() : "";
    }

    public synchronized boolean hasGeminiApiKey() {
        return !getGeminiApiKey().isEmpty();
    }

    public synchronized void clearGeminiApiKey() {
        securePrefs.edit().remove(KEY_GEMINI_API_KEY).apply();
    }

    public synchronized String getMaskedGeminiApiKey() {
        String key = getGeminiApiKey();
        if (key.isEmpty()) return "";
        if (key.length() <= 8) return "****";
        return key.substring(0, 4) + "..." + key.substring(key.length() - 4);
    }

    public synchronized void saveGeminiModel(String model) {
        String clean = (model == null || model.trim().isEmpty())
            ? DEFAULT_GEMINI_MODEL
            : model.trim();
        metaPrefs.edit().putString(KEY_GEMINI_MODEL, clean).apply();
    }

    public synchronized String getGeminiModel() {
        String val = metaPrefs.getString(KEY_GEMINI_MODEL, DEFAULT_GEMINI_MODEL);
        return (val == null || val.trim().isEmpty()) ? DEFAULT_GEMINI_MODEL : val.trim();
    }

    public synchronized void saveGeminiVisionModel(String model) {
        String clean = (model == null || model.trim().isEmpty())
            ? DEFAULT_GEMINI_VISION_MODEL
            : model.trim();
        metaPrefs.edit().putString(KEY_GEMINI_VISION_MODEL, clean).apply();
    }

    public synchronized String getGeminiVisionModel() {
        String val = metaPrefs.getString(KEY_GEMINI_VISION_MODEL, DEFAULT_GEMINI_VISION_MODEL);
        return (val == null || val.trim().isEmpty()) ? DEFAULT_GEMINI_VISION_MODEL : val.trim();
    }

    public synchronized void setAutoSmartRoutingEnabled(boolean enabled) {
        metaPrefs.edit().putBoolean(KEY_AUTO_SMART_ROUTING, enabled).apply();
    }

    public synchronized boolean isAutoSmartRoutingEnabled() {
        return metaPrefs.getBoolean(KEY_AUTO_SMART_ROUTING, true);
    }

    public synchronized void saveLocalAgentMemoryJson(String json) {
        metaPrefs.edit().putString(KEY_AGENT_MEMORY_JSON, json != null ? json : "").apply();
    }

    public synchronized String getLocalAgentMemoryJson() {
        String val = metaPrefs.getString(KEY_AGENT_MEMORY_JSON, "");
        return val != null ? val : "";
    }

    public synchronized void setLocalAgentMemoryEnabled(boolean enabled) {
        metaPrefs.edit().putBoolean(KEY_AGENT_MEMORY_ENABLED, enabled).apply();
    }

    public synchronized boolean isLocalAgentMemoryEnabled() {
        return metaPrefs.getBoolean(KEY_AGENT_MEMORY_ENABLED, true);
    }

    public synchronized void clearLocalAgentMemory() {
        metaPrefs.edit().remove(KEY_AGENT_MEMORY_JSON).apply();
    }

    public synchronized void setScreenCoachPrivacyPaused(boolean paused) {
        metaPrefs.edit().putBoolean(KEY_SCREEN_COACH_PRIVACY_PAUSED, paused).apply();
    }

    public synchronized boolean isScreenCoachPrivacyPaused() {
        return metaPrefs.getBoolean(KEY_SCREEN_COACH_PRIVACY_PAUSED, false);
    }

    public synchronized void setScreenCoachOverlayDurationSec(int seconds) {
        int normalized;
        if (seconds == 0 || seconds == 3 || seconds == 5 || seconds == 8) {
            normalized = seconds;
        } else {
            normalized = DEFAULT_SCREEN_COACH_OVERLAY_SEC;
        }
        metaPrefs.edit().putInt(KEY_SCREEN_COACH_OVERLAY_SEC, normalized).apply();
    }

    public synchronized int getScreenCoachOverlayDurationSec() {
        int val = metaPrefs.getInt(KEY_SCREEN_COACH_OVERLAY_SEC, DEFAULT_SCREEN_COACH_OVERLAY_SEC);
        return (val == 0 || val == 3 || val == 5 || val == 8) ? val : DEFAULT_SCREEN_COACH_OVERLAY_SEC;
    }

    public synchronized void setScreenCoachControlMode(String mode) {
        String normalized = CONTROL_MODE_AUTO.equalsIgnoreCase(mode != null ? mode.trim() : "")
            ? CONTROL_MODE_AUTO
            : CONTROL_MODE_GUIDE;
        metaPrefs.edit().putString(KEY_SCREEN_COACH_CONTROL_MODE, normalized).apply();
    }

    public synchronized String getScreenCoachControlMode() {
        String val = metaPrefs.getString(KEY_SCREEN_COACH_CONTROL_MODE, CONTROL_MODE_GUIDE);
        return CONTROL_MODE_AUTO.equalsIgnoreCase(val != null ? val.trim() : "")
            ? CONTROL_MODE_AUTO
            : CONTROL_MODE_GUIDE;
    }

    public synchronized void saveLocalModelMeta(
        String absolutePath,
        String fileName,
        long sizeBytes,
        String sourceUri
    ) {
        metaPrefs.edit()
            .putString(KEY_LOCAL_MODEL_PATH, absolutePath != null ? absolutePath : "")
            .putString(KEY_LOCAL_MODEL_NAME, fileName != null ? fileName : "")
            .putLong(KEY_LOCAL_MODEL_SIZE, Math.max(0L, sizeBytes))
            .putString(KEY_LOCAL_MODEL_SOURCE_URI, sourceUri != null ? sourceUri : "")
            .apply();
    }

    public synchronized void clearLocalModelMeta() {
        metaPrefs.edit()
            .remove(KEY_LOCAL_MODEL_PATH)
            .remove(KEY_LOCAL_MODEL_NAME)
            .remove(KEY_LOCAL_MODEL_SIZE)
            .remove(KEY_LOCAL_MODEL_SOURCE_URI)
            .apply();
    }

    public synchronized String getSavedLocalModelPath() {
        String val = metaPrefs.getString(KEY_LOCAL_MODEL_PATH, "");
        return val != null ? val.trim() : "";
    }

    public synchronized String getSavedLocalModelName() {
        String val = metaPrefs.getString(KEY_LOCAL_MODEL_NAME, "");
        return val != null ? val.trim() : "";
    }

    public synchronized long getSavedLocalModelSizeBytes() {
        return Math.max(0L, metaPrefs.getLong(KEY_LOCAL_MODEL_SIZE, 0L));
    }

    public synchronized String getSavedLocalModelSourceUri() {
        String val = metaPrefs.getString(KEY_LOCAL_MODEL_SOURCE_URI, "");
        return val != null ? val.trim() : "";
    }
}

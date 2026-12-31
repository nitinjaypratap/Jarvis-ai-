package com.jarvis.operator.phasee

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * PHASE E — Component 3: Hardware-backed EncryptedSharedPreferences Key Store.
 *
 * Uses MasterKey with AES256_GCM KeyGenParameterSpec scheme to store "gemini_api_key".
 * Never hardcodes API keys. Also persists HUD message log JSON so state survives restarts.
 */
object EncryptedKeyStore {

    const val TAG = "JARVIS_PHASE_E"
    private const val ENCRYPTED_PREFS_NAME = "jarvis_operator_secure_prefs"
    private const val KEY_GEMINI_API = "gemini_api_key"
    private const val KEY_SELECTED_MODEL = "gemini_model"
    private const val STATE_PREFS_NAME = "jarvis_operator_hud_state"
    private const val KEY_MESSAGE_LOG_JSON = "message_log_json_v1"
    private const val KEY_LAST_STATUS = "last_status_v1"

    private fun getEncryptedPrefs(context: Context): SharedPreferences? {
        return try {
            val masterKey = MasterKey.Builder(context.applicationContext)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()

            EncryptedSharedPreferences.create(
                context.applicationContext,
                ENCRYPTED_PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            Log.e(TAG, "EncryptedSharedPreferences init failed: ${e.message}", e)
            null
        }
    }

    /**
     * Stores Boss's Google AI Studio API key in hardware-backed EncryptedSharedPreferences.
     */
    @JvmStatic
    fun putGeminiApiKey(context: Context, apiKey: String?): Boolean {
        val prefs = getEncryptedPrefs(context) ?: return false
        return try {
            val clean = apiKey?.trim().orEmpty()
            if (clean.isEmpty()) {
                prefs.edit().remove(KEY_GEMINI_API).apply()
            } else {
                prefs.edit().putString(KEY_GEMINI_API, clean).apply()
            }
            Log.i(TAG, "Updated gemini_api_key in EncryptedSharedPreferences (present=${clean.isNotEmpty()}).")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed saving gemini_api_key: ${e.message}")
            false
        }
    }

    /**
     * Retrieves stored Google AI Studio API key without ever exposing it to logs.
     */
    @JvmStatic
    fun getGeminiApiKey(context: Context): String? {
        val prefs = getEncryptedPrefs(context) ?: return null
        return try {
            prefs.getString(KEY_GEMINI_API, null)
        } catch (e: Exception) {
            Log.e(TAG, "Failed reading gemini_api_key: ${e.message}")
            null
        }
    }

    @JvmStatic
    fun hasGeminiApiKey(context: Context): Boolean {
        return !getGeminiApiKey(context).isNullOrBlank()
    }

    @JvmStatic
    fun saveMessageLogJson(context: Context, json: String) {
        try {
            val prefs = context.getSharedPreferences(STATE_PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_MESSAGE_LOG_JSON, json).apply()
        } catch (e: Exception) {
            Log.w(TAG, "saveMessageLogJson failed: ${e.message}")
        }
    }

    @JvmStatic
    fun loadMessageLogJson(context: Context): String {
        return try {
            val prefs = context.getSharedPreferences(STATE_PREFS_NAME, Context.MODE_PRIVATE)
            prefs.getString(KEY_MESSAGE_LOG_JSON, "[]") ?: "[]"
        } catch (_: Exception) {
            "[]"
        }
    }

    @JvmStatic
    fun saveLastStatus(context: Context, status: String) {
        try {
            val prefs = context.getSharedPreferences(STATE_PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_LAST_STATUS, status).apply()
        } catch (_: Exception) {
            // Safe ignore
        }
    }

    @JvmStatic
    fun loadLastStatus(context: Context): String {
        return try {
            val prefs = context.getSharedPreferences(STATE_PREFS_NAME, Context.MODE_PRIVATE)
            prefs.getString(KEY_LAST_STATUS, "STANDING_BY") ?: "STANDING_BY"
        } catch (_: Exception) {
            "STANDING_BY"
        }
    }

    @JvmStatic
    fun putSelectedModel(context: Context, model: String) {
        val prefs = getEncryptedPrefs(context) ?: return
        prefs.edit().putString(KEY_SELECTED_MODEL, model).apply()
    }

    @JvmStatic
    fun getSelectedModel(context: Context): String {
        val prefs = getEncryptedPrefs(context) ?: return "gemini-2.0-flash"
        return prefs.getString(KEY_SELECTED_MODEL, "gemini-2.0-flash") ?: "gemini-2.0-flash"
    }
}

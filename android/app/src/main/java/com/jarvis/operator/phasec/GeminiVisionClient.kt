package com.jarvis.operator.phasec

import android.content.Context
import android.util.Log
import com.jarvis.assistant.SettingsRepository
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.pow

data class GeminiVisionResult(
    val ok: Boolean,
    val summary: String,
    val modelUsed: String,
    val httpCode: Int = 0,
    val rateLimited: Boolean = false
)

/**
 * PHASE C — Component 2: Direct Google AI Studio REST Vision/Text Client.
 *
 * HARD CONSTRAINTS ENFORCED:
 * - Endpoint ONLY: https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
 * - Allowed models ONLY: gemini-2.0-flash, gemini-1.5-flash, gemini-1.5-pro
 * - Zero Cloud Run proxies. Zero hardcoded API keys.
 * - Key loaded from hardware-backed EncryptedSharedPreferences.
 * - HTTP 429 exponential backoff, MAX 3 retries.
 * - Single-image JPEG (max 1080px, 75%) only — never full videos.
 */
class GeminiVisionClient(
    private val context: Context
) {
    companion object {
        const val TAG = "JARVIS_PHASE_C"
        const val DEFAULT_MODEL = "gemini-2.0-flash"
        val ALLOWED_MODELS = setOf(
            "gemini-2.0-flash",
            "gemini-1.5-flash",
            "gemini-1.5-pro"
        )
        private const val BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
        private const val MAX_RETRIES = 3
        private const val CONNECT_TIMEOUT_MS = 12_000
        private const val READ_TIMEOUT_MS = 25_000
        private const val MAX_BASE64_LENGTH_GUARD = 2_400_000 // ~1.8MB JPEG ceiling (protects 6GB RAM & free tier)

        /**
         * Validates model against official allowlist; falls back to gemini-2.0-flash if invalid.
         */
        @JvmStatic
        fun sanitizeModel(requested: String?): String {
            val clean = requested?.trim().orEmpty()
            return if (clean in ALLOWED_MODELS) clean else DEFAULT_MODEL
        }

        /**
         * Builds the mandated Stark HUD prompt addressed to Boss King Nitinjay Pratap.
         */
        @JvmStatic
        fun buildStarkImagePrompt(sender: String, caption: String? = null, isVideoThumb: Boolean = false): String {
            val safeSender = sender.ifBlank { "a WhatsApp contact" }
            val extra = if (!caption.isNullOrBlank()) " Caption: \"$caption\"." else ""
            val kind = if (isVideoThumb) "WhatsApp video thumbnail/frame" else "WhatsApp image"
            return "Boss King Nitinjay Pratap received this $kind from $safeSender.$extra " +
                "Give a 1–2 line exact summary; if it contains text/homework/bill/notice, transcribe key text. " +
                "Reply in concise Stark HUD style. Never invent unseen details."
        }
    }

    private val executor = Executors.newSingleThreadExecutor()

    /**
     * Analyzes a single JPEG image (<=1080px, 75%) asynchronously via Google AI Studio REST v1beta.
     */
    fun analyzeImageAsync(
        sender: String,
        jpegBase64: String,
        caption: String? = null,
        isVideoThumb: Boolean = false,
        model: String = DEFAULT_MODEL,
        onResult: (GeminiVisionResult) -> Unit
    ) {
        executor.execute {
            val result = analyzeImageBlocking(sender, jpegBase64, caption, isVideoThumb, model)
            onResult(result)
        }
    }

    /**
     * Summarizes document text extracted via Accessibility (or fallback note) via gemini-2.0-flash.
     */
    fun summarizeDocumentTextAsync(
        sender: String,
        documentText: String,
        model: String = DEFAULT_MODEL,
        onResult: (GeminiVisionResult) -> Unit
    ) {
        executor.execute {
            val result = summarizeDocumentTextBlocking(sender, documentText, model)
            onResult(result)
        }
    }

    private fun analyzeImageBlocking(
        sender: String,
        jpegBase64: String,
        caption: String?,
        isVideoThumb: Boolean,
        requestedModel: String
    ): GeminiVisionResult {
        val model = sanitizeModel(requestedModel)
        val apiKey = SettingsRepository.getInstance(context).getGeminiApiKey()
        if (apiKey.isNullOrBlank()) {
            Log.w(TAG, "No Gemini API key stored in EncryptedSharedPreferences.")
            return GeminiVisionResult(
                ok = false,
                summary = "API key missing, Boss. Save your Google AI Studio key inside HUD Settings (EncryptedSharedPreferences).",
                modelUsed = model
            )
        }

        val cleanBase64 = jpegBase64.substringAfter("base64,").trim()
        if (cleanBase64.isEmpty()) {
            return GeminiVisionResult(ok = false, summary = "Image payload empty.", modelUsed = model)
        }
        if (cleanBase64.length > MAX_BASE64_LENGTH_GUARD) {
            return GeminiVisionResult(
                ok = false,
                summary = "Image exceeds safe 1080px token guard (${cleanBase64.length} chars). Reduce size and retry.",
                modelUsed = model
            )
        }

        val prompt = buildStarkImagePrompt(sender, caption, isVideoThumb)
        val parts = JSONArray().apply {
            put(JSONObject().put("text", prompt))
            put(
                JSONObject().put(
                    "inline_data",
                    JSONObject()
                        .put("mime_type", "image/jpeg")
                        .put("data", cleanBase64)
                )
            )
        }
        val body = JSONObject().put(
            "contents",
            JSONArray().put(JSONObject().put("parts", parts))
        )

        return executeWithBackoff(model, apiKey, body.toString())
    }

    private fun summarizeDocumentTextBlocking(
        sender: String,
        documentText: String,
        requestedModel: String
    ): GeminiVisionResult {
        val model = sanitizeModel(requestedModel)
        val apiKey = SettingsRepository.getInstance(context).getGeminiApiKey()
        if (apiKey.isNullOrBlank()) {
            return GeminiVisionResult(
                ok = false,
                summary = "API key missing, Boss. Save your Google AI Studio key in HUD Settings.",
                modelUsed = model
            )
        }

        val trimmed = documentText.trim().take(8000)
        if (trimmed.isEmpty()) {
            return GeminiVisionResult(ok = false, summary = "No readable document text captured.", modelUsed = model)
        }

        val prompt = "Boss King Nitinjay Pratap received this document text from $sender. " +
            "Give a concise 2-line Stark HUD summary and list any dates, amounts, or action items:\n\n$trimmed"

        val body = JSONObject().put(
            "contents",
            JSONArray().put(
                JSONObject().put(
                    "parts",
                    JSONArray().put(JSONObject().put("text", prompt))
                )
            )
        )

        return executeWithBackoff(model, apiKey, body.toString())
    }

    private fun executeWithBackoff(model: String, apiKey: String, jsonBody: String): GeminiVisionResult {
        val endpoint = "$BASE_URL/$model:generateContent?key=$apiKey"
        var attempt = 0

        while (attempt <= MAX_RETRIES) {
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = READ_TIMEOUT_MS
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(jsonBody)
                    writer.flush()
                }

                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val rawResponse = if (stream != null) {
                    BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
                } else {
                    ""
                }

                if (code in 200..299) {
                    val text = parseCandidateText(rawResponse)
                    Log.i(TAG, "Gemini REST success model=$model code=$code chars=${text.length}")
                    return GeminiVisionResult(
                        ok = text.isNotEmpty(),
                        summary = text.ifEmpty { "Model returned empty analysis." },
                        modelUsed = model,
                        httpCode = code
                    )
                }

                // Free-tier quota protection: exponential backoff on HTTP 429, MAX 3 retries
                if (code == 429 && attempt < MAX_RETRIES) {
                    val delayMs = (1200.0 * 2.0.pow(attempt.toDouble())).toLong()
                    Log.w(TAG, "HTTP 429 quota hit (attempt ${attempt + 1}/$MAX_RETRIES). Backing off ${delayMs}ms...")
                    Thread.sleep(delayMs)
                    attempt++
                    continue
                }

                val errMsg = parseErrorMessage(rawResponse).ifEmpty { "HTTP $code from Google AI Studio" }
                Log.e(TAG, "Gemini REST error code=$code msg=$errMsg")
                return GeminiVisionResult(
                    ok = false,
                    summary = if (code == 429) {
                        "Free-tier quota reached (HTTP 429) after $MAX_RETRIES retries. Try again shortly, Boss."
                    } else {
                        "Gemini error ($code): $errMsg"
                    },
                    modelUsed = model,
                    httpCode = code,
                    rateLimited = code == 429
                )
            } catch (e: Exception) {
                if (attempt < MAX_RETRIES) {
                    val delayMs = (800.0 * 2.0.pow(attempt.toDouble())).toLong()
                    Log.w(TAG, "Network glitch (${e.message}), retrying in ${delayMs}ms...")
                    try {
                        Thread.sleep(delayMs)
                    } catch (_: InterruptedException) {
                        break
                    }
                    attempt++
                    continue
                }
                Log.e(TAG, "Gemini REST failed after retries: ${e.message}", e)
                return GeminiVisionResult(
                    ok = false,
                    summary = "Network error calling Google AI Studio: ${e.message ?: "unknown"}",
                    modelUsed = model
                )
            } finally {
                conn?.disconnect()
            }
        }

        return GeminiVisionResult(
            ok = false,
            summary = "Exhausted $MAX_RETRIES retry attempts.",
            modelUsed = model
        )
    }

    private fun parseCandidateText(rawJson: String): String {
        return try {
            val root = JSONObject(rawJson)
            val candidates = root.optJSONArray("candidates") ?: return ""
            if (candidates.length() == 0) return ""
            val parts = candidates.getJSONObject(0)
                .optJSONObject("content")
                ?.optJSONArray("parts") ?: return ""
            val sb = StringBuilder()
            for (i in 0 until parts.length()) {
                val txt = parts.optJSONObject(i)?.optString("text", "").orEmpty()
                if (txt.isNotEmpty()) sb.append(txt)
            }
            sb.toString().trim()
        } catch (_: Exception) {
            ""
        }
    }

    private fun parseErrorMessage(rawJson: String): String {
        return try {
            JSONObject(rawJson).optJSONObject("error")?.optString("message", "").orEmpty()
        } catch (_: Exception) {
            ""
        }
    }
}

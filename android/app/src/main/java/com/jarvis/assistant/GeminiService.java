package com.jarvis.assistant;

import android.content.Context;
import android.util.Log;
import java.io.IOException;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Direct client-side Google AI Studio Gemini REST client powered by OkHttp.
 * Bypasses any remote proxy/Cloud Run backend, defaults to gemini-1.5-flash,
 * retries HTTP 429/503 with exponential backoff, and emits clear human-readable errors.
 */
public final class GeminiService {

    private static final String TAG = "JarvisGeminiService";
    private static final String BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models/";
    private static final MediaType JSON_MEDIA = MediaType.get("application/json; charset=utf-8");

    private static final int MAX_RETRIES = 3;
    private static final long INITIAL_BACKOFF_MS = 1000L;
    private static final long MAX_BACKOFF_MS = 8000L;

    public interface GeminiCallback {
        void onSuccess(String text, String modelUsed, long latencyMs);
        void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted);
    }

    private final SettingsRepository settingsRepo;
    private final OkHttpClient httpClient;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, Call> activeCalls = new ConcurrentHashMap<>();

    public GeminiService(Context context) {
        this.settingsRepo = SettingsRepository.getInstance(context);
        this.httpClient = new OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build();
    }

    public void cancelRequest(String requestId) {
        if (requestId == null || requestId.isEmpty()) return;
        Call call = activeCalls.remove(requestId);
        if (call != null) {
            try {
                call.cancel();
            } catch (Exception ignored) {
                // Ignore cancel errors
            }
        }
    }

    public void testConnection(String overrideApiKey, String overrideModel, GeminiCallback callback) {
        String apiKey = (overrideApiKey != null && !overrideApiKey.trim().isEmpty())
            ? overrideApiKey.trim()
            : settingsRepo.getGeminiApiKey();
        String model = normalizeModelName(overrideModel);
        if (apiKey.isEmpty()) {
            if (callback != null) {
                callback.onError(
                    401,
                    "MISSING_API_KEY",
                    "No Gemini API key saved. Paste your Google AI Studio API key in Settings → AI Brain.",
                    false
                );
            }
            return;
        }
        generateContent(
            "probe_" + System.currentTimeMillis(),
            apiKey,
            model,
            "Reply with exactly: OK",
            "You are a connectivity test. Answer briefly.",
            callback
        );
    }

    public void generateContent(
        String requestId,
        String overrideApiKey,
        String overrideModel,
        String userPrompt,
        String systemInstruction,
        GeminiCallback callback
    ) {
        executor.execute(() -> {
            String apiKey = (overrideApiKey != null && !overrideApiKey.trim().isEmpty())
                ? overrideApiKey.trim()
                : settingsRepo.getGeminiApiKey();
            String model = normalizeModelName(overrideModel);

            if (apiKey.isEmpty()) {
                if (callback != null) {
                    callback.onError(
                        401,
                        "MISSING_API_KEY",
                        "No Gemini API key configured. Open Settings → AI Brain to add your free Google AI Studio key.",
                        false
                    );
                }
                return;
            }
            if (userPrompt == null || userPrompt.trim().isEmpty()) {
                if (callback != null) {
                    callback.onError(400, "EMPTY_PROMPT", "Prompt cannot be empty.", false);
                }
                return;
            }

            long startedAt = System.currentTimeMillis();
            JSONObject bodyJson = new JSONObject();
            try {
                if (systemInstruction != null && !systemInstruction.trim().isEmpty()) {
                    JSONObject sysObj = new JSONObject();
                    JSONArray sysParts = new JSONArray();
                    sysParts.put(new JSONObject().put("text", systemInstruction.trim()));
                    sysObj.put("parts", sysParts);
                    bodyJson.put("systemInstruction", sysObj);
                }
                JSONArray contents = new JSONArray();
                JSONObject userContent = new JSONObject();
                userContent.put("role", "user");
                userContent.put("parts", new JSONArray().put(new JSONObject().put("text", userPrompt.trim())));
                contents.put(userContent);
                bodyJson.put("contents", contents);

                JSONObject genConfig = new JSONObject();
                genConfig.put("temperature", 0.7);
                genConfig.put("maxOutputTokens", 1024);
                bodyJson.put("generationConfig", genConfig);
            } catch (Exception e) {
                if (callback != null) {
                    callback.onError(0, "REQUEST_BUILD_ERROR", "Could not format Gemini request payload.", false);
                }
                return;
            }

            String url = BASE_URL + model + ":generateContent?key=" + apiKey;
            RequestBody requestBody = RequestBody.create(bodyJson.toString(), JSON_MEDIA);

            int attempt = 0;
            while (true) {
                Request request = new Request.Builder()
                    .url(url)
                    .post(requestBody)
                    .addHeader("Accept", "application/json")
                    .build();

                Call call = httpClient.newCall(request);
                if (requestId != null && !requestId.isEmpty()) {
                    activeCalls.put(requestId, call);
                }

                try (Response response = call.execute()) {
                    if (requestId != null) activeCalls.remove(requestId);
                    int code = response.code();
                    ResponseBody body = response.body();
                    String rawBody = body != null ? body.string() : "";

                    if (response.isSuccessful()) {
                        String text = extractCandidateText(rawBody);
                        if (text.isEmpty()) {
                            if (callback != null) {
                                callback.onError(
                                    code,
                                    "EMPTY_RESPONSE",
                                    "Gemini returned an empty response. Try rephrasing your prompt.",
                                    false
                                );
                            }
                            return;
                        }
                        long latencyMs = Math.max(1L, System.currentTimeMillis() - startedAt);
                        if (callback != null) {
                            callback.onSuccess(text, model, latencyMs);
                        }
                        return;
                    }

                    boolean retryable = (code == 429 || code == 503 || code == 500);
                    if (retryable && attempt < MAX_RETRIES) {
                        long waitMs = computeBackoffMs(attempt, response.header("Retry-After"));
                        attempt++;
                        Log.w(TAG, "Gemini HTTP " + code + " — backing off " + waitMs + "ms (attempt " + attempt + ")");
                        try {
                            Thread.sleep(waitMs);
                        } catch (InterruptedException ie) {
                            Thread.currentThread().interrupt();
                            if (callback != null) {
                                callback.onError(0, "CANCELLED", "Request cancelled.", false);
                            }
                            return;
                        }
                        continue;
                    }

                    String detail = extractApiErrorMessage(rawBody);
                    String humanMsg = mapHttpErrorToMessage(code, detail);
                    String errCode = code == 429 ? "QUOTA_EXCEEDED" : (code == 401 || code == 403 ? "INVALID_API_KEY" : "HTTP_" + code);
                    if (callback != null) {
                        callback.onError(code, errCode, humanMsg, code == 429);
                    }
                    return;
                } catch (IOException ioe) {
                    if (requestId != null) activeCalls.remove(requestId);
                    if (call.isCanceled()) {
                        if (callback != null) {
                            callback.onError(0, "CANCELLED", "Request cancelled.", false);
                        }
                        return;
                    }
                    if (attempt < MAX_RETRIES) {
                        long waitMs = computeBackoffMs(attempt, null);
                        attempt++;
                        try {
                            Thread.sleep(waitMs);
                        } catch (InterruptedException ie) {
                            Thread.currentThread().interrupt();
                            return;
                        }
                        continue;
                    }
                    if (callback != null) {
                        callback.onError(
                            0,
                            "NETWORK_ERROR",
                            "Network error contacting Gemini API. Check your internet connection and retry.",
                            false
                        );
                    }
                    return;
                }
            }
        });
    }

    private String normalizeModelName(String rawModel) {
        String candidate = (rawModel != null && !rawModel.trim().isEmpty())
            ? rawModel.trim()
            : settingsRepo.getGeminiModel();
        if (candidate.isEmpty()) candidate = SettingsRepository.DEFAULT_GEMINI_MODEL;
        if (candidate.startsWith("models/")) {
            candidate = candidate.substring("models/".length());
        }
        // Sanitize to safe path segment chars
        return candidate.replaceAll("[^a-zA-Z0-9._-]", "");
    }

    private static long computeBackoffMs(int attempt, String retryAfterHeader) {
        if (retryAfterHeader != null) {
            try {
                long seconds = Long.parseLong(retryAfterHeader.trim());
                if (seconds > 0) {
                    return Math.min(MAX_BACKOFF_MS, seconds * 1000L);
                }
            } catch (NumberFormatException ignored) {
                // Fall back to exponential backoff
            }
        }
        long exp = INITIAL_BACKOFF_MS * (1L << Math.min(attempt, 3));
        return Math.min(MAX_BACKOFF_MS, exp);
    }

    private static String extractCandidateText(String rawJson) {
        try {
            JSONObject root = new JSONObject(rawJson);
            JSONArray candidates = root.optJSONArray("candidates");
            if (candidates == null || candidates.length() == 0) return "";
            JSONObject first = candidates.optJSONObject(0);
            if (first == null) return "";
            JSONObject content = first.optJSONObject("content");
            if (content == null) return "";
            JSONArray parts = content.optJSONArray("parts");
            if (parts == null) return "";
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < parts.length(); i++) {
                JSONObject part = parts.optJSONObject(i);
                if (part != null && part.has("text")) {
                    sb.append(part.optString("text", ""));
                }
            }
            return sb.toString().trim();
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String extractApiErrorMessage(String rawJson) {
        try {
            JSONObject root = new JSONObject(rawJson);
            JSONObject err = root.optJSONObject("error");
            if (err != null) {
                return err.optString("message", "").trim();
            }
        } catch (Exception ignored) {
            // Non-JSON error body
        }
        return "";
    }

    private static String mapHttpErrorToMessage(int code, String detail) {
        String lower = detail.toLowerCase(Locale.US);
        if (code == 429) {
            return "Gemini API rate limit / quota reached (HTTP 429). Wait a moment and retry, or check your Google AI Studio quota.";
        }
        if (code == 400 && (lower.contains("api key") || lower.contains("key not valid"))) {
            return "Invalid Gemini API key. Verify the key from Google AI Studio in Settings → AI Brain.";
        }
        if (code == 401 || code == 403) {
            return "Gemini API key rejected (HTTP " + code + "). Check key permissions and billing tier in Google AI Studio.";
        }
        if (code == 404) {
            return "Selected Gemini model was not found (HTTP 404). Try switching to 'gemini-1.5-flash' in Settings.";
        }
        if (code >= 500) {
            return "Google Gemini service is temporarily busy (HTTP " + code + "). Please try again shortly.";
        }
        return detail.isEmpty()
            ? "Gemini API request failed (HTTP " + code + ")."
            : "Gemini API error (HTTP " + code + "): " + detail;
    }
}

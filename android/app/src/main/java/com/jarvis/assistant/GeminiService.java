package com.jarvis.assistant;

import android.content.Context;
import android.util.Base64;
import android.util.Log;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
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
 * Strictly targets POST https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent?key={API_KEY}
 * with Content-Type: application/json, handles both AIza... and AQ.... Auth keys, retries HTTP 429/503
 * with exponential backoff, and auto-discovers live generateContent models via GET /v1beta/models on HTTP 404.
 */
public final class GeminiService {

    private static final String TAG = "JarvisGeminiService";
    private static final String API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
    private static final MediaType JSON_MEDIA = MediaType.get("application/json");
    private static final String TEST_PROMPT = "Hello JARVIS, test connection.";

    private static final int MAX_RETRIES = 2;
    private static final long INITIAL_BACKOFF_MS = 600L;
    private static final long MAX_BACKOFF_MS = 2500L;

    private static final String[] PREFERRED_LIVE_MODELS = new String[] {
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
        "gemini-4-hydrogen",
        "gemini-helium",
        "gemini-flash-latest",
        "gemini-2.5-flash",
        "gemini-2.5-flash-lite",
        "gemini-2.0-flash",
        "gemini-1.5-flash",
        "gemini-1.5-flash-8b",
        "gemini-1.5-pro",
    };

    private static final String SCREEN_VISION_SYSTEM_PROMPT =
        "You are JARVIS Visual Coach guiding a user over their live Android screen.\n"
        + "Return ONLY a valid JSON object matching this exact schema (no markdown fences):\n"
        + "{\"spokenReply\":\"concise 1-2 sentence spoken guidance\",\"highlights\":[{\"type\":\"ring|box|arrow|step\",\"x\":0,\"y\":0,\"width\":120,\"height\":120,\"toX\":0,\"toY\":0,\"step\":1,\"label\":\"short label\"}]}\n"
        + "Coordinate rules:\n"
        + "- All x, y, width, height, toX, toY values are normalized integers from 0 to 1000 relative to the full screenshot.\n"
        + "- Use \"ring\" for a button/icon to tap, \"box\" for a region, \"arrow\" for drag/move from (x,y) to (toX,toY), and \"step\" for ordered multi-step badges.\n"
        + "- For board games like chess: carefully inspect board orientation (which color is at the bottom), piece positions, and legal moves FIRST; then output an \"arrow\" highlight from the moving piece square center (x,y) to the destination square center (toX,toY) and name the exact algebraic move in spokenReply and label.\n"
        + "- Keep spokenReply crisp, accurate, and directly actionable.";

    public interface GeminiCallback {
        void onSuccess(String text, String modelUsed, long latencyMs);
        void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted);
    }

    public interface ModelListCallback {
        void onModels(List<String> models);
    }

    public static final class InlineMediaPart {
        public final String mimeType;
        public final String base64Data;

        public InlineMediaPart(String mimeType, String base64Data) {
            this.mimeType = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "image/jpeg";
            this.base64Data = base64Data != null ? base64Data.trim() : "";
        }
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
        String model = sanitizeModelName(overrideModel);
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
            TEST_PROMPT,
            null,
            new GeminiCallback() {
                @Override
                public void onSuccess(String text, String modelUsed, long latencyMs) {
                    if (callback != null) {
                        String safe = (text == null || text.trim().isEmpty())
                            ? "Connection Successful: JARVIS Brain Online"
                            : text;
                        callback.onSuccess(safe, modelUsed, latencyMs);
                    }
                }

                @Override
                public void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted) {
                    if (callback != null) {
                        callback.onError(statusCode, errorCode, humanMessage, quotaExhausted);
                    }
                }
            }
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
            String initialModel = sanitizeModelName(overrideModel);

            if (apiKey.isEmpty()) {
                if (callback != null) {
                    callback.onError(
                        401,
                        "MISSING_API_KEY",
                        "No Gemini API key configured. Open Settings → AI Brain to add your Google AI Studio key.",
                        false
                    );
                }
                return;
            }
            if (userPrompt == null || userPrompt.trim().isEmpty()) {
                if (callback != null) {
                    callback.onError(400, "EMPTY_PROMPT", "Invalid Request Format", false);
                }
                return;
            }

            JSONObject bodyJson = new JSONObject();
            try {
                if (systemInstruction != null && !systemInstruction.trim().isEmpty()) {
                    JSONObject sysObj = new JSONObject();
                    sysObj.put("parts", new JSONArray().put(new JSONObject().put("text", systemInstruction.trim())));
                    bodyJson.put("systemInstruction", sysObj);
                }
                JSONObject userContent = new JSONObject();
                userContent.put("role", "user");
                userContent.put("parts", new JSONArray().put(new JSONObject().put("text", userPrompt.trim())));
                bodyJson.put("contents", new JSONArray().put(userContent));
            } catch (Exception e) {
                if (callback != null) {
                    callback.onError(400, "REQUEST_BUILD_ERROR", "Invalid Request Format", false);
                }
                return;
            }

            RequestResult firstResult = executeModelRequest(requestId, apiKey, initialModel, bodyJson.toString());
            if (firstResult.success) {
                if (callback != null) {
                    callback.onSuccess(firstResult.text, initialModel, firstResult.latencyMs);
                }
                return;
            }

            // On HTTP 404 (e.g. deprecated gemini-1.5-flash), auto-discover live generateContent models for this key
            if (firstResult.statusCode == 404) {
                List<String> liveCandidates = discoverLiveModels(apiKey);
                for (String candidate : liveCandidates) {
                    if (candidate.equalsIgnoreCase(initialModel)) continue;
                    RequestResult fallbackRes = executeModelRequest(requestId, apiKey, candidate, bodyJson.toString());
                    if (fallbackRes.success) {
                        settingsRepo.saveGeminiModel(candidate);
                        Log.i(TAG, "Auto-switched deprecated/404 model " + initialModel + " -> " + candidate);
                        if (callback != null) {
                            callback.onSuccess(fallbackRes.text, candidate, fallbackRes.latencyMs);
                        }
                        return;
                    }
                    // If the live model returned 403/429/400 (auth/quota), surface that immediately
                    if (fallbackRes.statusCode != 404 && fallbackRes.statusCode != 0) {
                        if (callback != null) {
                            callback.onError(
                                fallbackRes.statusCode,
                                fallbackRes.errorCode,
                                fallbackRes.humanMessage,
                                fallbackRes.statusCode == 429
                            );
                        }
                        return;
                    }
                }
            }

            if (callback != null) {
                callback.onError(
                    firstResult.statusCode,
                    firstResult.errorCode,
                    firstResult.humanMessage,
                    firstResult.statusCode == 429
                );
            }
        });
    }

    public void listAvailableModels(String overrideApiKey, ModelListCallback callback) {
        executor.execute(() -> {
            String apiKey = (overrideApiKey != null && !overrideApiKey.trim().isEmpty())
                ? overrideApiKey.trim()
                : settingsRepo.getGeminiApiKey();
            List<String> result = discoverLiveModels(apiKey);
            if (callback != null) {
                callback.onModels(result);
            }
        });
    }

    public void generateMultimodalContent(
        String requestId,
        String overrideModel,
        String userPrompt,
        String systemInstruction,
        String imageBase64,
        String mimeType,
        GeminiCallback callback
    ) {
        executor.execute(() -> {
            String apiKey = settingsRepo.getGeminiApiKey();
            if (apiKey.isEmpty()) {
                if (callback != null) {
                    callback.onError(
                        401,
                        "MISSING_API_KEY",
                        "No Gemini API key configured. Open Settings → AI Brain to add your Google AI Studio key.",
                        false
                    );
                }
                return;
            }

            String initialModel = sanitizeModelName(
                (overrideModel != null && !overrideModel.trim().isEmpty())
                    ? overrideModel
                    : settingsRepo.getGeminiVisionModel()
            );

            JSONObject bodyJson = new JSONObject();
            try {
                if (systemInstruction != null && !systemInstruction.trim().isEmpty()) {
                    JSONObject sysObj = new JSONObject();
                    sysObj.put("parts", new JSONArray().put(new JSONObject().put("text", systemInstruction.trim())));
                    bodyJson.put("systemInstruction", sysObj);
                }

                JSONArray parts = new JSONArray();
                String cleanPrompt = (userPrompt != null && !userPrompt.trim().isEmpty())
                    ? userPrompt.trim()
                    : "Describe and help me with this image.";
                parts.put(new JSONObject().put("text", cleanPrompt));

                if (imageBase64 != null && !imageBase64.trim().isEmpty()) {
                    JSONObject inlineData = new JSONObject();
                    inlineData.put("mimeType", (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "image/jpeg");
                    inlineData.put("data", imageBase64.trim());
                    parts.put(new JSONObject().put("inlineData", inlineData));
                }

                JSONObject userContent = new JSONObject();
                userContent.put("role", "user");
                userContent.put("parts", parts);
                bodyJson.put("contents", new JSONArray().put(userContent));
            } catch (Exception e) {
                if (callback != null) {
                    callback.onError(400, "REQUEST_BUILD_ERROR", "Invalid Multimodal Request Format", false);
                }
                return;
            }

            RequestResult firstResult = executeModelRequest(requestId, apiKey, initialModel, bodyJson.toString());
            if (firstResult.success) {
                if (callback != null) {
                    callback.onSuccess(firstResult.text, initialModel, firstResult.latencyMs);
                }
                return;
            }

            if (firstResult.statusCode == 404) {
                List<String> liveCandidates = discoverLiveModels(apiKey);
                for (String candidate : liveCandidates) {
                    if (candidate.equalsIgnoreCase(initialModel)) continue;
                    RequestResult fallbackRes = executeModelRequest(requestId, apiKey, candidate, bodyJson.toString());
                    if (fallbackRes.success) {
                        Log.i(TAG, "Multimodal fallback switched " + initialModel + " -> " + candidate);
                        if (callback != null) {
                            callback.onSuccess(fallbackRes.text, candidate, fallbackRes.latencyMs);
                        }
                        return;
                    }
                    if (fallbackRes.statusCode != 404 && fallbackRes.statusCode != 0) {
                        if (callback != null) {
                            callback.onError(
                                fallbackRes.statusCode,
                                fallbackRes.errorCode,
                                fallbackRes.humanMessage,
                                fallbackRes.statusCode == 429
                            );
                        }
                        return;
                    }
                }
            }

            if (callback != null) {
                callback.onError(
                    firstResult.statusCode,
                    firstResult.errorCode,
                    firstResult.humanMessage,
                    firstResult.statusCode == 429
                );
            }
        });
    }

    public void analyzeScreenVision(
        String requestId,
        byte[] jpegBytes,
        String userQuestion,
        String overrideModel,
        GeminiCallback callback
    ) {
        executor.execute(() -> {
            String apiKey = settingsRepo.getGeminiApiKey();
            if (apiKey.isEmpty()) {
                if (callback != null) {
                    callback.onError(
                        401,
                        "MISSING_API_KEY",
                        "No Gemini API key configured. Open Settings → AI Brain to add your key.",
                        false
                    );
                }
                return;
            }
            if (jpegBytes == null || jpegBytes.length == 0) {
                if (callback != null) {
                    callback.onError(400, "EMPTY_IMAGE", "Screenshot buffer was empty.", false);
                }
                return;
            }

            String initialModel = sanitizeModelName(
                (overrideModel != null && !overrideModel.trim().isEmpty())
                    ? overrideModel
                    : settingsRepo.getGeminiVisionModel()
            );
            String question = (userQuestion != null && !userQuestion.trim().isEmpty())
                ? userQuestion.trim()
                : "Analyze this screen and guide my next best tap or move.";

            JSONObject bodyJson = new JSONObject();
            try {
                JSONObject sysObj = new JSONObject();
                sysObj.put("parts", new JSONArray().put(new JSONObject().put("text", SCREEN_VISION_SYSTEM_PROMPT)));
                bodyJson.put("systemInstruction", sysObj);

                String b64 = Base64.encodeToString(jpegBytes, Base64.NO_WRAP);
                JSONObject inlineData = new JSONObject();
                inlineData.put("mimeType", "image/jpeg");
                inlineData.put("data", b64);

                JSONArray parts = new JSONArray();
                parts.put(new JSONObject().put("text", question));
                parts.put(new JSONObject().put("inlineData", inlineData));

                JSONObject userContent = new JSONObject();
                userContent.put("role", "user");
                userContent.put("parts", parts);
                bodyJson.put("contents", new JSONArray().put(userContent));

                JSONObject genCfg = new JSONObject();
                genCfg.put("responseMimeType", "application/json");
                genCfg.put("temperature", 0.25);
                bodyJson.put("generationConfig", genCfg);
            } catch (Exception e) {
                if (callback != null) {
                    callback.onError(400, "REQUEST_BUILD_ERROR", "Could not prepare screen vision request.", false);
                }
                return;
            }

            RequestResult firstResult = executeModelRequest(requestId, apiKey, initialModel, bodyJson.toString());
            if (firstResult.success) {
                if (callback != null) {
                    callback.onSuccess(firstResult.text, initialModel, firstResult.latencyMs);
                }
                return;
            }

            if (firstResult.statusCode == 404) {
                List<String> liveCandidates = discoverLiveModels(apiKey);
                for (String candidate : liveCandidates) {
                    if (candidate.equalsIgnoreCase(initialModel)) continue;
                    RequestResult fallbackRes = executeModelRequest(requestId, apiKey, candidate, bodyJson.toString());
                    if (fallbackRes.success) {
                        Log.i(TAG, "Screen Vision fallback switched " + initialModel + " -> " + candidate);
                        if (callback != null) {
                            callback.onSuccess(fallbackRes.text, candidate, fallbackRes.latencyMs);
                        }
                        return;
                    }
                    if (fallbackRes.statusCode != 404 && fallbackRes.statusCode != 0) {
                        if (callback != null) {
                            callback.onError(
                                fallbackRes.statusCode,
                                fallbackRes.errorCode,
                                fallbackRes.humanMessage,
                                fallbackRes.statusCode == 429
                            );
                        }
                        return;
                    }
                }
            }

            if (callback != null) {
                callback.onError(
                    firstResult.statusCode,
                    firstResult.errorCode,
                    firstResult.humanMessage,
                    firstResult.statusCode == 429
                );
            }
        });
    }

    public void generateMultimodalContent(
        String requestId,
        String overrideApiKey,
        String overrideModel,
        String userPrompt,
        String systemInstruction,
        List<InlineMediaPart> mediaParts,
        GeminiCallback callback
    ) {
        executor.execute(() -> {
            String apiKey = (overrideApiKey != null && !overrideApiKey.trim().isEmpty())
                ? overrideApiKey.trim()
                : settingsRepo.getGeminiApiKey();
            if (apiKey.isEmpty()) {
                if (callback != null) {
                    callback.onError(
                        401,
                        "MISSING_API_KEY",
                        "No Gemini API key configured. Open Settings → AI Brain to add your Google AI Studio key.",
                        false
                    );
                }
                return;
            }

            String initialModel = sanitizeModelName(
                (overrideModel != null && !overrideModel.trim().isEmpty())
                    ? overrideModel
                    : settingsRepo.getGeminiVisionModel()
            );

            JSONObject bodyJson = new JSONObject();
            try {
                if (systemInstruction != null && !systemInstruction.trim().isEmpty()) {
                    JSONObject sysObj = new JSONObject();
                    sysObj.put("parts", new JSONArray().put(new JSONObject().put("text", systemInstruction.trim())));
                    bodyJson.put("systemInstruction", sysObj);
                }

                JSONArray parts = new JSONArray();
                String cleanPrompt = (userPrompt != null && !userPrompt.trim().isEmpty())
                    ? userPrompt.trim()
                    : "Analyze the attached media.";
                parts.put(new JSONObject().put("text", cleanPrompt));

                if (mediaParts != null) {
                    for (InlineMediaPart media : mediaParts) {
                        if (media == null || media.base64Data.isEmpty()) continue;
                        JSONObject inlineData = new JSONObject();
                        inlineData.put("mimeType", media.mimeType);
                        inlineData.put("data", media.base64Data);
                        parts.put(new JSONObject().put("inlineData", inlineData));
                    }
                }

                JSONObject userContent = new JSONObject();
                userContent.put("role", "user");
                userContent.put("parts", parts);
                bodyJson.put("contents", new JSONArray().put(userContent));
            } catch (Exception e) {
                if (callback != null) {
                    callback.onError(400, "REQUEST_BUILD_ERROR", "Invalid Multimodal Request Format", false);
                }
                return;
            }

            RequestResult firstResult = executeModelRequest(requestId, apiKey, initialModel, bodyJson.toString());
            if (firstResult.success) {
                if (callback != null) {
                    callback.onSuccess(firstResult.text, initialModel, firstResult.latencyMs);
                }
                return;
            }

            if (firstResult.statusCode == 404) {
                List<String> liveCandidates = discoverLiveModels(apiKey);
                for (String candidate : liveCandidates) {
                    if (candidate.equalsIgnoreCase(initialModel)) continue;
                    RequestResult fallbackRes = executeModelRequest(requestId, apiKey, candidate, bodyJson.toString());
                    if (fallbackRes.success) {
                        if (callback != null) {
                            callback.onSuccess(fallbackRes.text, candidate, fallbackRes.latencyMs);
                        }
                        return;
                    }
                    if (fallbackRes.statusCode != 404 && fallbackRes.statusCode != 0) {
                        if (callback != null) {
                            callback.onError(
                                fallbackRes.statusCode,
                                fallbackRes.errorCode,
                                fallbackRes.humanMessage,
                                fallbackRes.statusCode == 429
                            );
                        }
                        return;
                    }
                }
            }

            if (callback != null) {
                callback.onError(
                    firstResult.statusCode,
                    firstResult.errorCode,
                    firstResult.humanMessage,
                    firstResult.statusCode == 429
                );
            }
        });
    }

    public void analyzeActionAgentStep(
        String requestId,
        String agentStepPrompt,
        byte[] optionalScreenshotJpeg,
        String overrideModel,
        GeminiCallback callback
    ) {
        analyzeActionAgentStep(
            requestId,
            agentStepPrompt,
            optionalScreenshotJpeg,
            overrideModel,
            true,
            callback
        );
    }

    public void analyzeActionAgentStep(
        String requestId,
        String agentStepPrompt,
        byte[] optionalScreenshotJpeg,
        String overrideModel,
        boolean simpleReasoning,
        GeminiCallback callback
    ) {
        executor.execute(() -> {
            String apiKey = settingsRepo.getGeminiApiKey();
            if (apiKey.isEmpty()) {
                if (callback != null) {
                    callback.onError(
                        401,
                        "MISSING_API_KEY",
                        "No Gemini API key configured. Open Settings → AI Brain to add your key.",
                        false
                    );
                }
                return;
            }

            String initialModel = sanitizeModelName(
                (overrideModel != null && !overrideModel.trim().isEmpty())
                    ? overrideModel
                    : settingsRepo.getGeminiVisionModel()
            );

            JSONObject bodyJson = new JSONObject();
            JSONObject genCfg = new JSONObject();
            try {
                JSONObject sysObj = new JSONObject();
                sysObj.put("parts", new JSONArray().put(
                    new JSONObject().put("text", ActionAgentModels.ACTION_AGENT_SYSTEM_PROMPT)
                ));
                bodyJson.put("systemInstruction", sysObj);

                JSONArray parts = new JSONArray();
                parts.put(new JSONObject().put("text", agentStepPrompt != null ? agentStepPrompt : ""));
                if (optionalScreenshotJpeg != null && optionalScreenshotJpeg.length > 0) {
                    JSONObject inlineData = new JSONObject();
                    inlineData.put("mimeType", "image/jpeg");
                    inlineData.put("data", Base64.encodeToString(optionalScreenshotJpeg, Base64.NO_WRAP));
                    parts.put(new JSONObject().put("inlineData", inlineData));
                }

                JSONObject userContent = new JSONObject();
                userContent.put("role", "user");
                userContent.put("parts", parts);
                bodyJson.put("contents", new JSONArray().put(userContent));

                genCfg.put("responseMimeType", "application/json");
                genCfg.put("temperature", 0.1);
                genCfg.put("maxOutputTokens", 320);
                attachTaskAwareThinkingConfig(genCfg, initialModel, simpleReasoning);
                bodyJson.put("generationConfig", genCfg);
            } catch (Exception e) {
                if (callback != null) {
                    callback.onError(400, "REQUEST_BUILD_ERROR", "Could not build Action Agent request.", false);
                }
                return;
            }

            RequestResult firstResult = executeModelRequest(requestId, apiKey, initialModel, bodyJson.toString());

            // Safe fallback if a model rejects thinkingConfig/thinkingLevel with HTTP 400
            if (!firstResult.success
                && firstResult.statusCode == 400
                && genCfg.has("thinkingConfig")
                && firstResult.humanMessage.toLowerCase(Locale.US).contains("thinking")) {
                genCfg.remove("thinkingConfig");
                try {
                    bodyJson.put("generationConfig", genCfg);
                } catch (Exception ignored) {}
                firstResult = executeModelRequest(requestId, apiKey, initialModel, bodyJson.toString());
            }

            if (firstResult.success) {
                if (callback != null) {
                    callback.onSuccess(firstResult.text, initialModel, firstResult.latencyMs);
                }
                return;
            }

            if (firstResult.statusCode == 404) {
                List<String> liveCandidates = discoverLiveModels(apiKey);
                // Strip model-specific thinkingConfig before retrying discovered fallback models
                genCfg.remove("thinkingConfig");
                try {
                    bodyJson.put("generationConfig", genCfg);
                } catch (Exception ignored) {}
                for (String candidate : liveCandidates) {
                    if (candidate.equalsIgnoreCase(initialModel)) continue;
                    RequestResult fallbackRes = executeModelRequest(requestId, apiKey, candidate, bodyJson.toString());
                    if (fallbackRes.success) {
                        if (callback != null) {
                            callback.onSuccess(fallbackRes.text, candidate, fallbackRes.latencyMs);
                        }
                        return;
                    }
                    if (fallbackRes.statusCode != 404 && fallbackRes.statusCode != 0) {
                        if (callback != null) {
                            callback.onError(
                                fallbackRes.statusCode,
                                fallbackRes.errorCode,
                                fallbackRes.humanMessage,
                                fallbackRes.statusCode == 429
                            );
                        }
                        return;
                    }
                }
            }

            if (callback != null) {
                callback.onError(
                    firstResult.statusCode,
                    firstResult.errorCode,
                    firstResult.humanMessage,
                    firstResult.statusCode == 429
                );
            }
        });
    }

    private static void attachTaskAwareThinkingConfig(
        JSONObject genCfg,
        String modelName,
        boolean simpleReasoning
    ) {
        if (genCfg == null || modelName == null) return;
        String lower = modelName.toLowerCase(Locale.US);
        // Gemini 4.x models use thinkingLevel (LOW / MEDIUM / HIGH / XHIGH). Never send thinkingBudget or MINIMAL.
        if (lower.contains("gemini-4") || lower.contains("helium")) {
            try {
                JSONObject thinkingCfg = new JSONObject();
                thinkingCfg.put("thinkingLevel", simpleReasoning ? "LOW" : "MEDIUM");
                genCfg.put("thinkingConfig", thinkingCfg);
            } catch (Exception ignored) {
                // Skip optional config on unexpected JSON error
            }
        }
    }

    private static final class RequestResult {
        final boolean success;
        final String text;
        final long latencyMs;
        final int statusCode;
        final String errorCode;
        final String humanMessage;

        RequestResult(
            boolean success,
            String text,
            long latencyMs,
            int statusCode,
            String errorCode,
            String humanMessage
        ) {
            this.success = success;
            this.text = text;
            this.latencyMs = latencyMs;
            this.statusCode = statusCode;
            this.errorCode = errorCode;
            this.humanMessage = humanMessage;
        }
    }

    private RequestResult executeModelRequest(
        String requestId,
        String apiKey,
        String modelName,
        String jsonPayload
    ) {
        long startedAt = System.currentTimeMillis();
        String url = buildGenerateContentUrl(modelName, apiKey);
        String maskedUrl = buildGenerateContentUrl(modelName, maskKey(apiKey));
        RequestBody requestBody = RequestBody.create(jsonPayload, JSON_MEDIA);

        int attempt = 0;
        while (true) {
            Request request = new Request.Builder()
                .url(url)
                .post(requestBody)
                .addHeader("Content-Type", "application/json")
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
                    long latencyMs = Math.max(1L, System.currentTimeMillis() - startedAt);
                    if (text.isEmpty()) {
                        return new RequestResult(
                            false,
                            "",
                            latencyMs,
                            200,
                            "EMPTY_RESPONSE",
                            "Gemini returned an empty response (filtered or blocked). Tap Retry."
                        );
                    }
                    return new RequestResult(
                        true,
                        text,
                        latencyMs,
                        code,
                        "",
                        ""
                    );
                }

                String retryAfterHeader = response.header("Retry-After");
                boolean retryable429 = false;
                if (code == 429 && attempt == 0 && retryAfterHeader != null) {
                    try {
                        long sec = Long.parseLong(retryAfterHeader.trim());
                        retryable429 = sec >= 1L && sec <= 2L;
                    } catch (NumberFormatException ignored) {
                        retryable429 = false;
                    }
                }
                boolean retryable = retryable429 || code == 503 || code == 500;
                if (retryable && attempt < MAX_RETRIES) {
                    long waitMs = computeBackoffMs(attempt, retryAfterHeader);
                    attempt++;
                    try {
                        Thread.sleep(waitMs);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return new RequestResult(false, "", 0L, 0, "CANCELLED", "Request cancelled.");
                    }
                    continue;
                }

                String detail = extractApiErrorMessage(rawBody);
                String humanMsg = mapHttpErrorToMessage(code, detail, maskedUrl);
                String errCode = code == 429
                    ? "QUOTA_EXCEEDED"
                    : (code == 401 || code == 403 ? "INVALID_API_KEY" : "HTTP_" + code);
                return new RequestResult(false, "", 0L, code, errCode, humanMsg);
            } catch (SocketTimeoutException ste) {
                if (requestId != null) activeCalls.remove(requestId);
                if (call.isCanceled()) {
                    return new RequestResult(false, "", 0L, 0, "CANCELLED", "Request cancelled.");
                }
                if (attempt < MAX_RETRIES) {
                    long waitMs = computeBackoffMs(attempt, null);
                    attempt++;
                    try {
                        Thread.sleep(waitMs);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return new RequestResult(false, "", 0L, 0, "CANCELLED", "Request cancelled.");
                    }
                    continue;
                }
                return new RequestResult(
                    false,
                    "",
                    0L,
                    0,
                    "TIMEOUT",
                    "Request timed out contacting Gemini API. Check signal and tap Retry."
                );
            } catch (IOException ioe) {
                if (requestId != null) activeCalls.remove(requestId);
                if (call.isCanceled()) {
                    return new RequestResult(false, "", 0L, 0, "CANCELLED", "Request cancelled.");
                }
                if (attempt < MAX_RETRIES) {
                    long waitMs = computeBackoffMs(attempt, null);
                    attempt++;
                    try {
                        Thread.sleep(waitMs);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return new RequestResult(false, "", 0L, 0, "CANCELLED", "Request cancelled.");
                    }
                    continue;
                }
                return new RequestResult(
                    false,
                    "",
                    0L,
                    0,
                    "NETWORK_ERROR",
                    "Network error contacting Gemini API. Check your internet connection and retry."
                );
            }
        }
    }

    private List<String> discoverLiveModels(String apiKey) {
        List<String> discovered = new ArrayList<>();
        try {
            String listUrl = API_BASE + "?key=" + encodeParam(apiKey.trim());
            Request req = new Request.Builder()
                .url(listUrl)
                .get()
                .addHeader("Accept", "application/json")
                .build();
            try (Response resp = httpClient.newCall(req).execute()) {
                if (resp.isSuccessful() && resp.body() != null) {
                    JSONObject root = new JSONObject(resp.body().string());
                    JSONArray models = root.optJSONArray("models");
                    if (models != null) {
                        List<String> allValid = new ArrayList<>();
                        for (int i = 0; i < models.length(); i++) {
                            JSONObject m = models.optJSONObject(i);
                            if (m == null) continue;
                            String name = sanitizeModelName(m.optString("name", ""));
                            if (name.isEmpty() || !name.toLowerCase(Locale.US).startsWith("gemini-")) continue;
                            if (name.toLowerCase(Locale.US).contains("embedding")
                                || name.toLowerCase(Locale.US).contains("imagen")
                                || name.toLowerCase(Locale.US).contains("veo")
                                || name.toLowerCase(Locale.US).contains("tts")) {
                                continue;
                            }
                            JSONArray methods = m.optJSONArray("supportedGenerationMethods");
                            boolean supportsGen = false;
                            if (methods != null) {
                                for (int j = 0; j < methods.length(); j++) {
                                    if ("generateContent".equals(methods.optString(j))) {
                                        supportsGen = true;
                                        break;
                                    }
                                }
                            }
                            if (supportsGen) {
                                allValid.add(name);
                            }
                        }
                        for (String preferred : PREFERRED_LIVE_MODELS) {
                            if (allValid.contains(preferred) && !discovered.contains(preferred)) {
                                discovered.add(preferred);
                            }
                        }
                        for (String any : allValid) {
                            if (any.toLowerCase(Locale.US).contains("flash") && !discovered.contains(any)) {
                                discovered.add(any);
                            }
                        }
                        for (String any : allValid) {
                            if (!discovered.contains(any)) {
                                discovered.add(any);
                            }
                        }
                    }
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "Live model discovery failed", t);
        }
        if (discovered.isEmpty()) {
            for (String preferred : PREFERRED_LIVE_MODELS) {
                discovered.add(preferred);
            }
        }
        return discovered;
    }

    private String sanitizeModelName(String rawModel) {
        String candidate = (rawModel != null && !rawModel.trim().isEmpty())
            ? rawModel.trim()
            : settingsRepo.getGeminiModel();
        if (candidate == null || candidate.trim().isEmpty()) {
            candidate = SettingsRepository.DEFAULT_GEMINI_MODEL;
        }
        candidate = candidate.trim();
        while (candidate.toLowerCase(Locale.US).startsWith("models/")) {
            candidate = candidate.substring("models/".length()).trim();
        }
        candidate = candidate.replaceAll("[^a-zA-Z0-9._-]", "");
        return candidate.isEmpty() ? SettingsRepository.DEFAULT_GEMINI_MODEL : candidate;
    }

    private static String buildGenerateContentUrl(String cleanModel, String keyValue) {
        return API_BASE + "/" + cleanModel + ":generateContent?key=" + encodeParam(keyValue);
    }

    private static String encodeParam(String raw) {
        try {
            return URLEncoder.encode(raw == null ? "" : raw.trim(), "UTF-8");
        } catch (Exception ignored) {
            return raw == null ? "" : raw.trim();
        }
    }

    private static String maskKey(String key) {
        if (key == null || key.trim().isEmpty()) return "";
        String k = key.trim();
        if (k.length() <= 8) return "****";
        return k.substring(0, 4) + "..." + k.substring(k.length() - 4);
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

    private static String mapHttpErrorToMessage(int code, String detail, String maskedUrl) {
        if (code == 400) {
            return detail.isEmpty() ? "Invalid Request Format" : "Invalid Request Format: " + detail;
        }
        if (code == 401 || code == 403) {
            return "Invalid API Key. Please verify key from aistudio.google.com";
        }
        if (code == 429) {
            return "Free Tier Quota limit reached. Wait a few seconds";
        }
        if (code == 404) {
            String base = "Model not found (HTTP 404). Endpoint attempted: POST " + maskedUrl;
            return detail.isEmpty() ? base : base + " — " + detail;
        }
        if (code >= 500) {
            return "Google Gemini service is temporarily busy (HTTP " + code + "). Please try again shortly.";
        }
        return detail.isEmpty()
            ? "Gemini API request failed (HTTP " + code + ")."
            : "Gemini API error (HTTP " + code + "): " + detail;
    }
}

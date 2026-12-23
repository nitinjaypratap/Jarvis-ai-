package com.jarvis.assistant;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import java.io.IOException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * MODULE 2: Gemini Multimodal Agent Brain (Screen-to-Action).
 *
 * Sends the live 720p JPEG screenshot + user spoken command to Gemini 2.0 Flash / 1.5 Flash
 * (or the user's configured vision model from EncryptedSharedPreferences) and parses strict JSON
 * with normalized 0-1000 screen coordinates:
 * {
 *   "spokenReply": "...",
 *   "action": { "type": "TAP|SWIPE|TYPE|BACK|HOME|WAIT", "x": 0-1000, "y": 0-1000, "toX": 0-1000, "toY": 0-1000, "text": "..." }
 * }
 */
public final class GeminiScreenAgentService {

    private static final String TAG = "JarvisScreenAgentAI";
    private static final String API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
    private static final MediaType JSON_MEDIA = MediaType.get("application/json");

    public static final String ACTION_TAP = "TAP";
    public static final String ACTION_SWIPE = "SWIPE";
    public static final String ACTION_TYPE = "TYPE";
    public static final String ACTION_BACK = "BACK";
    public static final String ACTION_HOME = "HOME";
    public static final String ACTION_WAIT = "WAIT";

    public static final String SYSTEM_INSTRUCTIONS =
        "You are J.A.R.V.I.S., an autonomous phone operator. You receive the live screenshot of the user's phone along with their spoken request.\n"
        + "Analyze the UI layout, locate the buttons, text fields, or icons needed to fulfill the user's request, and output strict JSON with normalized 0-1000 screen coordinates:\n"
        + "{\n"
        + "  \"spokenReply\": \"Short natural voice confirmation (e.g. 'Opening your chats now, Boss')\",\n"
        + "  \"action\": {\n"
        + "    \"type\": \"TAP\" | \"SWIPE\" | \"TYPE\" | \"BACK\" | \"HOME\" | \"WAIT\",\n"
        + "    \"x\": 0-1000,\n"
        + "    \"y\": 0-1000,\n"
        + "    \"toX\": 0-1000,\n"
        + "    \"toY\": 0-1000,\n"
        + "    \"text\": \"Text to type if action is TYPE\"\n"
        + "  }\n"
        + "}\n"
        + "If the user only asked a question (e.g., 'What is on my screen?'), set action.type to 'WAIT' and provide the full explanation in spokenReply.";

    private static final List<String> FALLBACK_MODELS = Arrays.asList(
        "gemini-2.0-flash",
        "gemini-1.5-flash",
        "gemini-2.5-flash",
        "gemini-4-hydrogen"
    );

    public static final class AgentAction {
        public final String type;
        public final int x;
        public final int y;
        public final int toX;
        public final int toY;
        public final String text;

        public AgentAction(String type, int x, int y, int toX, int toY, String text) {
            String upper = type == null ? ACTION_WAIT : type.trim().toUpperCase(Locale.US);
            if (!ACTION_TAP.equals(upper)
                && !ACTION_SWIPE.equals(upper)
                && !ACTION_TYPE.equals(upper)
                && !ACTION_BACK.equals(upper)
                && !ACTION_HOME.equals(upper)) {
                upper = ACTION_WAIT;
            }
            this.type = upper;
            this.x = clamp1000(x);
            this.y = clamp1000(y);
            this.toX = clamp1000(toX);
            this.toY = clamp1000(toY);
            this.text = text != null ? text : "";
        }
    }

    public static final class AgentResponse {
        public final String spokenReply;
        public final AgentAction action;
        public final String modelUsed;
        public final boolean validJson;

        public AgentResponse(String spokenReply, AgentAction action, String modelUsed, boolean validJson) {
            this.spokenReply = (spokenReply != null && !spokenReply.trim().isEmpty())
                ? spokenReply.trim()
                : "Standing by, Boss.";
            this.action = action != null ? action : new AgentAction(ACTION_WAIT, 0, 0, 0, 0, "");
            this.modelUsed = modelUsed != null ? modelUsed : "";
            this.validJson = validJson;
        }
    }

    public interface AgentCallback {
        void onResult(AgentResponse response);
        void onError(String message);
    }

    private final SettingsRepository settingsRepo;
    private final OkHttpClient httpClient;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    public GeminiScreenAgentService(Context context) {
        this.settingsRepo = SettingsRepository.getInstance(context);
        this.httpClient = new OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(35, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build();
    }

    /**
     * Analyzes the provided 720p JPEG frame + spoken instruction and returns a strict JSON action.
     */
    public void analyzeScreenAndDecide(byte[] jpegFrame, String spokenRequest, AgentCallback callback) {
        if (callback == null) return;
        String apiKey = settingsRepo.getGeminiApiKey();
        if (apiKey.isEmpty()) {
            mainHandler.post(() -> callback.onError("Gemini API key missing. Add it in Settings → AI Brain."));
            return;
        }
        if (jpegFrame == null || jpegFrame.length == 0) {
            mainHandler.post(() -> callback.onError("No screen frame available yet."));
            return;
        }
        final String prompt = (spokenRequest != null && !spokenRequest.trim().isEmpty())
            ? spokenRequest.trim()
            : "Describe what is on my screen right now.";

        executor.execute(() -> {
            try {
                List<String> candidates = buildModelCandidates();
                String lastErr = "Gemini request failed.";
                for (String model : candidates) {
                    AttemptResult result = executeGenerateRequest(apiKey, model, jpegFrame, prompt);
                    if (result.ok) {
                        AgentResponse parsed = parseAgentCommandJson(result.text, model);
                        mainHandler.post(() -> callback.onResult(parsed));
                        return;
                    }
                    lastErr = result.errorMessage;
                    if (result.statusCode != 404 && result.statusCode != 400) {
                        break;
                    }
                }
                final String finalErr = lastErr;
                mainHandler.post(() -> callback.onError(finalErr));
            } catch (Throwable t) {
                Log.e(TAG, "Screen agent inference failed", t);
                final String msg = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
                mainHandler.post(() -> callback.onError("Agent error: " + msg));
            }
        });
    }

    public void shutdown() {
        executor.shutdownNow();
    }

    private List<String> buildModelCandidates() {
        List<String> list = new ArrayList<>();
        String preferred = settingsRepo.getGeminiVisionModel();
        if (preferred != null && !preferred.trim().isEmpty()) {
            list.add(stripModelPrefix(preferred));
        }
        for (String fallback : FALLBACK_MODELS) {
            if (!list.contains(fallback)) {
                list.add(fallback);
            }
        }
        return list;
    }

    private AttemptResult executeGenerateRequest(String apiKey, String model, byte[] jpegFrame, String prompt) {
        try {
            String base64 = Base64.encodeToString(jpegFrame, Base64.NO_WRAP);

            JSONObject sysPart = new JSONObject().put("text", SYSTEM_INSTRUCTIONS);
            JSONObject sysInstruction = new JSONObject().put("parts", new JSONArray().put(sysPart));

            JSONObject inlineData = new JSONObject()
                .put("mime_type", "image/jpeg")
                .put("data", base64);
            JSONArray parts = new JSONArray()
                .put(new JSONObject().put("text", "User spoken request: " + prompt))
                .put(new JSONObject().put("inline_data", inlineData));

            JSONObject generationConfig = new JSONObject()
                .put("temperature", 0.2)
                .put("maxOutputTokens", 380)
                .put("responseMimeType", "application/json");

            JSONObject bodyJson = new JSONObject()
                .put("system_instruction", sysInstruction)
                .put("contents", new JSONArray().put(new JSONObject().put("role", "user").put("parts", parts)))
                .put("generationConfig", generationConfig);

            String encodedKey = URLEncoder.encode(apiKey, "UTF-8");
            String url = API_BASE + "/" + stripModelPrefix(model) + ":generateContent?key=" + encodedKey;
            Request request = new Request.Builder()
                .url(url)
                .post(RequestBody.create(bodyJson.toString(), JSON_MEDIA))
                .build();

            try (Response response = httpClient.newCall(request).execute()) {
                int code = response.code();
                ResponseBody body = response.body();
                String raw = body != null ? body.string() : "";
                if (!response.isSuccessful()) {
                    return AttemptResult.failure(code, extractErrorMessage(code, raw));
                }
                String text = extractCandidateText(raw);
                if (text.isEmpty()) {
                    return AttemptResult.failure(code, "Empty response from " + model);
                }
                return AttemptResult.success(text);
            }
        } catch (IOException io) {
            return AttemptResult.failure(0, "Network error: " + (io.getMessage() != null ? io.getMessage() : "timeout"));
        } catch (Throwable t) {
            return AttemptResult.failure(0, t.getMessage() != null ? t.getMessage() : "Request failed");
        }
    }

    /**
     * Parses strict JSON output (stripping markdown fences if present) with safe 0-1000 clamping.
     */
    public static AgentResponse parseAgentCommandJson(String rawText, String modelUsed) {
        String cleaned = stripCodeFences(rawText);
        int start = cleaned.indexOf('{');
        int end = cleaned.lastIndexOf('}');
        if (start >= 0 && end > start) {
            cleaned = cleaned.substring(start, end + 1);
        }
        try {
            JSONObject obj = new JSONObject(cleaned);
            String spokenReply = obj.optString("spokenReply", "Standing by, Boss.");
            JSONObject actionObj = obj.optJSONObject("action");
            if (actionObj == null) {
                return new AgentResponse(spokenReply, new AgentAction(ACTION_WAIT, 0, 0, 0, 0, ""), modelUsed, true);
            }
            String type = actionObj.optString("type", ACTION_WAIT);
            int x = actionObj.optInt("x", 500);
            int y = actionObj.optInt("y", 500);
            int toX = actionObj.optInt("toX", x);
            int toY = actionObj.optInt("toY", y);
            String text = actionObj.optString("text", "");
            return new AgentResponse(spokenReply, new AgentAction(type, x, y, toX, toY, text), modelUsed, true);
        } catch (Throwable ignored) {
            String fallbackReply = rawText != null && !rawText.trim().isEmpty()
                ? rawText.trim()
                : "I analyzed the screen but could not parse an action.";
            return new AgentResponse(fallbackReply, new AgentAction(ACTION_WAIT, 0, 0, 0, 0, ""), modelUsed, false);
        }
    }

    private static String extractCandidateText(String rawJson) {
        try {
            JSONObject root = new JSONObject(rawJson);
            JSONArray candidates = root.optJSONArray("candidates");
            if (candidates == null || candidates.length() == 0) return "";
            JSONObject content = candidates.getJSONObject(0).optJSONObject("content");
            if (content == null) return "";
            JSONArray parts = content.optJSONArray("parts");
            if (parts == null) return "";
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < parts.length(); i++) {
                JSONObject p = parts.optJSONObject(i);
                if (p != null && p.has("text")) {
                    sb.append(p.optString("text", ""));
                }
            }
            return sb.toString().trim();
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static String extractErrorMessage(int code, String rawJson) {
        try {
            JSONObject root = new JSONObject(rawJson);
            JSONObject err = root.optJSONObject("error");
            if (err != null) {
                String msg = err.optString("message", "");
                if (!msg.isEmpty()) return "HTTP " + code + ": " + msg;
            }
        } catch (Throwable ignored) {}
        return "Gemini HTTP " + code;
    }

    private static String stripCodeFences(String text) {
        if (text == null) return "";
        String t = text.trim();
        if (t.startsWith("```")) {
            int nl = t.indexOf('\n');
            if (nl >= 0) t = t.substring(nl + 1);
            if (t.endsWith("```")) t = t.substring(0, t.length() - 3);
        }
        return t.trim();
    }

    private static String stripModelPrefix(String raw) {
        String s = raw == null ? "gemini-2.0-flash" : raw.trim();
        if (s.startsWith("models/")) return s.substring("models/".length());
        return s;
    }

    private static int clamp1000(int v) {
        return Math.max(0, Math.min(1000, v));
    }

    private static final class AttemptResult {
        final boolean ok;
        final int statusCode;
        final String text;
        final String errorMessage;

        private AttemptResult(boolean ok, int statusCode, String text, String errorMessage) {
            this.ok = ok;
            this.statusCode = statusCode;
            this.text = text;
            this.errorMessage = errorMessage;
        }

        static AttemptResult success(String text) {
            return new AttemptResult(true, 200, text, "");
        }

        static AttemptResult failure(int code, String error) {
            return new AttemptResult(false, code, "", error);
        }
    }
}

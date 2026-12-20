package com.jarvis.assistant;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Defensive parser and data models for structured Gemini Screen Vision guidance:
 * { "spokenReply": "...", "highlights": [{ "type": "ring|box|arrow|step", "x": 0-1000, ... }] }.
 * Falls back cleanly to speaking and displaying plain text if JSON parsing fails.
 */
public final class ScreenCoachModels {

    private ScreenCoachModels() {}

    public static final String TYPE_RING = "ring";
    public static final String TYPE_BOX = "box";
    public static final String TYPE_ARROW = "arrow";
    public static final String TYPE_STEP = "step";

    public static final class Highlight {
        public final String type;
        public final float x;
        public final float y;
        public final float width;
        public final float height;
        public final float toX;
        public final float toY;
        public final int step;
        public final String label;

        public Highlight(
            String type,
            float x,
            float y,
            float width,
            float height,
            float toX,
            float toY,
            int step,
            String label
        ) {
            this.type = type;
            this.x = x;
            this.y = y;
            this.width = width;
            this.height = height;
            this.toX = toX;
            this.toY = toY;
            this.step = step;
            this.label = label != null ? label : "";
        }
    }

    public static final class CoachingResult {
        public final String spokenReply;
        public final List<Highlight> highlights;
        public final boolean structuredJson;

        public CoachingResult(String spokenReply, List<Highlight> highlights, boolean structuredJson) {
            this.spokenReply = spokenReply != null ? spokenReply : "";
            this.highlights = highlights != null ? highlights : new ArrayList<>();
            this.structuredJson = structuredJson;
        }
    }

    public static CoachingResult parseResponse(String rawText) {
        String safeRaw = rawText == null ? "" : rawText.trim();
        if (safeRaw.isEmpty()) {
            return new CoachingResult("I could not read that screen clearly. Please try again.", new ArrayList<>(), false);
        }

        String candidateJson = extractJsonObject(safeRaw);
        if (candidateJson != null) {
            try {
                JSONObject root = new JSONObject(candidateJson);
                String reply = root.optString("spokenReply", "").trim();
                List<Highlight> items = new ArrayList<>();
                JSONArray arr = root.optJSONArray("highlights");
                if (arr != null) {
                    int maxItems = Math.min(arr.length(), 8);
                    for (int i = 0; i < maxItems; i++) {
                        JSONObject h = arr.optJSONObject(i);
                        if (h == null) continue;
                        String rawType = h.optString("type", TYPE_RING).trim().toLowerCase(Locale.US);
                        String type;
                        if (TYPE_BOX.equals(rawType) || TYPE_ARROW.equals(rawType) || TYPE_STEP.equals(rawType)) {
                            type = rawType;
                        } else {
                            type = TYPE_RING;
                        }
                        float x = clampCoord(h.optDouble("x", 500.0));
                        float y = clampCoord(h.optDouble("y", 500.0));
                        float width = clampSize(h.optDouble("width", TYPE_BOX.equals(type) ? 180.0 : 120.0));
                        float height = clampSize(h.optDouble("height", TYPE_BOX.equals(type) ? 120.0 : 120.0));
                        float toX = clampCoord(h.optDouble("toX", x));
                        float toY = clampCoord(h.optDouble("toY", y));
                        int step = Math.max(1, h.optInt("step", i + 1));
                        String label = h.optString("label", "").trim();
                        if (label.length() > 48) {
                            label = label.substring(0, 45).trim() + "...";
                        }
                        items.add(new Highlight(type, x, y, width, height, toX, toY, step, label));
                    }
                }
                if (!reply.isEmpty() || !items.isEmpty()) {
                    String finalReply = reply.isEmpty()
                        ? "Look at the highlighted area on your screen."
                        : reply;
                    return new CoachingResult(finalReply, items, true);
                }
            } catch (Exception ignored) {
                // Fall back to plain text response below
            }
        }

        // Plain-text defensive fallback
        String cleaned = safeRaw
            .replaceAll("```(?:json)?", "")
            .replace("```", "")
            .replaceAll("\\s+", " ")
            .trim();
        if (cleaned.length() > 360) {
            cleaned = cleaned.substring(0, 357).trim() + "...";
        }
        return new CoachingResult(cleaned, new ArrayList<>(), false);
    }

    private static float clampCoord(double raw) {
        if (Double.isNaN(raw) || Double.isInfinite(raw)) return 500f;
        return (float) Math.max(0.0, Math.min(1000.0, raw));
    }

    private static float clampSize(double raw) {
        if (Double.isNaN(raw) || Double.isInfinite(raw)) return 120f;
        return (float) Math.max(24.0, Math.min(900.0, raw));
    }

    private static String extractJsonObject(String text) {
        String trimmed = text.trim();
        if (trimmed.startsWith("```")) {
            int firstNewline = trimmed.indexOf('\n');
            if (firstNewline >= 0) {
                trimmed = trimmed.substring(firstNewline + 1);
            }
            int lastFence = trimmed.lastIndexOf("```");
            if (lastFence >= 0) {
                trimmed = trimmed.substring(0, lastFence);
            }
            trimmed = trimmed.trim();
        }
        int start = trimmed.indexOf('{');
        int end = trimmed.lastIndexOf('}');
        if (start >= 0 && end > start) {
            return trimmed.substring(start, end + 1);
        }
        return null;
    }
}

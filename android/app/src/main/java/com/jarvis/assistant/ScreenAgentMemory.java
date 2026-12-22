package com.jarvis.assistant;

import android.content.Context;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Local non-sensitive navigation memory backed by SettingsRepository.
 * Stores verified UI selector hints (e.g., search button viewId per app package) so repeat
 * tasks execute faster without calling Gemini. Strictly rejects sensitive screens, passwords,
 * OTPs, banking/UPI apps, or message contents.
 */
public final class ScreenAgentMemory {

    private static final String KEY_NAV_PATTERNS = "navPatterns";
    private static final int MAX_APPS = 24;

    private static final String[] SENSITIVE_TOKENS = new String[] {
        "password", "passwd", "pwd", "otp", "pin", "mpin", "upi", "cvv",
        "card", "bank", "secret", "token", "biometric", "captcha", "passkey"
    };

    private final SettingsRepository settingsRepo;

    public ScreenAgentMemory(Context context) {
        this.settingsRepo = SettingsRepository.getInstance(context);
    }

    public static final class NavHint {
        public final String targetId;
        public final String label;
        public final long updatedAtMs;

        public NavHint(String targetId, String label, long updatedAtMs) {
            this.targetId = targetId != null ? targetId : "";
            this.label = label != null ? label : "";
            this.updatedAtMs = updatedAtMs;
        }
    }

    public synchronized NavHint getHint(String packageName, String role) {
        if (!settingsRepo.isLocalAgentMemoryEnabled()) return null;
        if (!isSafePackage(packageName) || !isSafeRole(role)) return null;

        try {
            JSONObject root = readRoot();
            JSONObject patterns = root.optJSONObject(KEY_NAV_PATTERNS);
            if (patterns == null) return null;
            JSONObject appObj = patterns.optJSONObject(packageName.toLowerCase(Locale.US));
            if (appObj == null) return null;
            JSONObject roleObj = appObj.optJSONObject(role.toLowerCase(Locale.US));
            if (roleObj == null) return null;
            String targetId = roleObj.optString("id", "").trim();
            String label = roleObj.optString("lbl", "").trim();
            if (targetId.isEmpty() && label.isEmpty()) return null;
            return new NavHint(targetId, label, roleObj.optLong("ts", 0L));
        } catch (Exception ignored) {
            return null;
        }
    }

    public synchronized void recordVerifiedHint(
        String packageName,
        String role,
        String targetId,
        String label,
        String screenSummary
    ) {
        if (!settingsRepo.isLocalAgentMemoryEnabled()) return;
        if (!isSafePackage(packageName) || !isSafeRole(role)) return;
        if (containsSensitiveToken(targetId) || containsSensitiveToken(label)) return;
        ActionAgentModels.SensitiveScreenResult sensitive =
            ActionAgentModels.checkSensitiveScreen(packageName, screenSummary);
        if (sensitive.blocked) return;

        String cleanId = targetId == null ? "" : targetId.trim();
        String cleanLabel = label == null ? "" : label.trim();
        if (cleanId.isEmpty() && cleanLabel.isEmpty()) return;
        if (cleanId.length() > 64) cleanId = cleanId.substring(0, 64);
        if (cleanLabel.length() > 40) cleanLabel = cleanLabel.substring(0, 40);

        try {
            JSONObject root = readRoot();
            JSONObject patterns = root.optJSONObject(KEY_NAV_PATTERNS);
            if (patterns == null) {
                patterns = new JSONObject();
            }
            String pkgKey = packageName.toLowerCase(Locale.US);
            JSONObject appObj = patterns.optJSONObject(pkgKey);
            if (appObj == null) {
                if (patterns.length() >= MAX_APPS) {
                    String firstKey = patterns.keys().hasNext() ? patterns.keys().next() : null;
                    if (firstKey != null) patterns.remove(firstKey);
                }
                appObj = new JSONObject();
            }
            JSONObject roleObj = new JSONObject();
            roleObj.put("id", cleanId);
            roleObj.put("lbl", cleanLabel);
            roleObj.put("ts", System.currentTimeMillis());
            appObj.put(role.toLowerCase(Locale.US), roleObj);
            patterns.put(pkgKey, appObj);
            root.put(KEY_NAV_PATTERNS, patterns);
            settingsRepo.saveLocalAgentMemoryJson(root.toString());
        } catch (Exception ignored) {
            // Keep navigation memory strictly best-effort
        }
    }

    private JSONObject readRoot() {
        String raw = settingsRepo.getLocalAgentMemoryJson();
        if (raw == null || raw.trim().isEmpty()) {
            return new JSONObject();
        }
        try {
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    private static boolean isSafePackage(String packageName) {
        if (packageName == null || packageName.trim().isEmpty()) return false;
        String pkg = packageName.trim().toLowerCase(Locale.US);
        // Never cache selectors inside messaging drafts, settings security, or system UI
        if (pkg.contains("whatsapp") || pkg.contains("telegram") || pkg.contains("messages")) {
            return false;
        }
        if (pkg.contains("systemui") || pkg.contains("packageinstaller") || pkg.contains("permission")) {
            return false;
        }
        return !ActionAgentModels.checkSensitiveScreen(pkg, "").blocked;
    }

    private static boolean isSafeRole(String role) {
        if (role == null) return false;
        String r = role.trim().toLowerCase(Locale.US);
        return "search_trigger".equals(r) || "search_input".equals(r) || "submit_button".equals(r);
    }

    private static boolean containsSensitiveToken(String text) {
        if (text == null || text.isEmpty()) return false;
        String lower = text.toLowerCase(Locale.US);
        for (String token : SENSITIVE_TOKENS) {
            if (lower.contains(token)) return true;
        }
        return false;
    }
}

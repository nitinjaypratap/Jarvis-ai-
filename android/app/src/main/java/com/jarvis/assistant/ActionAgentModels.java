package com.jarvis.assistant;

import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Pure models, strict JSON parser, prompt builder, and deterministic safety guardrails
 * for the Phase 6 JARVIS Autonomous Screen Control Action Agent.
 */
public final class ActionAgentModels {

    private ActionAgentModels() {}

    public static final int DEFAULT_MAX_STEPS = 10;

    public static final String ACTION_OPEN_APP = "OPEN_APP";
    public static final String ACTION_TAP = "TAP";
    public static final String ACTION_TYPE = "TYPE";
    public static final String ACTION_SCROLL = "SCROLL";
    public static final String ACTION_BACK = "BACK";
    public static final String ACTION_HOME = "HOME";
    public static final String ACTION_RECENTS = "RECENTS";
    public static final String ACTION_WAIT = "WAIT";
    public static final String ACTION_ASK_USER = "ASK_USER";
    public static final String ACTION_DONE = "DONE";

    public static final String PHASE_IDLE = "IDLE";
    public static final String PHASE_LISTENING = "LISTENING";
    public static final String PHASE_PLANNING = "PLANNING";
    public static final String PHASE_EXECUTING = "EXECUTING";
    public static final String PHASE_VERIFYING = "VERIFYING";
    public static final String PHASE_COMPLETED = "COMPLETED";
    public static final String PHASE_PARTIAL = "PARTIAL";
    public static final String PHASE_FAILED = "FAILED";
    public static final String PHASE_PAUSED = "PAUSED";
    public static final String PHASE_CANCELLED = "CANCELLED";

    public static final String ACTION_AGENT_SYSTEM_PROMPT =
        "JARVIS Android Action Agent. Output ONLY 1 raw JSON object (no markdown):\n"
        + "{\"thought\":\"short\",\"action\":\"OPEN_APP|TAP|TYPE|SCROLL|BACK|HOME|RECENTS|WAIT|ASK_USER|DONE\","
        + "\"targetId\":\"n0\",\"x\":0,\"y\":0,\"text\":\"\",\"submit\":true,\"requiresApproval\":false,\"spokenStatus\":\"brief\"}\n"
        + "Rules:\n"
        + "- One atomic step per turn. Prefer targetId+(x,y) from UI_TREE; use screenshot coords only if tree is sparse.\n"
        + "- TYPE: set text & submit=true for search bars, false for compose drafts.\n"
        + "- Set requiresApproval=true BEFORE sending messages, calling, deleting, payments/UPI, installs, or security changes.\n"
        + "- Never touch passwords, OTP, banking/UPI, biometric, CAPTCHA, or protected system dialogs — output ASK_USER.\n"
        + "- Output DONE when the goal is visibly achieved.";

    private static final String[] BLOCKED_PACKAGE_PREFIXES = new String[] {
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "com.phonepe.app",
        "net.one97.paytm",
        "in.org.npci.upiapp", // BHIM
        "com.mobikwik_new",
        "com.freecharge.android",
        "com.cred.android",
        "com.dreamplug.androidapp", // CRED
        "com.sbi.",
        "com.icicibank.",
        "com.hdfcbank.",
        "com.axis.",
        "com.kotak.",
        "com.bankofbaroda.",
        "com.canarabank.",
        "com.csam.icici",
        "com.enstage.wibmo",
        "com.agilebits.onepassword", // 1Password
        "com.x8bit.bitwarden",
        "com.lastpass.lpandroid",
        "keepass2android.",
        "com.dashlane",
        "com.google.android.apps.authenticator2",
        "com.azure.authenticator",
        "com.authy.authy",
    };

    private static final String[] SENSITIVE_SCREEN_KEYWORDS = new String[] {
        "enter upi pin",
        "upi pin",
        "enter mpin",
        "mpin",
        "cvv",
        "card number",
        "debit card",
        "credit card",
        "netbanking",
        "net banking",
        "master password",
        "enter password",
        "confirm password",
        "one time password",
        "enter otp",
        "passkey",
        "recovery phrase",
        "seed phrase",
        "otp verification",
        "verify it's you",
        "verify you are human",
        "captcha",
        "recaptcha",
        "biometric",
        "authorize payment",
        "confirm payment",
        "enter your pin",
        "enter pin",
        "verification code",
    };

    private static final String[] SENSITIVE_SETTINGS_KEYWORDS = new String[] {
        "security",
        "screen lock",
        "biometric",
        "fingerprint",
        "face unlock",
        "device admin",
        "factory reset",
        "erase all data",
        "reset options",
        "uninstall",
        "restricted settings",
        "accessibility",
    };

    private static final String[] APPROVAL_ACTION_KEYWORDS = new String[] {
        "send",
        "bhejo",
        "pay",
        "transfer",
        "checkout",
        "place order",
        "confirm order",
        "buy now",
        "purchase",
        "book now",
        "call ",
        "dial ",
        "delete",
        "remove",
        "uninstall",
        "erase",
        "reset",
        "submit payment",
        "proceed to pay",
        "authorize",
        "allow",
    };

    public static final class AgentStepDecision {
        public final String thought;
        public final String action;
        public final String targetId;
        public final int x;
        public final int y;
        public final String text;
        public final boolean submit;
        public final boolean requiresApproval;
        public final String spokenStatus;
        public final boolean validJson;

        public AgentStepDecision(
            String thought,
            String action,
            String targetId,
            int x,
            int y,
            String text,
            boolean submit,
            boolean requiresApproval,
            String spokenStatus,
            boolean validJson
        ) {
            this.thought = thought != null ? thought : "";
            this.action = action != null ? action : ACTION_ASK_USER;
            this.targetId = targetId != null ? targetId : "";
            this.x = Math.max(0, Math.min(1000, x));
            this.y = Math.max(0, Math.min(1000, y));
            this.text = text != null ? text : "";
            this.submit = submit;
            this.requiresApproval = requiresApproval;
            this.spokenStatus = spokenStatus != null ? spokenStatus : "";
            this.validJson = validJson;
        }

        public AgentStepDecision withApprovalRequired(boolean required, String overrideStatus) {
            return new AgentStepDecision(
                thought,
                action,
                targetId,
                x,
                y,
                text,
                submit,
                required,
                (overrideStatus != null && !overrideStatus.isEmpty()) ? overrideStatus : spokenStatus,
                validJson
            );
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("thought", thought);
                obj.put("action", action);
                obj.put("targetId", targetId);
                obj.put("x", x);
                obj.put("y", y);
                obj.put("text", text);
                obj.put("submit", submit);
                obj.put("requiresApproval", requiresApproval);
                obj.put("spokenStatus", spokenStatus);
            } catch (Exception ignored) {
                // Return partial object
            }
            return obj;
        }
    }

    public static final class SensitiveScreenResult {
        public final boolean blocked;
        public final String reason;

        public SensitiveScreenResult(boolean blocked, String reason) {
            this.blocked = blocked;
            this.reason = reason != null ? reason : "";
        }
    }

    public static SensitiveScreenResult checkSensitiveScreen(String packageName, String screenSummaryText) {
        String pkg = packageName == null ? "" : packageName.trim().toLowerCase(Locale.US);
        String summary = screenSummaryText == null ? "" : screenSummaryText.toLowerCase(Locale.US);

        for (String blockedPrefix : BLOCKED_PACKAGE_PREFIXES) {
            if (pkg.startsWith(blockedPrefix)) {
                return new SensitiveScreenResult(
                    true,
                    "Sensitive banking, UPI, or credential app detected (" + packageName + "). Autonomous control paused for your safety."
                );
            }
        }

        if ("com.android.settings".equals(pkg) || pkg.contains(".settings")) {
            for (String kw : SENSITIVE_SETTINGS_KEYWORDS) {
                if (summary.contains(kw)) {
                    return new SensitiveScreenResult(
                        true,
                        "Sensitive Android Security/System setting detected (" + kw + "). Please complete this screen manually."
                    );
                }
            }
        }

        if (pkg.contains("packageinstaller") && summary.contains("uninstall")) {
            return new SensitiveScreenResult(
                true,
                "App uninstall confirmation detected. Please confirm manually."
            );
        }

        for (String kw : SENSITIVE_SCREEN_KEYWORDS) {
            if (summary.contains(kw)) {
                return new SensitiveScreenResult(
                    true,
                    "Sensitive payment, PIN, OTP, or password prompt detected on screen. Autonomous control paused."
                );
            }
        }

        return new SensitiveScreenResult(false, "");
    }

    public static boolean mustRequireUserApproval(
        AgentStepDecision decision,
        String targetElementLabel
    ) {
        if (decision == null) return false;
        if (decision.requiresApproval) return true;
        if (ACTION_ASK_USER.equals(decision.action)) return true;

        String combined = (
            decision.thought + " " +
            decision.text + " " +
            decision.targetId + " " +
            decision.spokenStatus + " " +
            (targetElementLabel != null ? targetElementLabel : "")
        ).toLowerCase(Locale.US);

        if (ACTION_TAP.equals(decision.action) || ACTION_TYPE.equals(decision.action)) {
            for (String kw : APPROVAL_ACTION_KEYWORDS) {
                if (combined.contains(kw)) {
                    return true;
                }
            }
        }
        return false;
    }

    public static AgentStepDecision parseAgentDecision(String rawText) {
        String safe = rawText == null ? "" : rawText.trim();
        if (safe.isEmpty()) {
            return new AgentStepDecision(
                "Empty response from Gemini",
                ACTION_ASK_USER,
                "",
                500,
                500,
                "",
                false,
                true,
                "I received an empty step from Gemini. Should I retry?",
                false
            );
        }

        String candidate = extractJsonObject(safe);
        if (candidate != null) {
            try {
                JSONObject obj = new JSONObject(candidate);
                String thought = obj.optString("thought", "").trim();
                String action = normalizeAction(obj.optString("action", ACTION_ASK_USER));
                String targetId = obj.optString("targetId", "").trim();
                int x = clampCoord(obj.optDouble("x", 500.0));
                int y = clampCoord(obj.optDouble("y", 500.0));
                String text = obj.optString("text", "").trim();
                boolean submit = obj.optBoolean("submit", ACTION_TYPE.equals(action));
                boolean requiresApproval = obj.optBoolean("requiresApproval", false);
                String spoken = obj.optString("spokenStatus", "").trim();
                if (spoken.isEmpty()) {
                    spoken = defaultStatusForAction(action, text);
                }
                return new AgentStepDecision(
                    thought,
                    action,
                    targetId,
                    x,
                    y,
                    text,
                    submit,
                    requiresApproval,
                    spoken,
                    true
                );
            } catch (Exception ignored) {
                // Fall back to ASK_USER below
            }
        }

        String cleaned = safe.replaceAll("```(?:json)?", "").replace("```", "").trim();
        if (cleaned.length() > 220) cleaned = cleaned.substring(0, 217) + "...";
        return new AgentStepDecision(
            "Malformed JSON action response",
            ACTION_ASK_USER,
            "",
            500,
            500,
            "",
            false,
            true,
            cleaned.isEmpty() ? "I couldn't parse the next step clearly. Please advise." : cleaned,
            false
        );
    }

    public static String buildStepPrompt(
        String goal,
        String currentPackage,
        String uiTreeJson,
        List<String> stepHistory,
        int stepNumber,
        int maxSteps
    ) {
        String lastAction = "";
        if (stepHistory != null && !stepHistory.isEmpty()) {
            lastAction = stepHistory.get(stepHistory.size() - 1);
        }
        return buildCompactStepPrompt(goal, currentPackage, uiTreeJson, lastAction, stepNumber, maxSteps);
    }

    public static String buildCompactStepPrompt(
        String goal,
        String currentPackage,
        String uiTreeJson,
        String previousActionResult,
        int stepNumber,
        int maxSteps
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append("G:").append(goal != null ? goal.trim() : "").append('\n');
        sb.append("STEP:").append(stepNumber).append('/').append(maxSteps).append(' ');
        sb.append("PKG:").append(currentPackage != null && !currentPackage.isEmpty() ? currentPackage : "unknown").append('\n');
        if (previousActionResult != null && !previousActionResult.trim().isEmpty()) {
            sb.append("PREV:").append(previousActionResult.trim()).append('\n');
        }
        sb.append("UI:").append(uiTreeJson != null && !uiTreeJson.isEmpty() ? uiTreeJson : "[]");
        return sb.toString();
    }

    public static boolean isSecuritySensitiveCommand(String command) {
        if (command == null || command.trim().isEmpty()) return false;
        String lower = command.trim().toLowerCase(Locale.US);
        return lower.contains("delete ")
            || lower.contains("uninstall")
            || lower.contains("factory reset")
            || lower.contains("send money")
            || lower.contains("transfer money")
            || lower.contains("pay ")
            || lower.contains("upi ")
            || lower.contains("purchase")
            || lower.contains("buy now")
            || lower.contains("place order")
            || lower.contains("send message")
            || lower.contains("send email")
            || lower.contains("call ")
            || lower.contains("message bhejo")
            || lower.contains("paise bhejo")
            || lower.contains("delete karo");
    }

    private static String normalizeAction(String raw) {
        if (raw == null) return ACTION_ASK_USER;
        String up = raw.trim().toUpperCase(Locale.US);
        if (ACTION_OPEN_APP.equals(up) || "LAUNCH_APP".equals(up)) return ACTION_OPEN_APP;
        if (ACTION_TAP.equals(up) || "CLICK".equals(up)) return ACTION_TAP;
        if (ACTION_TYPE.equals(up) || "INPUT".equals(up) || "INPUT_TEXT".equals(up)) return ACTION_TYPE;
        if (ACTION_SCROLL.equals(up) || "SWIPE".equals(up)) return ACTION_SCROLL;
        if (ACTION_BACK.equals(up)) return ACTION_BACK;
        if (ACTION_HOME.equals(up)) return ACTION_HOME;
        if (ACTION_RECENTS.equals(up)) return ACTION_RECENTS;
        if (ACTION_WAIT.equals(up)) return ACTION_WAIT;
        if (ACTION_DONE.equals(up) || "COMPLETE".equals(up)) return ACTION_DONE;
        return ACTION_ASK_USER;
    }

    private static String defaultStatusForAction(String action, String text) {
        if (ACTION_OPEN_APP.equals(action)) return "Opening " + (text.isEmpty() ? "app" : text) + "…";
        if (ACTION_TAP.equals(action)) return "Tapping target…";
        if (ACTION_TYPE.equals(action)) return "Typing \"" + (text.length() > 28 ? text.substring(0, 28) + "…" : text) + "\"…";
        if (ACTION_SCROLL.equals(action)) return "Scrolling " + (text.isEmpty() ? "screen" : text.toLowerCase(Locale.US)) + "…";
        if (ACTION_BACK.equals(action)) return "Going back…";
        if (ACTION_HOME.equals(action)) return "Going to Home screen…";
        if (ACTION_RECENTS.equals(action)) return "Opening recent apps…";
        if (ACTION_WAIT.equals(action)) return "Waiting for screen to load…";
        if (ACTION_DONE.equals(action)) return "Task completed.";
        return "Waiting for your confirmation.";
    }

    private static int clampCoord(double raw) {
        if (Double.isNaN(raw) || Double.isInfinite(raw)) return 500;
        return (int) Math.max(0L, Math.min(1000L, Math.round(raw)));
    }

    private static String extractJsonObject(String text) {
        String trimmed = text.trim();
        if (trimmed.startsWith("```")) {
            int firstNewline = trimmed.indexOf('\n');
            if (firstNewline >= 0) trimmed = trimmed.substring(firstNewline + 1);
            int lastFence = trimmed.lastIndexOf("```");
            if (lastFence >= 0) trimmed = trimmed.substring(0, lastFence);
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

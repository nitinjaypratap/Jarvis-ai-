package com.jarvis.assistant;

import android.view.accessibility.AccessibilityNodeInfo;
import org.json.JSONObject;

/**
 * Reusable app-agnostic Accessibility Automation Adapter contract.
 * Keeps JarvisAccessibilityService decoupled from app-specific view IDs and labels.
 */
public interface AppAccessibilityAdapter {

    String STATUS_SENT_VERIFIED = "sent_verified";
    String STATUS_CLICK_ATTEMPTED_UNVERIFIED = "click_attempted_unverified";
    String STATUS_RECIPIENT_MISMATCH = "recipient_mismatch";
    String STATUS_TEXT_MISMATCH = "text_mismatch";
    String STATUS_BUTTON_NOT_FOUND = "button_not_found";
    String STATUS_DUPLICATE_BLOCKED = "duplicate_blocked";
    String STATUS_TIMEOUT = "timeout";
    String STATUS_ACCESSIBILITY_DISABLED = "accessibility_disabled";
    String STATUS_NOT_ARMED = "not_armed";
    String STATUS_ABORTED = "aborted";
    String STATUS_WAITING_COMPOSER = "waiting_composer";

    final class ValidationResult {
        public final boolean ok;
        public final String status;
        public final String message;

        private ValidationResult(boolean ok, String status, String message) {
            this.ok = ok;
            this.status = status != null ? status : STATUS_ABORTED;
            this.message = message != null ? message : "";
        }

        public static ValidationResult ok() {
            return new ValidationResult(true, "ok", "Screen validated.");
        }

        public static ValidationResult fail(String status, String message) {
            return new ValidationResult(false, status, message);
        }
    }

    final class SendResult {
        public final boolean ok;
        public final String status;
        public final String message;
        public final String idempotencyKey;
        public final String recipient;
        public final long timestampMs;

        public SendResult(
            boolean ok,
            String status,
            String message,
            String idempotencyKey,
            String recipient
        ) {
            this.ok = ok;
            this.status = status != null ? status : STATUS_ABORTED;
            this.message = message != null ? message : "";
            this.idempotencyKey = idempotencyKey != null ? idempotencyKey : "";
            this.recipient = recipient != null ? recipient : "";
            this.timestampMs = System.currentTimeMillis();
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("ok", ok);
                obj.put("status", status);
                obj.put("message", message);
                if (!idempotencyKey.isEmpty()) {
                    obj.put("idempotencyKey", idempotencyKey);
                }
                if (!recipient.isEmpty()) {
                    obj.put("recipient", recipient);
                }
                obj.put("timestampMs", timestampMs);
            } catch (Exception ignored) {
                // Keep empty JSONObject on unexpected serialization error
            }
            return obj;
        }
    }

    /** Returns the Android package names handled by this adapter. */
    String[] getSupportedPackages();

    /** True when this adapter supports the given foreground package name. */
    boolean supportsPackage(String packageName);

    /**
     * Pre-flight validation before clicking any target action button.
     * Implementations MUST block sensitive fields (password/OTP/MPIN/UPI PIN/CVV).
     */
    ValidationResult validateScreen(
        AccessibilityNodeInfo root,
        String packageName,
        String expectedRecipient,
        String expectedMessage
    );

    /**
     * Finds the exact target action node (e.g., Send button) using structured selectors only.
     * Must NOT rely on blind screen coordinates.
     */
    AccessibilityNodeInfo findTargetActionNode(AccessibilityNodeInfo root, String packageName);

    /**
     * Observable post-action verification (e.g., confirms composer EditText is empty/cleared).
     */
    boolean verifyPostAction(AccessibilityNodeInfo root, String packageName);
}

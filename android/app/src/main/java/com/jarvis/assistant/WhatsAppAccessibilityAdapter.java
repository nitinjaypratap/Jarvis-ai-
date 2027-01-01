package com.jarvis.assistant;

import android.graphics.Rect;
import android.os.Build;
import android.view.accessibility.AccessibilityNodeInfo;
import com.jarvis.operator.phasea.FuzzyResolution;
import com.jarvis.operator.phasea.MatchOutcome;
import com.jarvis.operator.phasea.RecipientCandidate;
import com.jarvis.operator.phasea.ScoredCandidate;
import com.jarvis.operator.phasea.SmartFuzzyMatcher;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Hardened WhatsApp adapter supporting both standard WhatsApp (com.whatsapp)
 * and WhatsApp Business (com.whatsapp.w4b).
 *
 * Strict guarantees:
 * - Unconditional sensitive input blocking (password/OTP/MPIN/UPI PIN/CVV)
 * - Pre-flight recipient header + normalized composer text verification
 * - Structured Send button lookup (viewId -> localized text -> contentDescription)
 * - NO blind coordinate tapping
 * - Honest post-send observable verification (composer cleared)
 */
public class WhatsAppAccessibilityAdapter implements AppAccessibilityAdapter {

    private static final String PKG_WHATSAPP = "com.whatsapp";
    private static final String PKG_WHATSAPP_BUSINESS = "com.whatsapp.w4b";
    private static final String[] SUPPORTED_PACKAGES = new String[] {
        PKG_WHATSAPP,
        PKG_WHATSAPP_BUSINESS
    };

    private static final int MAX_SCAN_NODES = 420;
    private static final String[] HEADER_VIEW_ID_SUFFIXES = new String[] {
        ":id/conversation_contact_name",
        ":id/toolbar_title",
        ":id/action_bar_title"
    };
    private static final String[] SEND_LABELS_LOWER = new String[] {
        "send",
        "भेजें",
        "send message"
    };

    @Override
    public String[] getSupportedPackages() {
        return SUPPORTED_PACKAGES;
    }

    @Override
    public boolean supportsPackage(String packageName) {
        if (packageName == null) return false;
        return PKG_WHATSAPP.equals(packageName) || PKG_WHATSAPP_BUSINESS.equals(packageName);
    }

    @Override
    public ValidationResult validateScreen(
        AccessibilityNodeInfo root,
        String packageName,
        String expectedRecipient,
        String expectedMessage
    ) {
        if (root == null) {
            return ValidationResult.fail(STATUS_WAITING_COMPOSER, "Active window not available yet.");
        }
        if (!supportsPackage(packageName)) {
            return ValidationResult.fail(STATUS_ABORTED, "Active screen is not WhatsApp.");
        }

        // 1. Unconditional sensitive field protection (password/OTP/MPIN/UPI PIN/CVV)
        if (JarvisAccessibilityService.hasSensitiveInputInSubtree(root)) {
            return ValidationResult.fail(
                STATUS_ABORTED,
                "Stopped safely — sensitive input field (OTP/PIN/password/UPI) detected."
            );
        }

        // 2. Confirm chat composer is visible and NOT sensitive
        AccessibilityNodeInfo composer = findComposerNode(root, packageName);
        if (composer == null) {
            return ValidationResult.fail(
                STATUS_WAITING_COMPOSER,
                "WhatsApp chat composer is not visible yet."
            );
        }
        if (JarvisAccessibilityService.isSensitiveInputNode(composer)) {
            return ValidationResult.fail(
                STATUS_ABORTED,
                "Stopped safely — composer marked as sensitive."
            );
        }

        // 3. Verify visible recipient/header text when expectedRecipient is provided
        String cleanExpectedRecipient = normalizeRecipient(expectedRecipient);
        if (!cleanExpectedRecipient.isEmpty()) {
            String visibleHeader = extractHeaderTitle(root, packageName);
            if (!visibleHeader.isEmpty() && !matchesRecipient(visibleHeader, cleanExpectedRecipient)) {
                return ValidationResult.fail(
                    STATUS_RECIPIENT_MISMATCH,
                    "Recipient mismatch — expected \"" + expectedRecipient.trim()
                        + "\" but saw \"" + visibleHeader + "\". Stopped safely."
                );
            }
        }

        // 4. Verify composer text matches expected message (trimmed/normalized)
        String actualText = readNodeText(composer);
        String normActual = normalizeMessage(actualText);
        String normExpected = normalizeMessage(expectedMessage);

        if (normActual.isEmpty()) {
            return ValidationResult.fail(
                STATUS_WAITING_COMPOSER,
                "Composer is still empty — waiting for WhatsApp pre-fill."
            );
        }

        if (!normExpected.isEmpty() && !normActual.equals(normExpected)) {
            return ValidationResult.fail(
                STATUS_TEXT_MISMATCH,
                "Message text mismatch inside WhatsApp composer — stopped safely before sending."
            );
        }

        return ValidationResult.ok();
    }

    /**
     * Strict Send button detection order (NO blind coordinate tapping):
     * 1) Known WhatsApp Send button viewId (com.whatsapp:id/send, com.whatsapp.w4b:id/send)
     * 2) Localized text match ("Send", "भेजें", "Send message")
     * 3) Content description match (case-insensitive contains "send" / "भेजें")
     * Ensures node is visible, enabled, and clickable (or walks up max 3 parents).
     */
    @Override
    public AccessibilityNodeInfo findTargetActionNode(AccessibilityNodeInfo root, String packageName) {
        if (root == null || !supportsPackage(packageName)) return null;

        // 1. Exact viewId lookup
        try {
            List<AccessibilityNodeInfo> byId = root.findAccessibilityNodeInfosByViewId(packageName + ":id/send");
            AccessibilityNodeInfo idMatch = firstClickableVisibleEnabled(byId);
            if (idMatch != null) return idMatch;
        } catch (Exception ignored) {
            // Fall through to structured label/description scan
        }

        // 2. Localized text match
        AccessibilityNodeInfo byText = findNodeByLocalizedText(root);
        if (byText != null) return byText;

        // 3. Content description match (case-insensitive contains "send" / "भेजें")
        return findNodeBySendDescription(root);
    }

    /**
     * Observable post-send check: confirms composer EditText is now empty/cleared.
     * Never returns true if root is missing, composer cannot be inspected, or text remains.
     */
    @Override
    public boolean verifyPostAction(AccessibilityNodeInfo root, String packageName) {
        if (root == null || !supportsPackage(packageName)) return false;
        AccessibilityNodeInfo composer = findComposerNode(root, packageName);
        if (composer == null) return false;
        if (JarvisAccessibilityService.isSensitiveInputNode(composer)) return false;

        String remaining = normalizeMessage(readNodeText(composer));
        if (remaining.isEmpty()) {
            return true;
        }

        // Ignore WhatsApp hint/placeholder text when API exposes isShowingHintText
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && composer.isShowingHintText()) {
            return true;
        }
        return false;
    }

    /** Finds the visible non-sensitive chat composer EditText. */
    public AccessibilityNodeInfo findComposerNode(AccessibilityNodeInfo root, String packageName) {
        if (root == null) return null;
        try {
            List<AccessibilityNodeInfo> entries =
                root.findAccessibilityNodeInfosByViewId(packageName + ":id/entry");
            if (entries != null) {
                for (AccessibilityNodeInfo node : entries) {
                    if (isVisibleNode(node) && !JarvisAccessibilityService.isSensitiveInputNode(node)) {
                        return node;
                    }
                }
            }
        } catch (Exception ignored) {
            // Fall through to BFS EditText lookup
        }

        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < MAX_SCAN_NODES) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (!isVisibleNode(node)) continue;
            CharSequence cls = node.getClassName();
            boolean isEdit = node.isEditable()
                || (cls != null && "android.widget.EditText".equals(cls.toString()));
            if (isEdit && !JarvisAccessibilityService.isSensitiveInputNode(node)) {
                return node;
            }
            enqueueChildren(queue, node);
        }
        return null;
    }

    private String extractHeaderTitle(AccessibilityNodeInfo root, String packageName) {
        for (String suffix : HEADER_VIEW_ID_SUFFIXES) {
            try {
                List<AccessibilityNodeInfo> nodes =
                    root.findAccessibilityNodeInfosByViewId(packageName + suffix);
                if (nodes != null) {
                    for (AccessibilityNodeInfo node : nodes) {
                        if (isVisibleNode(node)) {
                            String txt = readNodeText(node).trim();
                            if (!txt.isEmpty()) return txt;
                        }
                    }
                }
            } catch (Exception ignored) {
                // Continue to next header viewId candidate
            }
        }

        // Secondary header fallback: top-most TextView inside upper 16% of root bounds
        Rect rootBounds = new Rect();
        root.getBoundsInScreen(rootBounds);
        int headerMaxBottom = rootBounds.top + Math.max(180, Math.round(rootBounds.height() * 0.16f));
        Rect nodeBounds = new Rect();
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < 120) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (!isVisibleNode(node)) continue;
            CharSequence cls = node.getClassName();
            if (cls != null && "android.widget.TextView".equals(cls.toString())) {
                node.getBoundsInScreen(nodeBounds);
                if (nodeBounds.top >= rootBounds.top && nodeBounds.bottom <= headerMaxBottom) {
                    String txt = readNodeText(node).trim();
                    if (!txt.isEmpty() && !isIgnoredHeaderNoise(txt)) {
                        return txt;
                    }
                }
            }
            enqueueChildren(queue, node);
        }
        return "";
    }

    private static boolean isIgnoredHeaderNoise(String txt) {
        String lower = txt.toLowerCase(Locale.US);
        return "online".equals(lower)
            || "typing...".equals(lower)
            || lower.startsWith("last seen")
            || lower.matches("\\d{1,2}:\\d{2}.*");
    }

    private static boolean isIgnoredSearchChrome(String txt) {
        String lower = txt.trim().toLowerCase(Locale.US);
        return "chats".equals(lower)
            || "updates".equals(lower)
            || "communities".equals(lower)
            || "calls".equals(lower)
            || "search".equals(lower)
            || "search…".equals(lower)
            || "ask meta ai".equals(lower)
            || "meta ai".equals(lower)
            || "unread".equals(lower)
            || "favorites".equals(lower)
            || "favourites".equals(lower)
            || "groups".equals(lower)
            || "archived".equals(lower)
            || "locked chats".equals(lower);
    }

    private AccessibilityNodeInfo findNodeByLocalizedText(AccessibilityNodeInfo root) {
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < MAX_SCAN_NODES) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (!isVisibleNode(node) || JarvisAccessibilityService.isSensitiveInputNode(node)) {
                continue;
            }
            String txt = readNodeText(node).trim().toLowerCase(Locale.US);
            if (!txt.isEmpty()) {
                for (String label : SEND_LABELS_LOWER) {
                    if (txt.equals(label)) {
                        AccessibilityNodeInfo clickable = resolveClickableTarget(node);
                        if (clickable != null) return clickable;
                    }
                }
            }
            enqueueChildren(queue, node);
        }
        return null;
    }

    private AccessibilityNodeInfo findNodeBySendDescription(AccessibilityNodeInfo root) {
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < MAX_SCAN_NODES) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (!isVisibleNode(node) || JarvisAccessibilityService.isSensitiveInputNode(node)) {
                continue;
            }
            CharSequence descChars = node.getContentDescription();
            if (descChars != null) {
                String desc = descChars.toString().trim().toLowerCase(Locale.US);
                boolean isExcludedAction = desc.contains("payment")
                    || desc.contains("money")
                    || desc.contains("voice")
                    || desc.contains("emoji")
                    || desc.contains("sticker")
                    || desc.contains("attach");
                if (!isExcludedAction && (desc.contains("send") || desc.contains("भेजें"))) {
                    AccessibilityNodeInfo clickable = resolveClickableTarget(node);
                    if (clickable != null) return clickable;
                }
            }
            enqueueChildren(queue, node);
        }
        return null;
    }

    private static AccessibilityNodeInfo firstClickableVisibleEnabled(List<AccessibilityNodeInfo> nodes) {
        if (nodes == null) return null;
        for (AccessibilityNodeInfo node : nodes) {
            if (!isVisibleNode(node) || JarvisAccessibilityService.isSensitiveInputNode(node)) {
                continue;
            }
            AccessibilityNodeInfo target = resolveClickableTarget(node);
            if (target != null) return target;
        }
        return null;
    }

    private static AccessibilityNodeInfo resolveClickableTarget(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo current = node;
        for (int depth = 0; depth < 3 && current != null; depth++) {
            if (isVisibleNode(current) && current.isEnabled() && current.isClickable()) {
                return current;
            }
            current = current.getParent();
        }
        return null;
    }

    private static boolean isVisibleNode(AccessibilityNodeInfo node) {
        if (node == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && !node.isVisibleToUser()) {
            return false;
        }
        Rect r = new Rect();
        node.getBoundsInScreen(r);
        return r.width() > 0 && r.height() > 0;
    }

    private static void enqueueChildren(ArrayDeque<AccessibilityNodeInfo> queue, AccessibilityNodeInfo node) {
        int count = Math.min(node.getChildCount(), 36);
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) queue.add(child);
        }
    }

    private static String readNodeText(AccessibilityNodeInfo node) {
        if (node == null) return "";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && node.isShowingHintText()) {
            return "";
        }
        CharSequence cs = node.getText();
        return cs != null ? cs.toString() : "";
    }

    static String normalizeMessage(String raw) {
        if (raw == null) return "";
        return raw.replace('\u00A0', ' ').replaceAll("\\s+", " ").trim();
    }

    static String normalizeRecipient(String raw) {
        if (raw == null) return "";
        return raw.toLowerCase(Locale.US).replaceAll("[^a-z0-9\\u0900-\\u097f\\s+]", " ").replaceAll("\\s+", " ").trim();
    }

    private static boolean matchesRecipient(String visibleHeader, String cleanExpected) {
        String cleanHeader = normalizeRecipient(visibleHeader);
        if (cleanHeader.isEmpty()) return false;
        if (cleanHeader.equals(cleanExpected)) return true;
        if (cleanHeader.contains(cleanExpected) || cleanExpected.contains(cleanHeader)) {
            return true;
        }
        // Match phone digit suffix when expected recipient is a phone number
        String expectedDigits = cleanExpected.replaceAll("[^0-9]", "");
        String headerDigits = cleanHeader.replaceAll("[^0-9]", "");
        if (expectedDigits.length() >= 8 && headerDigits.length() >= 8) {
            String expTail = expectedDigits.substring(expectedDigits.length() - 8);
            String hdrTail = headerDigits.substring(headerDigits.length() - 8);
            if (expTail.equals(hdrTail)) return true;
        }
        return false;
    }

    // -------------------------------------------------------------------------
    // Phase 03.2 — Structured Smart Chat Search & Navigation Helpers
    // (No private DB access, no blind coordinate tapping, sensitive-field safe)
    // -------------------------------------------------------------------------

    public static final class VisibleChatRow {
        public final String title;
        public final String subtitle;
        public final AccessibilityNodeInfo clickableNode;
        public final int score;

        public VisibleChatRow(String title, String subtitle, AccessibilityNodeInfo clickableNode) {
            this(title, subtitle, clickableNode, -1);
        }

        public VisibleChatRow(String title, String subtitle, AccessibilityNodeInfo clickableNode, int score) {
            this.title = title != null ? title.trim() : "";
            this.subtitle = subtitle != null ? subtitle.trim() : "";
            this.clickableNode = clickableNode;
            this.score = score;
        }
    }

    /** Phase G result wrapping SmartFuzzyMatcher outcome + resolved clickable rows. */
    public static final class FuzzySearchResult {
        public final MatchOutcome outcome;
        public final int topScore;
        public final VisibleChatRow selectedRow;
        public final List<VisibleChatRow> rows;

        public FuzzySearchResult(
            MatchOutcome outcome,
            int topScore,
            VisibleChatRow selectedRow,
            List<VisibleChatRow> rows
        ) {
            this.outcome = outcome != null ? outcome : MatchOutcome.NOT_FOUND;
            this.topScore = topScore;
            this.selectedRow = selectedRow;
            this.rows = rows != null ? rows : new ArrayList<>();
        }
    }

    /** Detects a visible ProgressBar / loading indicator inside WhatsApp. */
    public boolean isLoadingIndicatorVisible(AccessibilityNodeInfo root) {
        if (root == null) return false;
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < 180) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (!isVisibleNode(node)) continue;
            CharSequence cls = node.getClassName();
            if (cls != null && "android.widget.ProgressBar".equals(cls.toString())) {
                return true;
            }
            enqueueChildren(queue, node);
        }
        return false;
    }

    /** Finds WhatsApp's structured Search button (toolbar icon / menu item). */
    public AccessibilityNodeInfo findSearchButtonNode(AccessibilityNodeInfo root, String packageName) {
        if (root == null || !supportsPackage(packageName)) return null;
        String[] searchIds = new String[] {
            packageName + ":id/menuitem_search",
            packageName + ":id/search_button",
            packageName + ":id/search"
        };
        for (String id : searchIds) {
            try {
                List<AccessibilityNodeInfo> found = root.findAccessibilityNodeInfosByViewId(id);
                AccessibilityNodeInfo hit = firstClickableVisibleEnabled(found);
                if (hit != null) return hit;
            } catch (Exception ignored) {
                // Continue to description/text fallback
            }
        }
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < MAX_SCAN_NODES) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (!isVisibleNode(node) || JarvisAccessibilityService.isSensitiveInputNode(node)) continue;
            CharSequence desc = node.getContentDescription();
            if (desc != null) {
                String d = desc.toString().trim().toLowerCase(Locale.US);
                if (d.equals("search") || d.contains("search chat") || d.contains("खोजें")) {
                    AccessibilityNodeInfo clickable = resolveClickableTarget(node);
                    if (clickable != null) return clickable;
                }
            }
            enqueueChildren(queue, node);
        }
        return null;
    }

    /** Finds the visible non-sensitive Search input EditText inside WhatsApp. */
    public AccessibilityNodeInfo findSearchInputNode(AccessibilityNodeInfo root, String packageName) {
        if (root == null || !supportsPackage(packageName)) return null;
        String[] inputIds = new String[] {
            packageName + ":id/search_input",
            packageName + ":id/search_src_text"
        };
        for (String id : inputIds) {
            try {
                List<AccessibilityNodeInfo> found = root.findAccessibilityNodeInfosByViewId(id);
                if (found != null) {
                    for (AccessibilityNodeInfo node : found) {
                        if (isVisibleNode(node) && !JarvisAccessibilityService.isSensitiveInputNode(node)) {
                            return node;
                        }
                    }
                }
            } catch (Exception ignored) {
                // Continue to BFS fallback
            }
        }
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < MAX_SCAN_NODES) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (!isVisibleNode(node) || JarvisAccessibilityService.isSensitiveInputNode(node)) continue;
            CharSequence cls = node.getClassName();
            if (cls != null && "android.widget.EditText".equals(cls.toString())) {
                CharSequence hint = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? node.getHintText() : null;
                String hintLower = hint != null ? hint.toString().toLowerCase(Locale.US) : "";
                if (hintLower.contains("search") || hintLower.contains("ask") || hintLower.contains("खोज")) {
                    return node;
                }
            }
            enqueueChildren(queue, node);
        }
        return null;
    }

    /** Extracts visible WhatsApp conversation rows matching a normalized query (bounded to 12). */
    public java.util.List<VisibleChatRow> extractMatchingConversationRows(
        AccessibilityNodeInfo root,
        String packageName,
        String rawQuery
    ) {
        java.util.List<VisibleChatRow> results = new java.util.ArrayList<>();
        if (root == null || !supportsPackage(packageName)) return results;
        String normQuery = normalizeRecipient(rawQuery);
        String queryDigits = normQuery.replaceAll("[^0-9]", "");

        String[] titleIds = new String[] {
            packageName + ":id/conversations_row_contact_name",
            packageName + ":id/contactpicker_row_name"
        };
        for (String id : titleIds) {
            try {
                List<AccessibilityNodeInfo> titleNodes = root.findAccessibilityNodeInfosByViewId(id);
                if (titleNodes == null) continue;
                for (AccessibilityNodeInfo titleNode : titleNodes) {
                    if (!isVisibleNode(titleNode) || JarvisAccessibilityService.isSensitiveInputNode(titleNode)) {
                        continue;
                    }
                    String title = readNodeText(titleNode).trim();
                    if (title.isEmpty()) continue;
                    String normTitle = normalizeRecipient(title);
                    boolean matches = normQuery.isEmpty()
                        || normTitle.equals(normQuery)
                        || normTitle.contains(normQuery)
                        || (queryDigits.length() >= 7 && normTitle.replaceAll("[^0-9]", "").contains(queryDigits));
                    if (!matches) continue;
                    AccessibilityNodeInfo clickable = resolveClickableTarget(titleNode);
                    results.add(new VisibleChatRow(title, "", clickable));
                    if (results.size() >= 12) return results;
                }
            } catch (Exception ignored) {
                // Keep searching next row viewId
            }
        }
        return results;
    }

    /** Public reusable visible header reader for Phase H mismatch detection. */
    public String getVisibleHeaderTitle(AccessibilityNodeInfo root, String packageName) {
        if (root == null || !supportsPackage(packageName)) return "";
        return extractHeaderTitle(root, packageName);
    }

    /** Public reusable recipient header check for Phase 03.2 navigation verification. */
    public boolean verifyHeaderMatchesRecipient(
        AccessibilityNodeInfo root,
        String packageName,
        String expectedRecipient
    ) {
        String cleanExpected = normalizeRecipient(expectedRecipient);
        if (cleanExpected.isEmpty()) return true;
        String header = extractHeaderTitle(root, packageName);
        if (header.isEmpty()) return false;
        return matchesRecipient(header, cleanExpected);
    }

    /**
     * Phase G: Collects visible non-sensitive WhatsApp conversation rows and runs
     * SmartFuzzyMatcher.resolveCandidates() for exact, case-insensitive, partial,
     * word-reordered, and minor typo-tolerant matching.
     *
     * Safety guarantee:
     * - NEVER populates selectedRow unless outcome == MatchOutcome.CONFIDENT_SINGLE.
     * - Actual chat header verification is still required before sending any message.
     */
    public FuzzySearchResult extractFuzzyConversationRows(
        AccessibilityNodeInfo root,
        String packageName,
        String rawQuery
    ) {
        if (root == null || !supportsPackage(packageName)) {
            return new FuzzySearchResult(MatchOutcome.NOT_FOUND, 0, null, new ArrayList<>());
        }
        String cleanQuery = rawQuery != null ? rawQuery.trim() : "";
        if (cleanQuery.isEmpty()) {
            return new FuzzySearchResult(MatchOutcome.NOT_FOUND, 0, null, new ArrayList<>());
        }

        List<RecipientCandidate> candidates = new ArrayList<>();
        Map<Integer, VisibleChatRow> rowByIndex = new HashMap<>();
        Set<String> seen = new HashSet<>();
        int idx = 0;

        String[] titleIds = new String[] {
            packageName + ":id/conversations_row_contact_name",
            packageName + ":id/contactpicker_row_name"
        };
        for (String id : titleIds) {
            try {
                List<AccessibilityNodeInfo> titleNodes = root.findAccessibilityNodeInfosByViewId(id);
                if (titleNodes == null) continue;
                for (AccessibilityNodeInfo titleNode : titleNodes) {
                    if (!isVisibleNode(titleNode) || JarvisAccessibilityService.isSensitiveInputNode(titleNode)) {
                        continue;
                    }
                    String title = readNodeText(titleNode).trim();
                    if (title.isEmpty()) continue;
                    String key = title.toLowerCase(Locale.US);
                    if (!seen.add(key)) continue;
                    AccessibilityNodeInfo clickable = resolveClickableTarget(titleNode);
                    candidates.add(new RecipientCandidate(title, idx));
                    rowByIndex.put(idx, new VisibleChatRow(title, "", clickable, 0));
                    idx++;
                    if (idx >= 24) break;
                }
            } catch (Exception ignored) {
                // Fall through to next viewId or BFS fallback
            }
            if (idx >= 24) break;
        }

        // Structured fallback when WhatsApp changes conversation row view IDs
        if (candidates.isEmpty()) {
            ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
            queue.add(root);
            int visited = 0;
            while (!queue.isEmpty() && visited < MAX_SCAN_NODES && idx < 20) {
                AccessibilityNodeInfo node = queue.poll();
                if (node == null) continue;
                visited++;
                if (!isVisibleNode(node) || JarvisAccessibilityService.isSensitiveInputNode(node)) continue;
                CharSequence cls = node.getClassName();
                if (cls != null && "android.widget.TextView".equals(cls.toString())) {
                    String title = readNodeText(node).trim();
                    if (title.length() >= 2 && !isIgnoredHeaderNoise(title)
                        && !title.equalsIgnoreCase(cleanQuery)
                        && !isIgnoredSearchChrome(title)) {
                        String key = title.toLowerCase(Locale.US);
                        if (seen.add(key)) {
                            AccessibilityNodeInfo clickable = resolveClickableTarget(node);
                            candidates.add(new RecipientCandidate(title, idx));
                            rowByIndex.put(idx, new VisibleChatRow(title, "", clickable, 0));
                            idx++;
                        }
                    }
                }
                enqueueChildren(queue, node);
            }
        }

        FuzzyResolution resolution = SmartFuzzyMatcher.resolveCandidates(cleanQuery, candidates);
        List<VisibleChatRow> scoredRows = new ArrayList<>();
        for (ScoredCandidate sc : resolution.getOptions()) {
            VisibleChatRow base = rowByIndex.get(sc.getNodeIndex());
            if (base != null) {
                scoredRows.add(new VisibleChatRow(base.title, base.subtitle, base.clickableNode, sc.getScore()));
            }
        }

        VisibleChatRow selected = null;
        if (resolution.getOutcome() == MatchOutcome.CONFIDENT_SINGLE && resolution.getSelected() != null) {
            ScoredCandidate win = resolution.getSelected();
            VisibleChatRow base = rowByIndex.get(win.getNodeIndex());
            if (base != null) {
                selected = new VisibleChatRow(base.title, base.subtitle, base.clickableNode, win.getScore());
            }
        }

        return new FuzzySearchResult(resolution.getOutcome(), resolution.getTopScore(), selected, scoredRows);
    }
}


package com.jarvis.assistant;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import com.jarvis.operator.phasea.MatchOutcome;
import com.jarvis.operator.phaseb.ActiveChatReadResult;
import com.jarvis.operator.phaseb.ActiveConversationReader;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Unified JARVIS Accessibility Service:
 * - Preserves one-tap WhatsApp confirmation auto-send (armWhatsAppAutoSend)
 * - Lightweight bounded UI Tree Serializer (max 48 visible interactive elements for 6 GB RAM)
 * - Autonomous action executors (openApp, tapNode/Coordinates via dispatchGesture,
 *   typeText via ACTION_SET_TEXT + paste fallback, scroll, global Back/Home/Recents)
 * - Double-Back press emergency stop while Action Agent is actively navigating
 */
public class JarvisAccessibilityService extends AccessibilityService {

    public static final int DEFAULT_MAX_NODES = 48;
    private static final int MAX_TRAVERSAL_VISITED = 420;
    private static final long DOUBLE_BACK_WINDOW_MS = 1200L;

    public interface EmergencyStopListener {
        void onEmergencyStop(String reason);
    }

    public interface ActionCallback {
        void onComplete(boolean success, String detail);
    }

    public interface UiChangeListener {
        void onUiChanged(String packageName, int eventType, long eventTimeMs);
    }

    public interface WhatsAppSendListener {
        void onWhatsAppSendResult(JSONObject resultJson);
    }

    public interface WhatsAppNavListener {
        void onWhatsAppNavResult(JSONObject navJson);
    }

    private static final class ArmedNavRequest {
        final String query;
        final boolean autoOpenExact;
        final long deadlineMs;
        boolean searchTapped;
        boolean queryTyped;
        boolean rowTapped;
        String selectedTitle;

        ArmedNavRequest(String query, boolean autoOpenExact, long nowMs) {
            this.query = query != null ? query.trim() : "";
            this.autoOpenExact = autoOpenExact;
            this.deadlineMs = nowMs + WA_NAV_TIMEOUT_MS;
            this.selectedTitle = "";
        }
    }

    private static final class ArmedSendRequest {
        final String expectedRecipient;
        final String expectedMessage;
        final String idempotencyKey;
        final long armedAtMs;
        final long deadlineMs;
        boolean sawTargetPackage;
        boolean clickDispatched;

        ArmedSendRequest(String expectedRecipient, String expectedMessage, String idempotencyKey, long nowMs) {
            this.expectedRecipient = expectedRecipient != null ? expectedRecipient.trim() : "";
            this.expectedMessage = expectedMessage != null ? expectedMessage : "";
            this.idempotencyKey = idempotencyKey != null ? idempotencyKey.trim() : "";
            this.armedAtMs = nowMs;
            this.deadlineMs = nowMs + WA_SEND_TIMEOUT_MS;
            this.sawTargetPackage = false;
            this.clickDispatched = false;
        }
    }

    public static final class NodeTarget {
        public final String targetId;
        public final String label;
        public final String viewId;
        public final int normX;
        public final int normY;
        public final boolean editable;
        public final boolean password;

        public NodeTarget(
            String targetId,
            String label,
            String viewId,
            int normX,
            int normY,
            boolean editable,
            boolean password
        ) {
            this.targetId = targetId != null ? targetId : "";
            this.label = label != null ? label : "";
            this.viewId = viewId != null ? viewId : "";
            this.normX = Math.max(0, Math.min(1000, normX));
            this.normY = Math.max(0, Math.min(1000, normY));
            this.editable = editable;
            this.password = password;
        }
    }

    public static final class UiTreeSnapshot {
        public final String packageName;
        public final String nodesJson;
        public final String summaryText;
        public final int nodeCount;
        public final boolean sparseUi;

        UiTreeSnapshot(
            String packageName,
            String nodesJson,
            String summaryText,
            int nodeCount,
            boolean sparseUi
        ) {
            this.packageName = packageName != null ? packageName : "";
            this.nodesJson = nodesJson != null ? nodesJson : "[]";
            this.summaryText = summaryText != null ? summaryText : "";
            this.nodeCount = nodeCount;
            this.sparseUi = sparseUi;
        }
    }

    public static final class HighlightBounds {
        public final int x;
        public final int y;
        public final int width;
        public final int height;
        public final String label;

        HighlightBounds(int x, int y, int width, int height, String label) {
            this.x = Math.max(0, Math.min(1000, x));
            this.y = Math.max(0, Math.min(1000, y));
            this.width = Math.max(40, Math.min(900, width));
            this.height = Math.max(40, Math.min(900, height));
            this.label = label != null ? label : "";
        }
    }

    private static final long WA_SEND_TIMEOUT_MS = 5_000L;
    private static final long WA_NAV_TIMEOUT_MS = 6_000L;
    private static final long WA_POLL_INTERVAL_MS = 300L;
    private static final long WA_VERIFY_DELAY_MS = 550L;
    private static final long IDEMPOTENCY_TTL_MS = 120_000L;
    private static final int MAX_IDEMPOTENCY_ENTRIES = 32;

    private static volatile JarvisAccessibilityService activeInstance = null;
    private static volatile ArmedSendRequest pendingArmedSend = null;
    private static volatile ArmedNavRequest pendingArmedNav = null;
    private static volatile boolean agentEmergencyStopArmed = false;
    private static volatile EmergencyStopListener emergencyStopListener = null;
    private static volatile UiChangeListener uiChangeListener = null;
    private static volatile WhatsAppSendListener whatsAppSendListener = null;
    private static volatile WhatsAppNavListener whatsAppNavListener = null;
    private static volatile long lastUiEventMs = 0L;
    private static volatile String lastObservedPackage = "";
    private static final Object IDEMPOTENCY_LOCK = new Object();
    private static final LinkedHashMap<String, Long> SENT_IDEMPOTENCY_CACHE =
        new LinkedHashMap<String, Long>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
                return size() > MAX_IDEMPOTENCY_ENTRIES;
            }
        };

    private static final WhatsAppAccessibilityAdapter WHATSAPP_ADAPTER = new WhatsAppAccessibilityAdapter();

    private static final Map<String, String[]> APP_ALIASES = new HashMap<>();
    static {
        APP_ALIASES.put("whatsapp", new String[] { "com.whatsapp", "com.whatsapp.w4b" });
        APP_ALIASES.put("youtube", new String[] { "com.google.android.youtube" });
        APP_ALIASES.put("chrome", new String[] { "com.android.chrome" });
        APP_ALIASES.put("gmail", new String[] { "com.google.android.gm" });
        APP_ALIASES.put("maps", new String[] { "com.google.android.apps.maps" });
        APP_ALIASES.put("google maps", new String[] { "com.google.android.apps.maps" });
        APP_ALIASES.put("play store", new String[] { "com.android.vending" });
        APP_ALIASES.put("telegram", new String[] { "org.telegram.messenger", "org.telegram.messenger.web" });
        APP_ALIASES.put("instagram", new String[] { "com.instagram.android" });
        APP_ALIASES.put("spotify", new String[] { "com.spotify.music" });
        APP_ALIASES.put("camera", new String[] { "com.android.camera", "com.google.android.GoogleCamera", "com.oplus.camera", "com.sec.android.app.camera" });
        APP_ALIASES.put("calculator", new String[] { "com.google.android.calculator", "com.android.calculator2" });
        APP_ALIASES.put("clock", new String[] { "com.google.android.deskclock", "com.android.deskclock" });
        APP_ALIASES.put("calendar", new String[] { "com.google.android.calendar" });
        APP_ALIASES.put("contacts", new String[] { "com.google.android.contacts", "com.android.contacts" });
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private long lastBackPressMs = 0L;
    private volatile boolean gesturesAborted = false;

    private final Runnable pollRunnable = new Runnable() {
        @Override
        public void run() {
            ArmedSendRequest req = pendingArmedSend;
            if (req == null || req.clickDispatched) return;
            if (gesturesAborted) {
                finishArmedSend(
                    false,
                    AppAccessibilityAdapter.STATUS_ABORTED,
                    "Stopped safely — emergency abort active.",
                    req
                );
                return;
            }
            if (System.currentTimeMillis() > req.deadlineMs) {
                finishArmedSend(
                    false,
                    req.sawTargetPackage
                        ? AppAccessibilityAdapter.STATUS_BUTTON_NOT_FOUND
                        : AppAccessibilityAdapter.STATUS_TIMEOUT,
                    req.sawTargetPackage
                        ? "Send button not found — tap Send inside WhatsApp."
                        : "Timed out waiting for WhatsApp composer — tap Send manually.",
                    req
                );
                return;
            }
            if (!tryExecuteArmedSend(req)) {
                handler.postDelayed(this, WA_POLL_INTERVAL_MS);
            }
        }
    };

    public static boolean isServiceConnected() {
        return activeInstance != null;
    }

    public static JarvisAccessibilityService getActiveInstance() {
        return activeInstance;
    }

    public static boolean isAccessibilityEnabledInSettings(Context context) {
        if (activeInstance != null) return true;
        if (context == null) return false;
        try {
            String enabledServices = Settings.Secure.getString(
                context.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (enabledServices == null || enabledServices.isEmpty()) return false;
            String componentName = context.getPackageName() + "/" + JarvisAccessibilityService.class.getName();
            String shortComponent = context.getPackageName() + "/." + JarvisAccessibilityService.class.getSimpleName();
            return enabledServices.contains(componentName) || enabledServices.contains(shortComponent);
        } catch (Exception ignored) {
            return false;
        }
    }

    public static void setAgentEmergencyStopArmed(boolean armed, EmergencyStopListener listener) {
        agentEmergencyStopArmed = armed;
        emergencyStopListener = listener;
        JarvisAccessibilityService inst = activeInstance;
        if (inst != null) {
            inst.lastBackPressMs = 0L;
        }
    }

    public static void setUiChangeListener(UiChangeListener listener) {
        uiChangeListener = listener;
    }

    public static void setWhatsAppSendListener(WhatsAppSendListener listener) {
        whatsAppSendListener = listener;
    }

    public static void setWhatsAppNavListener(WhatsAppNavListener listener) {
        whatsAppNavListener = listener;
    }

    /** Phase 03.2: Starts legitimate Accessibility chat search (never accesses private DBs). */
    public static JSONObject startWhatsAppChatSearch(String query) {
        return startArmedWhatsAppNav(query, false);
    }

    /** Phase 03.2: Starts recipient-verified Accessibility chat navigation. */
    public static JSONObject startWhatsAppChatNavigation(String recipientQuery) {
        return startArmedWhatsAppNav(recipientQuery, true);
    }

    private static JSONObject startArmedWhatsAppNav(String query, boolean autoOpenExact) {
        JarvisAccessibilityService instance = activeInstance;
        if (instance == null) {
            JSONObject disabled = buildNavJson(
                false,
                AppAccessibilityAdapter.STATUS_ACCESSIBILITY_DISABLED,
                query,
                "System Accessibility Service is OFF — enable it to auto-search inside WhatsApp.",
                null
            );
            emitWhatsAppNavResult(disabled);
            return disabled;
        }
        if (agentEmergencyStopArmed || JarvisAlarmScheduler.isFriendModeEmergencyStopActive(instance.getApplicationContext())) {
            JSONObject stopped = buildNavJson(
                false,
                "aborted",
                query,
                "Emergency Stop is active — WhatsApp search blocked.",
                null
            );
            emitWhatsAppNavResult(stopped);
            return stopped;
        }
        String cleanQuery = query != null ? query.trim() : "";
        instance.gesturesAborted = false;
        ArmedNavRequest req = new ArmedNavRequest(cleanQuery, autoOpenExact, System.currentTimeMillis());
        pendingArmedNav = req;
        instance.handler.removeCallbacks(instance.navPollRunnable);
        instance.handler.postDelayed(instance.navPollRunnable, 420L);
        return buildNavJson(
            true,
            "loading",
            cleanQuery,
            autoOpenExact
                ? "Opening WhatsApp search to verify and open \"" + cleanQuery + "\"."
                : "Opening WhatsApp chat search for \"" + cleanQuery + "\".",
            null
        );
    }

    private static void emitWhatsAppNavResult(JSONObject json) {
        WhatsAppNavListener listener = whatsAppNavListener;
        if (listener != null && json != null) {
            listener.onWhatsAppNavResult(json);
        }
    }

    private static JSONObject buildNavJson(
        boolean ok,
        String status,
        String query,
        String message,
        JSONArray results
    ) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("ok", ok);
            obj.put("status", status != null ? status : "error");
            if (query != null && !query.isEmpty()) obj.put("query", query);
            obj.put("message", message != null ? message : "");
            if (results != null) obj.put("results", results);
            obj.put("timestampMs", System.currentTimeMillis());
        } catch (Exception ignored) {
            // Keep minimal JSON
        }
        return obj;
    }

    private final Runnable navPollRunnable = new Runnable() {
        @Override
        public void run() {
            ArmedNavRequest req = pendingArmedNav;
            if (req == null) return;
            if (gesturesAborted
                || agentEmergencyStopArmed
                || JarvisAlarmScheduler.isFriendModeEmergencyStopActive(getApplicationContext())) {
                pendingArmedNav = null;
                emitWhatsAppNavResult(buildNavJson(false, "aborted", req.query, "Navigation aborted by Emergency Stop.", null));
                return;
            }
            if (System.currentTimeMillis() > req.deadlineMs) {
                pendingArmedNav = null;
                emitWhatsAppNavResult(buildNavJson(false, "timeout", req.query, "Timed out waiting for WhatsApp search screen.", null));
                return;
            }
            if (stepWhatsAppNav(req)) {
                return;
            }
            handler.postDelayed(this, WA_POLL_INTERVAL_MS);
        }
    };

    private boolean stepWhatsAppNav(ArmedNavRequest req) {
        AccessibilityNodeInfo root = safeGetRoot();
        if (root == null) return false;
        String pkg = root.getPackageName() != null ? root.getPackageName().toString() : "";
        if (!WHATSAPP_ADAPTER.supportsPackage(pkg)) return false;

        // Unconditional sensitive-field safety block
        if (hasSensitiveInputInSubtree(root)) {
            pendingArmedNav = null;
            emitWhatsAppNavResult(buildNavJson(false, "aborted", req.query, "Stopped safely — sensitive input field detected.", null));
            return true;
        }

        // Loading indicator detection — wait honestly within timeout
        if (WHATSAPP_ADAPTER.isLoadingIndicatorVisible(root)) {
            return false;
        }

        // Step 0: If a row was already tapped, verify the REAL opened chat header BEFORE
        // looking for searchInput (because the search box disappears once the chat opens).
        // Never trust fuzzy score alone to authorize a message send.
        if (req.rowTapped) {
            String expectedHeader = (req.selectedTitle != null && !req.selectedTitle.isEmpty())
                ? req.selectedTitle
                : req.query;
            String visibleHeader = WHATSAPP_ADAPTER.getVisibleHeaderTitle(root, pkg);
            if (!visibleHeader.isEmpty()) {
                if (WHATSAPP_ADAPTER.verifyHeaderMatchesRecipient(root, pkg, expectedHeader)) {
                    pendingArmedNav = null;
                    JSONObject okJson = buildNavJson(true, "navigated", expectedHeader, "Verified opened chat header: " + expectedHeader + ".", null);
                    try {
                        okJson.put("verificationStatus", "header_verified");
                        okJson.put("verifiedHeader", visibleHeader);
                        okJson.put("sourcePackage", pkg);
                    } catch (Exception ignored) {}
                    emitWhatsAppNavResult(okJson);
                    return true;
                }
                pendingArmedNav = null;
                JSONObject mismatch = buildNavJson(
                    false,
                    AppAccessibilityAdapter.STATUS_RECIPIENT_MISMATCH,
                    expectedHeader,
                    "Wrong recipient detected — expected \"" + expectedHeader + "\" but opened \"" + visibleHeader + "\". Stopped safely.",
                    null
                );
                try {
                    mismatch.put("verificationStatus", "mismatch_blocked");
                    mismatch.put("observedHeader", visibleHeader);
                    mismatch.put("sourcePackage", pkg);
                } catch (Exception ignored) {}
                emitWhatsAppNavResult(mismatch);
                return true;
            }
            return false;
        }

        // Step 1: If search input is not yet open, tap WhatsApp's structured Search icon
        AccessibilityNodeInfo searchInput = WHATSAPP_ADAPTER.findSearchInputNode(root, pkg);
        if (searchInput == null && !req.searchTapped) {
            AccessibilityNodeInfo searchBtn = WHATSAPP_ADAPTER.findSearchButtonNode(root, pkg);
            if (searchBtn != null && searchBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                req.searchTapped = true;
            }
            return false;
        }
        if (searchInput == null) {
            return false;
        }

        // Step 2: Type search query using ACTION_SET_TEXT (sensitive-field guarded)
        if (!req.queryTyped && !req.query.isEmpty()) {
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, req.query);
            if (searchInput.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
                req.queryTyped = true;
            }
            return false;
        }

        // Step 3: Inspect visible conversation rows via integrated Kotlin SmartFuzzyMatcher
        WhatsAppAccessibilityAdapter.FuzzySearchResult fuzzy =
            WHATSAPP_ADAPTER.extractFuzzyConversationRows(root, pkg, req.query);
        if (fuzzy.outcome == MatchOutcome.NOT_FOUND || fuzzy.rows.isEmpty()) {
            // Wait until deadline for search results to settle
            if (System.currentTimeMillis() > req.deadlineMs - 800L) {
                pendingArmedNav = null;
                emitWhatsAppNavResult(buildNavJson(false, "empty_results", req.query, "No WhatsApp chats matched \"" + req.query + "\".", new JSONArray()));
                return true;
            }
            return false;
        }

        JSONArray arr = new JSONArray();
        for (WhatsAppAccessibilityAdapter.VisibleChatRow row : fuzzy.rows) {
            JSONObject item = new JSONObject();
            try {
                item.put("title", row.title);
                if (!row.subtitle.isEmpty()) item.put("subtitle", row.subtitle);
                if (row.score >= 0) item.put("score", row.score);
            } catch (Exception ignored) {}
            arr.put(item);
        }

        // Hard safety rule: NEVER auto-open or auto-send when AMBIGUOUS_CHOICE or browse-only search.
        if (!req.autoOpenExact || fuzzy.outcome != MatchOutcome.CONFIDENT_SINGLE || fuzzy.selectedRow == null) {
            pendingArmedNav = null;
            String st = req.autoOpenExact ? "multiple_matches" : "results_found";
            String msg = req.autoOpenExact
                ? "Ambiguous match for \"" + req.query + "\" (top score " + fuzzy.topScore + "%) — choose the exact recipient."
                : "Found " + fuzzy.rows.size() + " matching WhatsApp chat(s) for \"" + req.query + "\".";
            emitWhatsAppNavResult(buildNavJson(!req.autoOpenExact, st, req.query, msg, arr));
            return true;
        }

        // Confident single fuzzy match -> tap row and verify real conversation header on next poll!
        WhatsAppAccessibilityAdapter.VisibleChatRow best = fuzzy.selectedRow;
        if (best.clickableNode != null && best.clickableNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            req.selectedTitle = best.title;
            req.rowTapped = true;
            return false;
        }
        pendingArmedNav = null;
        emitWhatsAppNavResult(buildNavJson(false, "error", req.query, "Found \"" + best.title + "\" (" + best.score + "%) but could not open row.", arr));
        return true;
    }

    /**
     * Phase G Task 4: Reads currently exposed messages inside the active WhatsApp chat
     * through the EXISTING JarvisAccessibilityService using integrated ActiveConversationReader.
     * Never claims full chat history (WhatsApp virtualizes RecyclerView rows).
     */
    public static List<String> readActiveWhatsAppConversation() {
        JarvisAccessibilityService instance = activeInstance;
        if (instance == null || instance.gesturesAborted || agentEmergencyStopArmed) {
            return new ArrayList<>();
        }
        return new ActiveConversationReader(instance).readVisibleMessages();
    }

    /**
     * Phase G Task 4: Bounded scroll-and-collect helper routed through the EXISTING
     * JarvisAccessibilityService and preserving Emergency Stop cancellation.
     */
    public static void scrollAndReadActiveWhatsAppConversation(
        int maxPages,
        final java.util.function.Consumer<ActiveChatReadResult> callback
    ) {
        JarvisAccessibilityService instance = activeInstance;
        if (callback == null) return;
        if (instance == null) {
            callback.accept(new ActiveChatReadResult(new ArrayList<>(), 0, "Accessibility Service is OFF."));
            return;
        }
        if (instance.gesturesAborted || agentEmergencyStopArmed
            || JarvisAlarmScheduler.isFriendModeEmergencyStopActive(instance.getApplicationContext())) {
            callback.accept(new ActiveChatReadResult(new ArrayList<>(), 0, "Emergency Stop is active — active-chat read cancelled."));
            return;
        }
        new ActiveConversationReader(instance).scrollAndCollect(maxPages, result -> {
            callback.accept(result);
            return kotlin.Unit.INSTANCE;
        });
    }

    public static long getLastUiEventMs() {
        return lastUiEventMs;
    }

    public static String getLastObservedPackage() {
        return lastObservedPackage;
    }

    /** Backwards-compatible zero-arg arm wrapper. Prefer the 3-arg verified overload. */
    public static void armWhatsAppAutoSend() {
        armWhatsAppAutoSend("", "", "");
    }

    /**
     * Path B (New Outgoing Message): arms the bounded 5-second reliable WhatsApp send engine.
     * Path A (Incoming Notification RemoteInput) remains completely separate in JarvisNotificationListenerService.
     */
    public static AppAccessibilityAdapter.SendResult armWhatsAppAutoSend(
        String expectedRecipient,
        String expectedMessage,
        String rawIdempotencyKey
    ) {
        JarvisAccessibilityService instance = activeInstance;
        if (instance == null) {
            AppAccessibilityAdapter.SendResult disabled = new AppAccessibilityAdapter.SendResult(
                false,
                AppAccessibilityAdapter.STATUS_ACCESSIBILITY_DISABLED,
                "System Accessibility Service is OFF — enable it or tap Send manually.",
                rawIdempotencyKey,
                expectedRecipient
            );
            emitWhatsAppSendResult(disabled);
            return disabled;
        }

        long nowMs = System.currentTimeMillis();
        String key = (rawIdempotencyKey != null && !rawIdempotencyKey.trim().isEmpty())
            ? rawIdempotencyKey.trim()
            : buildFallbackIdempotencyKey(expectedRecipient, expectedMessage, nowMs);

        if (isDuplicateKey(key, nowMs)) {
            AppAccessibilityAdapter.SendResult dup = new AppAccessibilityAdapter.SendResult(
                false,
                AppAccessibilityAdapter.STATUS_DUPLICATE_BLOCKED,
                "Duplicate send blocked safely — this exact message was already dispatched.",
                key,
                expectedRecipient
            );
            emitWhatsAppSendResult(dup);
            return dup;
        }

        instance.gesturesAborted = false;
        ArmedSendRequest req = new ArmedSendRequest(expectedRecipient, expectedMessage, key, nowMs);
        pendingArmedSend = req;
        instance.handler.removeCallbacks(instance.pollRunnable);
        instance.handler.postDelayed(instance.pollRunnable, 400L);

        return new AppAccessibilityAdapter.SendResult(
            true,
            "armed",
            "Armed reliable WhatsApp send verification (5s window, sensitive fields blocked).",
            key,
            expectedRecipient
        );
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        activeInstance = this;
    }

    @Override
    public void onInterrupt() {
        // No-op
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
    }

    @Override
    protected boolean onKeyEvent(KeyEvent event) {
        if (agentEmergencyStopArmed && event != null && event.getAction() == KeyEvent.ACTION_DOWN) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
                abortActiveGestures("Emergency abort via hardware volume button.");
                return true;
            }
        }
        if (
            agentEmergencyStopArmed
            && event != null
            && event.getKeyCode() == KeyEvent.KEYCODE_BACK
            && event.getAction() == KeyEvent.ACTION_UP
        ) {
            long now = System.currentTimeMillis();
            if (now - lastBackPressMs <= DOUBLE_BACK_WINDOW_MS) {
                lastBackPressMs = 0L;
                abortActiveGestures("Stopped via double Back press.");
                return true;
            }
            lastBackPressMs = now;
        }
        return super.onKeyEvent(event);
    }

    /**
     * Immediately aborts pending gestures/callbacks and triggers the registered EmergencyStopListener.
     */
    public void abortActiveGestures(String reason) {
        gesturesAborted = true;
        ArmedSendRequest req = pendingArmedSend;
        pendingArmedSend = null;
        ArmedNavRequest navReq = pendingArmedNav;
        pendingArmedNav = null;
        handler.removeCallbacksAndMessages(null);
        if (req != null && !req.clickDispatched) {
            emitWhatsAppSendResult(new AppAccessibilityAdapter.SendResult(
                false,
                AppAccessibilityAdapter.STATUS_ABORTED,
                reason != null ? reason : "Aborted by user.",
                req.idempotencyKey,
                req.expectedRecipient
            ));
        }
        if (navReq != null) {
            emitWhatsAppNavResult(buildNavJson(
                false,
                AppAccessibilityAdapter.STATUS_ABORTED,
                navReq.query,
                reason != null ? reason : "Navigation aborted by user.",
                null
            ));
        }
        EmergencyStopListener listener = emergencyStopListener;
        if (listener != null) {
            handler.post(() -> listener.onEmergencyStop(reason != null ? reason : "Aborted by user."));
        }
    }

    public void clearGestureAbort() {
        gesturesAborted = false;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        int type = event.getEventType();
        CharSequence pkgChars = event.getPackageName();
        String pkg = pkgChars != null ? pkgChars.toString() : "";

        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
            || type == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED
            || type == AccessibilityEvent.TYPE_VIEW_SCROLLED) {
            long now = System.currentTimeMillis();
            if (!pkg.isEmpty()) {
                lastObservedPackage = pkg;
            }
            if (now - lastUiEventMs >= 60L || type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
                lastUiEventMs = now;
                UiChangeListener listener = uiChangeListener;
                if (listener != null) {
                    listener.onUiChanged(pkg, type, now);
                }
            }
        }

        ArmedSendRequest req = pendingArmedSend;
        if (req == null || req.clickDispatched) return;
        if (System.currentTimeMillis() > req.deadlineMs) {
            finishArmedSend(
                false,
                req.sawTargetPackage
                    ? AppAccessibilityAdapter.STATUS_BUTTON_NOT_FOUND
                    : AppAccessibilityAdapter.STATUS_TIMEOUT,
                req.sawTargetPackage
                    ? "Send button not found — tap Send inside WhatsApp."
                    : "Timed out waiting for WhatsApp composer — tap Send manually.",
                req
            );
            return;
        }
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
            && req.sawTargetPackage
            && !pkg.isEmpty()
            && !WHATSAPP_ADAPTER.supportsPackage(pkg)
            && !pkg.equals(getPackageName())) {
            finishArmedSend(
                false,
                AppAccessibilityAdapter.STATUS_ABORTED,
                "Window changed away from WhatsApp — stopped safely.",
                req
            );
            return;
        }
        if (!WHATSAPP_ADAPTER.supportsPackage(pkg)) return;

        tryExecuteArmedSend(req);
    }

    private AccessibilityNodeInfo safeGetRoot() {
        try {
            return getRootInActiveWindow();
        } catch (Throwable ignored) {
            return null;
        }
    }

    public String getCurrentForegroundPackage() {
        AccessibilityNodeInfo root = safeGetRoot();
        if (root != null && root.getPackageName() != null) {
            String pkg = root.getPackageName().toString();
            if (!pkg.isEmpty()) {
                lastObservedPackage = pkg;
                return pkg;
            }
        }
        return lastObservedPackage;
    }

    /**
     * Reads rootInActiveWindow and extracts visible meaningful interactive nodes into
     * a compact capped JSON array so Gemini Action Agent stays low-latency on 6 GB RAM.
     */
    public UiTreeSnapshot captureUiTree(int maxNodesLimit) {
        int cap = Math.max(12, Math.min(80, maxNodesLimit));
        AccessibilityNodeInfo root = safeGetRoot();
        if (root == null) {
            return new UiTreeSnapshot("", "[]", "", 0, true);
        }

        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = Math.max(320, dm.widthPixels);
        int screenH = Math.max(320, dm.heightPixels);

        String pkg = root.getPackageName() != null ? root.getPackageName().toString() : "";
        JSONArray outArr = new JSONArray();
        StringBuilder summarySb = new StringBuilder();
        Rect bounds = new Rect();

        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        int capturedCount = 0;
        int labeledCount = 0;

        while (!queue.isEmpty() && visited < MAX_TRAVERSAL_VISITED && capturedCount < cap) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && !node.isVisibleToUser()) {
                continue;
            }

            node.getBoundsInScreen(bounds);
            boolean validBounds = bounds.width() >= 4 && bounds.height() >= 4
                && bounds.right > 0 && bounds.bottom > 0
                && bounds.left < screenW && bounds.top < screenH;

            String rawViewId = node.getViewIdResourceName();
            String shortId = shortenViewId(rawViewId);
            String cls = shortenClassName(node.getClassName());
            String txt = truncate(node.getText(), 72);
            String desc = truncate(node.getContentDescription(), 72);
            boolean clickable = node.isClickable();
            boolean editable = node.isEditable();
            boolean scrollable = node.isScrollable();

            boolean meaningful = validBounds && (
                clickable
                || editable
                || scrollable
                || !txt.isEmpty()
                || !desc.isEmpty()
            );

            // Skip giant full-screen empty clickable layout containers unless editable/text-bearing
            boolean isFullScreenBlankContainer = validBounds
                && bounds.width() >= screenW * 0.92f
                && bounds.height() >= screenH * 0.85f
                && txt.isEmpty()
                && desc.isEmpty()
                && !editable
                && !scrollable;

            if (meaningful && !isFullScreenBlankContainer) {
                int cx = Math.max(0, Math.min(screenW, bounds.centerX()));
                int cy = Math.max(0, Math.min(screenH, bounds.centerY()));
                int normX = Math.max(0, Math.min(1000, Math.round((cx * 1000f) / screenW)));
                int normY = Math.max(0, Math.min(1000, Math.round((cy * 1000f) / screenH)));

                JSONObject item = new JSONObject();
                try {
                    item.put("i", "n" + capturedCount);
                    if (!shortId.isEmpty()) item.put("id", shortId);
                    if (!cls.isEmpty()) item.put("cls", cls);
                    if (!txt.isEmpty()) item.put("txt", txt);
                    if (!desc.isEmpty()) item.put("desc", desc);
                    if (clickable) item.put("click", true);
                    if (editable) item.put("edit", true);
                    if (scrollable) item.put("scroll", true);
                    if (node.isFocused()) item.put("focus", true);
                    if (node.isPassword()) item.put("pwd", true);

                    JSONArray bArr = new JSONArray();
                    bArr.put(bounds.left);
                    bArr.put(bounds.top);
                    bArr.put(bounds.width());
                    bArr.put(bounds.height());
                    item.put("b", bArr);
                    item.put("nx", normX);
                    item.put("ny", normY);

                    outArr.put(item);
                    capturedCount++;
                    if (!txt.isEmpty() || !desc.isEmpty()) {
                        labeledCount++;
                        if (summarySb.length() < 1400) {
                            if (!txt.isEmpty()) summarySb.append(txt).append(' ');
                            if (!desc.isEmpty()) summarySb.append(desc).append(' ');
                        }
                    }
                } catch (Exception ignored) {
                    // Skip malformed node
                }
            }

            int childCount = Math.min(node.getChildCount(), 36);
            for (int c = 0; c < childCount; c++) {
                AccessibilityNodeInfo child = node.getChild(c);
                if (child != null) {
                    queue.add(child);
                }
            }
        }

        boolean sparseUi = capturedCount < 3 || labeledCount < 2;
        return new UiTreeSnapshot(
            pkg,
            outArr.toString(),
            summarySb.toString().trim(),
            capturedCount,
            sparseUi
        );
    }

    /**
     * Resolves normalized 0..1000 bounds for a target node or coordinate pair so the HUD overlay
     * can flash a cyan reticle around the exact element before tapping/typing.
     */
    public HighlightBounds resolveHighlightBounds(String targetId, int fallbackNormX, int fallbackNormY, String label) {
        AccessibilityNodeInfo root = safeGetRoot();
        if (root != null && targetId != null && !targetId.trim().isEmpty()) {
            AccessibilityNodeInfo matched = findNodeByTargetRef(root, targetId.trim(), DEFAULT_MAX_NODES);
            if (matched != null) {
                Rect r = new Rect();
                matched.getBoundsInScreen(r);
                DisplayMetrics dm = getResources().getDisplayMetrics();
                int sw = Math.max(320, dm.widthPixels);
                int sh = Math.max(320, dm.heightPixels);
                if (r.width() >= 4 && r.height() >= 4) {
                    int nx = Math.round((r.centerX() * 1000f) / sw);
                    int ny = Math.round((r.centerY() * 1000f) / sh);
                    int nw = Math.round((r.width() * 1000f) / sw);
                    int nh = Math.round((r.height() * 1000f) / sh);
                    String resolvedLabel = (label != null && !label.isEmpty())
                        ? label
                        : (!truncate(matched.getText(), 24).isEmpty()
                            ? truncate(matched.getText(), 24)
                            : truncate(matched.getContentDescription(), 24));
                    return new HighlightBounds(nx, ny, nw, nh, resolvedLabel);
                }
            }
        }
        return new HighlightBounds(fallbackNormX, fallbackNormY, 120, 110, label);
    }

    public String describeTargetElement(String targetId) {
        AccessibilityNodeInfo root = safeGetRoot();
        if (root == null || targetId == null || targetId.trim().isEmpty()) return "";
        AccessibilityNodeInfo matched = findNodeByTargetRef(root, targetId.trim(), DEFAULT_MAX_NODES);
        if (matched == null) return "";
        String txt = truncate(matched.getText(), 64);
        String desc = truncate(matched.getContentDescription(), 64);
        String id = shortenViewId(matched.getViewIdResourceName());
        return (txt + " " + desc + " " + id).trim();
    }

    public NodeTarget findSearchTriggerOrInput(String preferredHintId) {
        AccessibilityNodeInfo root = safeGetRoot();
        if (root == null) return null;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = Math.max(320, dm.widthPixels);
        int screenH = Math.max(320, dm.heightPixels);

        if (preferredHintId != null && !preferredHintId.trim().isEmpty()) {
            AccessibilityNodeInfo hinted = findNodeByTargetRef(root, preferredHintId.trim(), DEFAULT_MAX_NODES);
            if (hinted != null && !isSensitiveInputNode(hinted)) {
                return toNodeTarget(hinted, shortenViewId(hinted.getViewIdResourceName()), screenW, screenH);
            }
        }

        // First look for an already visible editable search field (skipping passwords/OTP)
        AccessibilityNodeInfo focused = null;
        try {
            focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        } catch (Exception ignored) {
            focused = null;
        }
        if (focused != null && focused.isEditable() && !isSensitiveInputNode(focused)) {
            return toNodeTarget(focused, shortenViewId(focused.getViewIdResourceName()), screenW, screenH);
        }

        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        AccessibilityNodeInfo bestTrigger = null;
        int bestScore = 0;
        String bestRef = "";

        while (!queue.isEmpty() && visited < MAX_TRAVERSAL_VISITED) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && !node.isVisibleToUser()) {
                continue;
            }
            if (isSensitiveInputNode(node)) continue;

            String shortId = shortenViewId(node.getViewIdResourceName());
            String txt = truncate(node.getText(), 48);
            String desc = truncate(node.getContentDescription(), 48);
            String combined = (shortId + " " + txt + " " + desc).toLowerCase(Locale.US);

            int score = 0;
            boolean isEdit = node.isEditable()
                || (node.getClassName() != null && "android.widget.EditText".equals(node.getClassName().toString()));
            if (isEdit && (combined.contains("search") || combined.contains("url") || combined.contains("query") || combined.contains("address") || combined.contains("omnibox"))) {
                score = 120;
            } else if (combined.contains("search_box_text") || combined.contains("search_bar") || combined.contains("url_bar") || combined.contains("menu_item_search") || combined.contains("search_button") || combined.contains("search_icon")) {
                score = 105;
            } else if (combined.contains("search") && (node.isClickable() || isEdit)) {
                score = 90;
            } else if (combined.contains("खोज") && (node.isClickable() || isEdit)) {
                score = 88;
            } else if (isEdit) {
                score = 45;
            }

            if (score > bestScore) {
                Rect r = new Rect();
                node.getBoundsInScreen(r);
                if (r.width() >= 10 && r.height() >= 10) {
                    bestScore = score;
                    bestTrigger = node;
                    bestRef = !shortId.isEmpty() ? shortId : "";
                }
            }

            int childCount = Math.min(node.getChildCount(), 36);
            for (int c = 0; c < childCount; c++) {
                AccessibilityNodeInfo child = node.getChild(c);
                if (child != null) queue.add(child);
            }
        }

        if (bestTrigger != null) {
            return toNodeTarget(bestTrigger, bestRef, screenW, screenH);
        }
        return null;
    }

    public NodeTarget findControlByLabel(String wantedLabel) {
        AccessibilityNodeInfo root = safeGetRoot();
        if (root == null || wantedLabel == null || wantedLabel.trim().isEmpty()) return null;
        String wanted = wantedLabel.trim().toLowerCase(Locale.US);
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = Math.max(320, dm.widthPixels);
        int screenH = Math.max(320, dm.heightPixels);

        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        AccessibilityNodeInfo best = null;
        int bestScore = 0;

        while (!queue.isEmpty() && visited < MAX_TRAVERSAL_VISITED) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && !node.isVisibleToUser()) {
                continue;
            }
            if (isSensitiveInputNode(node)) continue;

            String txt = truncate(node.getText(), 48).toLowerCase(Locale.US);
            String desc = truncate(node.getContentDescription(), 48).toLowerCase(Locale.US);
            String shortId = shortenViewId(node.getViewIdResourceName()).toLowerCase(Locale.US);

            int score = 0;
            if (txt.equals(wanted) || desc.equals(wanted)) {
                score = 100;
            } else if (txt.startsWith(wanted) || desc.startsWith(wanted)) {
                score = 80;
            } else if (txt.contains(wanted) || desc.contains(wanted) || shortId.contains(wanted)) {
                score = 60;
            }
            if (score > 0 && node.isClickable()) {
                score += 15;
            }
            if (score > bestScore) {
                Rect r = new Rect();
                node.getBoundsInScreen(r);
                if (r.width() >= 10 && r.height() >= 10) {
                    bestScore = score;
                    best = node;
                }
            }
            int childCount = Math.min(node.getChildCount(), 36);
            for (int c = 0; c < childCount; c++) {
                AccessibilityNodeInfo child = node.getChild(c);
                if (child != null) queue.add(child);
            }
        }
        if (best != null) {
            return toNodeTarget(best, shortenViewId(best.getViewIdResourceName()), screenW, screenH);
        }
        return null;
    }

    public boolean verifyPackageForeground(String expectedPrefix) {
        if (expectedPrefix == null || expectedPrefix.trim().isEmpty()) return true;
        String pkg = getCurrentForegroundPackage().toLowerCase(Locale.US);
        return !pkg.isEmpty() && pkg.contains(expectedPrefix.trim().toLowerCase(Locale.US));
    }

    public boolean verifySearchResultsVisible(String query) {
        UiTreeSnapshot snap = captureUiTree(36);
        String summary = snap.summaryText.toLowerCase(Locale.US);
        if (snap.nodeCount >= 5 && query != null && !query.trim().isEmpty()) {
            String[] words = query.trim().toLowerCase(Locale.US).split("\\s+");
            for (String w : words) {
                if (w.length() >= 3 && summary.contains(w)) {
                    return true;
                }
            }
        }
        return snap.nodeCount >= 8;
    }

    private NodeTarget toNodeTarget(AccessibilityNodeInfo node, String refId, int screenW, int screenH) {
        Rect r = new Rect();
        node.getBoundsInScreen(r);
        int nx = Math.max(0, Math.min(1000, Math.round((r.centerX() * 1000f) / Math.max(1, screenW))));
        int ny = Math.max(0, Math.min(1000, Math.round((r.centerY() * 1000f) / Math.max(1, screenH))));
        String shortId = shortenViewId(node.getViewIdResourceName());
        String label = !truncate(node.getText(), 32).isEmpty()
            ? truncate(node.getText(), 32)
            : truncate(node.getContentDescription(), 32);
        return new NodeTarget(
            !refId.isEmpty() ? refId : shortId,
            label,
            shortId,
            nx,
            ny,
            node.isEditable(),
            isSensitiveInputNode(node)
        );
    }

    static boolean isSensitiveInputNode(AccessibilityNodeInfo node) {
        if (node == null) return false;
        if (node.isPassword()) return true;
        String meta = (
            shortenViewId(node.getViewIdResourceName()) + " "
            + truncate(node.getText(), 40) + " "
            + truncate(node.getContentDescription(), 40)
        ).toLowerCase(Locale.US);
        return meta.contains("password")
            || meta.contains("passwd")
            || meta.contains("otp")
            || meta.contains("mpin")
            || meta.contains("upi_pin")
            || meta.contains("cvv");
    }

    public boolean openApp(Context context, String rawNameOrPackage) {
        if (context == null || rawNameOrPackage == null || rawNameOrPackage.trim().isEmpty()) {
            return false;
        }
        String query = rawNameOrPackage.trim();
        String queryLower = query.toLowerCase(Locale.US);
        String queryNorm = queryLower.replaceAll("[^a-z0-9]", "");
        PackageManager pm = context.getPackageManager();

        try {
            if ("settings".equals(queryLower) || "setting".equals(queryLower)) {
                Intent settingsIntent = new Intent(Settings.ACTION_SETTINGS);
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(settingsIntent);
                return true;
            }

            // 1. Direct package name check
            if (query.contains(".")) {
                Intent direct = pm.getLaunchIntentForPackage(query);
                if (direct != null) {
                    direct.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(direct);
                    return true;
                }
            }

            // 2. Known aliases
            String[] aliasPkgs = APP_ALIASES.get(queryLower);
            if (aliasPkgs != null) {
                for (String pkg : aliasPkgs) {
                    Intent launch = pm.getLaunchIntentForPackage(pkg);
                    if (launch != null) {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        context.startActivity(launch);
                        return true;
                    }
                }
            }

            // 3. Fuzzy launcher label search
            Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
            mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> apps = pm.queryIntentActivities(mainIntent, 0);
            ResolveInfo best = null;
            int bestScore = 0;

            for (ResolveInfo info : apps) {
                CharSequence cs = info.loadLabel(pm);
                String label = cs != null ? cs.toString() : "";
                String labelLower = label.toLowerCase(Locale.US).trim();
                String labelNorm = labelLower.replaceAll("[^a-z0-9]", "");
                String pkgLower = info.activityInfo.packageName.toLowerCase(Locale.US);

                int score = 0;
                if (labelLower.equals(queryLower) || (!queryNorm.isEmpty() && labelNorm.equals(queryNorm))) {
                    score = 100;
                } else if (labelLower.startsWith(queryLower) || (!queryNorm.isEmpty() && labelNorm.startsWith(queryNorm))) {
                    score = 80;
                } else if (labelLower.contains(queryLower) || (!queryNorm.isEmpty() && labelNorm.contains(queryNorm))) {
                    score = 60;
                } else if (!queryNorm.isEmpty() && pkgLower.contains(queryNorm)) {
                    score = 40;
                }

                if (score > bestScore) {
                    bestScore = score;
                    best = info;
                }
            }

            if (best != null) {
                Intent launch = pm.getLaunchIntentForPackage(best.activityInfo.packageName);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(launch);
                    return true;
                }
            }
        } catch (Exception ignored) {
            return false;
        }
        return false;
    }

    public void tapNodeOrCoordinates(String targetId, int normX, int normY, ActionCallback callback) {
        AccessibilityNodeInfo root = safeGetRoot();
        if (root != null && targetId != null && !targetId.trim().isEmpty()) {
            AccessibilityNodeInfo node = findNodeByTargetRef(root, targetId.trim(), DEFAULT_MAX_NODES);
            if (node != null) {
                if (clickNodeOrParent(node)) {
                    notifyActionCallback(callback, true, "Tapped element " + targetId);
                    return;
                }
                Rect rect = new Rect();
                node.getBoundsInScreen(rect);
                if (rect.width() >= 4 && rect.height() >= 4) {
                    dispatchTapPx(rect.centerX(), rect.centerY(), callback);
                    return;
                }
            }
        }

        DisplayMetrics dm = getResources().getDisplayMetrics();
        float px = (Math.max(0, Math.min(1000, normX)) / 1000f) * Math.max(320, dm.widthPixels);
        float py = (Math.max(0, Math.min(1000, normY)) / 1000f) * Math.max(320, dm.heightPixels);
        dispatchTapPx(px, py, callback);
    }

    public void typeText(
        String targetId,
        int normX,
        int normY,
        String text,
        boolean submit,
        ActionCallback callback
    ) {
        if (text == null) {
            notifyActionCallback(callback, false, "No text provided.");
            return;
        }

        AccessibilityNodeInfo root = safeGetRoot();
        AccessibilityNodeInfo targetEdit = null;

        if (root != null) {
            if (targetId != null && !targetId.trim().isEmpty()) {
                AccessibilityNodeInfo matched = findNodeByTargetRef(root, targetId.trim(), DEFAULT_MAX_NODES);
                if (matched != null && isSensitiveInputNode(matched)) {
                    notifyActionCallback(callback, false, "Blocked password/OTP input field for your safety.");
                    return;
                }
                if (matched != null && matched.isEditable()) {
                    targetEdit = matched;
                } else if (matched != null) {
                    // Tap placeholder (e.g., YouTube search box wrapper) first, then find EditText
                    clickNodeOrParent(matched);
                }
            }
            if (targetEdit == null) {
                targetEdit = findFocusedOrFirstEditable(root);
            }
        }

        if (targetEdit != null) {
            if (isSensitiveInputNode(targetEdit)) {
                notifyActionCallback(callback, false, "Blocked password/OTP input field for your safety.");
                return;
            }
            applyTextToNode(targetEdit, text, submit, callback);
            return;
        }

        // Fallback: tap target coordinates to focus search box, then retry editable lookup
        DisplayMetrics dm = getResources().getDisplayMetrics();
        float px = (Math.max(0, Math.min(1000, normX)) / 1000f) * Math.max(320, dm.widthPixels);
        float py = (Math.max(0, Math.min(1000, normY)) / 1000f) * Math.max(320, dm.heightPixels);
        dispatchTapPx(px, py, (ok, detail) -> handler.postDelayed(() -> {
            AccessibilityNodeInfo freshRoot = safeGetRoot();
            AccessibilityNodeInfo freshEdit = freshRoot != null ? findFocusedOrFirstEditable(freshRoot) : null;
            if (freshEdit != null) {
                if (isSensitiveInputNode(freshEdit)) {
                    notifyActionCallback(callback, false, "Blocked password/OTP input field for your safety.");
                    return;
                }
                applyTextToNode(freshEdit, text, submit, callback);
            } else {
                notifyActionCallback(callback, false, "Could not find editable input field on screen.");
            }
        }, 260L));
    }

    private void applyTextToNode(
        AccessibilityNodeInfo node,
        String text,
        boolean submit,
        ActionCallback callback
    ) {
        if (isSensitiveInputNode(node)) {
            notifyActionCallback(callback, false, "Blocked password/OTP input field for your safety.");
            return;
        }
        try {
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        } catch (Exception ignored) {
            // Best-effort focus
        }

        boolean textSet = false;
        try {
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
            textSet = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        } catch (Exception ignored) {
            textSet = false;
        }

        if (!textSet) {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("jarvis_input", text));
                    textSet = node.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                }
            } catch (Exception ignored) {
                textSet = false;
            }
        }

        if (!textSet) {
            notifyActionCallback(callback, false, "Failed to enter text into input field.");
            return;
        }

        if (!submit) {
            notifyActionCallback(callback, true, "Entered text without submitting.");
            return;
        }

        handler.postDelayed(() -> {
            boolean submitted = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                try {
                    submitted = node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
                } catch (Exception ignored) {
                    submitted = false;
                }
            }
            if (!submitted) {
                AccessibilityNodeInfo freshRoot = safeGetRoot();
                AccessibilityNodeInfo submitBtn = freshRoot != null ? findSubmitActionButton(freshRoot) : null;
                if (submitBtn != null) {
                    submitted = clickNodeOrParent(submitBtn);
                }
            }
            notifyActionCallback(
                callback,
                true,
                submitted ? "Entered text and submitted." : "Entered text (tap search key if keyboard stays open)."
            );
        }, 160L);
    }

    public void scrollScreen(String rawDirection, ActionCallback callback) {
        String dir = rawDirection == null ? "DOWN" : rawDirection.trim().toUpperCase(Locale.US);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            float w = Math.max(320, dm.widthPixels);
            float h = Math.max(320, dm.heightPixels);
            float sx;
            float sy;
            float ex;
            float ey;
            if ("UP".equals(dir)) {
                sx = w * 0.5f;
                sy = h * 0.28f;
                ex = w * 0.5f;
                ey = h * 0.76f;
            } else if ("LEFT".equals(dir)) {
                sx = w * 0.22f;
                sy = h * 0.5f;
                ex = w * 0.80f;
                ey = h * 0.5f;
            } else if ("RIGHT".equals(dir)) {
                sx = w * 0.80f;
                sy = h * 0.5f;
                ex = w * 0.22f;
                ey = h * 0.5f;
            } else {
                // Default DOWN -> finger swipes up to reveal lower content
                sx = w * 0.5f;
                sy = h * 0.76f;
                ex = w * 0.5f;
                ey = h * 0.28f;
            }
            Path path = new Path();
            path.moveTo(sx, sy);
            path.lineTo(ex, ey);
            GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0L, 340L))
                .build();
            boolean dispatched = dispatchGesture(gesture, new GestureResultCallback() {
                @Override
                public void onCompleted(GestureDescription gestureDescription) {
                    notifyActionCallback(callback, true, "Scrolled " + dir.toLowerCase(Locale.US));
                }

                @Override
                public void onCancelled(GestureDescription gestureDescription) {
                    notifyActionCallback(callback, false, "Scroll gesture was interrupted.");
                }
            }, handler);
            if (dispatched) return;
        }

        AccessibilityNodeInfo root = safeGetRoot();
        AccessibilityNodeInfo scrollable = root != null ? findFirstScrollable(root) : null;
        if (scrollable != null) {
            int actionId = ("UP".equals(dir) || "LEFT".equals(dir))
                ? AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                : AccessibilityNodeInfo.ACTION_SCROLL_FORWARD;
            boolean ok = scrollable.performAction(actionId);
            notifyActionCallback(callback, ok, ok ? "Scrolled " + dir.toLowerCase(Locale.US) : "Scroll unavailable");
            return;
        }
        notifyActionCallback(callback, false, "No scrollable container found.");
    }

    public boolean performGlobalNavigation(String action) {
        String up = action == null ? "" : action.trim().toUpperCase(Locale.US);
        if (ActionAgentModels.ACTION_BACK.equals(up)) {
            return performGlobalAction(GLOBAL_ACTION_BACK);
        }
        if (ActionAgentModels.ACTION_HOME.equals(up)) {
            return performGlobalAction(GLOBAL_ACTION_HOME);
        }
        if (ActionAgentModels.ACTION_RECENTS.equals(up)) {
            return performGlobalAction(GLOBAL_ACTION_RECENTS);
        }
        return false;
    }

    /**
     * Unified executor for GeminiScreenAgentService JSON actions:
     * TAP (50ms), SWIPE (300ms), TYPE (ACTION_SET_TEXT), BACK, HOME, WAIT.
     */
    public void executeAgentAction(GeminiScreenAgentService.AgentAction action, ActionCallback callback) {
        if (action == null) {
            notifyActionCallback(callback, false, "No action provided.");
            return;
        }
        if (gesturesAborted) {
            notifyActionCallback(callback, false, "Action aborted for safety.");
            return;
        }
        String type = action.type;
        if (GeminiScreenAgentService.ACTION_WAIT.equals(type)) {
            notifyActionCallback(callback, true, "Waiting / voice-only response.");
            return;
        }
        if (GeminiScreenAgentService.ACTION_BACK.equals(type)) {
            boolean ok = performGlobalAction(GLOBAL_ACTION_BACK);
            notifyActionCallback(callback, ok, ok ? "Navigated Back." : "Back action unavailable.");
            return;
        }
        if (GeminiScreenAgentService.ACTION_HOME.equals(type)) {
            boolean ok = performGlobalAction(GLOBAL_ACTION_HOME);
            notifyActionCallback(callback, ok, ok ? "Navigated Home." : "Home action unavailable.");
            return;
        }
        if (GeminiScreenAgentService.ACTION_TAP.equals(type)) {
            dispatchNormalizedTap(action.x, action.y, callback);
            return;
        }
        if (GeminiScreenAgentService.ACTION_SWIPE.equals(type)) {
            dispatchNormalizedSwipe(action.x, action.y, action.toX, action.toY, callback);
            return;
        }
        if (GeminiScreenAgentService.ACTION_TYPE.equals(type)) {
            typeText("", action.x, action.y, action.text, false, callback);
            return;
        }
        notifyActionCallback(callback, false, "Unsupported action: " + type);
    }

    /**
     * Maps normalized (0-1000) coordinates to real screen pixels and dispatches a 50ms TAP gesture.
     */
    public void dispatchNormalizedTap(int x, int y, ActionCallback callback) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            notifyActionCallback(callback, false, "Gesture taps require Android 7.0+.");
            return;
        }
        if (gesturesAborted) {
            notifyActionCallback(callback, false, "Tap aborted.");
            return;
        }
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenWidth = Math.max(320, dm.widthPixels);
        int screenHeight = Math.max(320, dm.heightPixels);
        float realX = (float) ((Math.max(0, Math.min(1000, x)) / 1000.0) * screenWidth);
        float realY = (float) ((Math.max(0, Math.min(1000, y)) / 1000.0) * screenHeight);
        float safeX = Math.max(2f, Math.min(screenWidth - 2f, realX));
        float safeY = Math.max(2f, Math.min(screenHeight - 2f, realY));

        Path tapPath = new Path();
        tapPath.moveTo(safeX, safeY);
        GestureDescription gesture = new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(tapPath, 0L, 50L))
            .build();
        boolean dispatched = dispatchGesture(gesture, new GestureResultCallback() {
            @Override
            public void onCompleted(GestureDescription gestureDescription) {
                notifyActionCallback(callback, true, "Tapped (" + Math.round(safeX) + ", " + Math.round(safeY) + ")");
            }

            @Override
            public void onCancelled(GestureDescription gestureDescription) {
                notifyActionCallback(callback, false, "Tap gesture cancelled.");
            }
        }, handler);
        if (!dispatched) {
            notifyActionCallback(callback, false, "System rejected tap gesture.");
        }
    }

    /**
     * Maps normalized (0-1000) start/end coordinates to real pixels and dispatches a smooth 300ms SWIPE gesture.
     */
    public void dispatchNormalizedSwipe(int x, int y, int toX, int toY, ActionCallback callback) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            notifyActionCallback(callback, false, "Gesture swipes require Android 7.0+.");
            return;
        }
        if (gesturesAborted) {
            notifyActionCallback(callback, false, "Swipe aborted.");
            return;
        }
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenWidth = Math.max(320, dm.widthPixels);
        int screenHeight = Math.max(320, dm.heightPixels);
        float realX = Math.max(2f, Math.min(screenWidth - 2f, (float) ((Math.max(0, Math.min(1000, x)) / 1000.0) * screenWidth)));
        float realY = Math.max(2f, Math.min(screenHeight - 2f, (float) ((Math.max(0, Math.min(1000, y)) / 1000.0) * screenHeight)));
        float realToX = Math.max(2f, Math.min(screenWidth - 2f, (float) ((Math.max(0, Math.min(1000, toX)) / 1000.0) * screenWidth)));
        float realToY = Math.max(2f, Math.min(screenHeight - 2f, (float) ((Math.max(0, Math.min(1000, toY)) / 1000.0) * screenHeight)));

        Path swipePath = new Path();
        swipePath.moveTo(realX, realY);
        swipePath.lineTo(realToX, realToY);
        GestureDescription gesture = new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(swipePath, 0L, 300L))
            .build();
        boolean dispatched = dispatchGesture(gesture, new GestureResultCallback() {
            @Override
            public void onCompleted(GestureDescription gestureDescription) {
                notifyActionCallback(
                    callback,
                    true,
                    "Swiped (" + Math.round(realX) + "," + Math.round(realY) + ") -> (" + Math.round(realToX) + "," + Math.round(realToY) + ")"
                );
            }

            @Override
            public void onCancelled(GestureDescription gestureDescription) {
                notifyActionCallback(callback, false, "Swipe gesture cancelled.");
            }
        }, handler);
        if (!dispatched) {
            notifyActionCallback(callback, false, "System rejected swipe gesture.");
        }
    }

    private void dispatchTapPx(float px, float py, ActionCallback callback) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            notifyActionCallback(callback, false, "Gesture taps require Android 7.0+.");
            return;
        }
        DisplayMetrics dm = getResources().getDisplayMetrics();
        float safeX = Math.max(2f, Math.min(Math.max(320, dm.widthPixels) - 2f, px));
        float safeY = Math.max(2f, Math.min(Math.max(320, dm.heightPixels) - 2f, py));

        Path tapPath = new Path();
        tapPath.moveTo(safeX, safeY);
        GestureDescription gesture = new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(tapPath, 0L, 65L))
            .build();
        boolean dispatched = dispatchGesture(gesture, new GestureResultCallback() {
            @Override
            public void onCompleted(GestureDescription gestureDescription) {
                notifyActionCallback(callback, true, "Tapped (" + Math.round(safeX) + ", " + Math.round(safeY) + ")");
            }

            @Override
            public void onCancelled(GestureDescription gestureDescription) {
                notifyActionCallback(callback, false, "Tap gesture cancelled.");
            }
        }, handler);
        if (!dispatched) {
            notifyActionCallback(callback, false, "System rejected tap gesture.");
        }
    }

    private void notifyActionCallback(ActionCallback cb, boolean ok, String detail) {
        if (cb != null) {
            handler.post(() -> cb.onComplete(ok, detail));
        }
    }

    private AccessibilityNodeInfo findNodeByTargetRef(AccessibilityNodeInfo root, String targetRef, int maxNodes) {
        if (root == null || targetRef == null || targetRef.isEmpty()) return null;

        // 1. Check indexed reference "n0", "n1", ... matching captureUiTree order
        int wantedIndex = -1;
        if (targetRef.startsWith("n") && targetRef.length() <= 4) {
            try {
                wantedIndex = Integer.parseInt(targetRef.substring(1));
            } catch (NumberFormatException ignored) {
                wantedIndex = -1;
            }
        }

        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = Math.max(320, dm.widthPixels);
        int screenH = Math.max(320, dm.heightPixels);
        Rect bounds = new Rect();

        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        int capturedCount = 0;

        while (!queue.isEmpty() && visited < MAX_TRAVERSAL_VISITED && capturedCount < maxNodes) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && !node.isVisibleToUser()) {
                continue;
            }

            String fullId = node.getViewIdResourceName() != null ? node.getViewIdResourceName() : "";
            String shortId = shortenViewId(fullId);
            String txt = truncate(node.getText(), 72);
            String desc = truncate(node.getContentDescription(), 72);

            if (!fullId.isEmpty() && (fullId.equals(targetRef) || shortId.equals(targetRef))) {
                return node;
            }

            node.getBoundsInScreen(bounds);
            boolean validBounds = bounds.width() >= 4 && bounds.height() >= 4
                && bounds.right > 0 && bounds.bottom > 0
                && bounds.left < screenW && bounds.top < screenH;
            boolean meaningful = validBounds && (
                node.isClickable() || node.isEditable() || node.isScrollable() || !txt.isEmpty() || !desc.isEmpty()
            );
            boolean isFullScreenBlankContainer = validBounds
                && bounds.width() >= screenW * 0.92f
                && bounds.height() >= screenH * 0.85f
                && txt.isEmpty()
                && desc.isEmpty()
                && !node.isEditable()
                && !node.isScrollable();

            if (meaningful && !isFullScreenBlankContainer) {
                if (wantedIndex == capturedCount) {
                    return node;
                }
                capturedCount++;
            }

            int childCount = Math.min(node.getChildCount(), 36);
            for (int c = 0; c < childCount; c++) {
                AccessibilityNodeInfo child = node.getChild(c);
                if (child != null) queue.add(child);
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findFocusedOrFirstEditable(AccessibilityNodeInfo root) {
        if (root == null) return null;
        try {
            AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (focused != null && focused.isEditable()) {
                return focused;
            }
        } catch (Exception ignored) {
            // Fall through to BFS
        }

        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < MAX_TRAVERSAL_VISITED) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            boolean visible = Build.VERSION.SDK_INT < Build.VERSION_CODES.JELLY_BEAN_MR2 || node.isVisibleToUser();
            if (!visible) continue;
            CharSequence cls = node.getClassName();
            if (node.isEditable() || (cls != null && "android.widget.EditText".equals(cls.toString()))) {
                return node;
            }
            int childCount = Math.min(node.getChildCount(), 36);
            for (int c = 0; c < childCount; c++) {
                AccessibilityNodeInfo child = node.getChild(c);
                if (child != null) queue.add(child);
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findFirstScrollable(AccessibilityNodeInfo root) {
        if (root == null) return null;
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < MAX_TRAVERSAL_VISITED) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (node.isScrollable()) return node;
            int childCount = Math.min(node.getChildCount(), 36);
            for (int c = 0; c < childCount; c++) {
                AccessibilityNodeInfo child = node.getChild(c);
                if (child != null) queue.add(child);
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findSubmitActionButton(AccessibilityNodeInfo root) {
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        while (!queue.isEmpty() && visited < MAX_TRAVERSAL_VISITED) {
            AccessibilityNodeInfo node = queue.poll();
            if (node == null) continue;
            visited++;
            if (node.isClickable() || !shortenViewId(node.getViewIdResourceName()).isEmpty()) {
                String label = (
                    truncate(node.getText(), 32) + " "
                    + truncate(node.getContentDescription(), 32) + " "
                    + shortenViewId(node.getViewIdResourceName())
                ).toLowerCase(Locale.US);
                if (label.contains("search_button") || label.contains("go") || label.equals("search")) {
                    return node;
                }
            }
            int childCount = Math.min(node.getChildCount(), 36);
            for (int c = 0; c < childCount; c++) {
                AccessibilityNodeInfo child = node.getChild(c);
                if (child != null) queue.add(child);
            }
        }
        return null;
    }

    private static String shortenViewId(String rawId) {
        if (rawId == null || rawId.isEmpty()) return "";
        int idx = rawId.indexOf(":id/");
        if (idx >= 0) {
            return rawId.substring(idx + 4);
        }
        return rawId;
    }

    private static String shortenClassName(CharSequence rawCls) {
        if (rawCls == null) return "";
        String s = rawCls.toString();
        int lastDot = s.lastIndexOf('.');
        return lastDot >= 0 && lastDot < s.length() - 1 ? s.substring(lastDot + 1) : s;
    }

    private static String truncate(CharSequence cs, int maxLen) {
        if (cs == null) return "";
        String clean = cs.toString().replaceAll("\\s+", " ").trim();
        if (clean.length() <= maxLen) return clean;
        return clean.substring(0, Math.max(0, maxLen - 1)).trim() + "…";
    }

    // ---- Reliable WhatsApp Send Engine (delegated to AppAccessibilityAdapter) ----

    private boolean tryExecuteArmedSend(ArmedSendRequest req) {
        if (req == null || req.clickDispatched || pendingArmedSend != req) return false;
        if (gesturesAborted) {
            finishArmedSend(
                false,
                AppAccessibilityAdapter.STATUS_ABORTED,
                "Stopped safely — emergency abort active.",
                req
            );
            return true;
        }
        if (System.currentTimeMillis() > req.deadlineMs) {
            finishArmedSend(
                false,
                req.sawTargetPackage
                    ? AppAccessibilityAdapter.STATUS_BUTTON_NOT_FOUND
                    : AppAccessibilityAdapter.STATUS_TIMEOUT,
                req.sawTargetPackage
                    ? "Send button not found — tap Send inside WhatsApp."
                    : "Timed out waiting for WhatsApp composer — tap Send manually.",
                req
            );
            return true;
        }

        AccessibilityNodeInfo root = safeGetRoot();
        if (root == null) return false;

        try {
            CharSequence rootPkgChars = root.getPackageName();
            if (rootPkgChars == null) return false;
            String pkg = rootPkgChars.toString();
            if (!WHATSAPP_ADAPTER.supportsPackage(pkg)) {
                if (req.sawTargetPackage && !pkg.equals(getPackageName())) {
                    finishArmedSend(
                        false,
                        AppAccessibilityAdapter.STATUS_ABORTED,
                        "Window changed away from WhatsApp — stopped safely.",
                        req
                    );
                    return true;
                }
                return false;
            }
            req.sawTargetPackage = true;

            AppAccessibilityAdapter.ValidationResult validation =
                WHATSAPP_ADAPTER.validateScreen(root, pkg, req.expectedRecipient, req.expectedMessage);
            if (!validation.ok) {
                if (AppAccessibilityAdapter.STATUS_WAITING_COMPOSER.equals(validation.status)) {
                    return false;
                }
                finishArmedSend(false, validation.status, validation.message, req);
                return true;
            }

            if (isDuplicateKey(req.idempotencyKey, System.currentTimeMillis())) {
                finishArmedSend(
                    false,
                    AppAccessibilityAdapter.STATUS_DUPLICATE_BLOCKED,
                    "Duplicate send blocked safely — this exact message was already dispatched.",
                    req
                );
                return true;
            }

            AccessibilityNodeInfo sendBtn = WHATSAPP_ADAPTER.findTargetActionNode(root, pkg);
            if (sendBtn == null) {
                return false;
            }

            boolean clicked = sendBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            if (!clicked) {
                return false;
            }

            // Record idempotency key immediately and disarm polling so it can NEVER click twice
            recordIdempotencyKey(req.idempotencyKey, System.currentTimeMillis());
            req.clickDispatched = true;
            pendingArmedSend = null;
            handler.removeCallbacks(pollRunnable);

            final String capturedPkg = pkg;
            handler.postDelayed(() -> {
                AccessibilityNodeInfo postRoot = safeGetRoot();
                String postPkg = (postRoot != null && postRoot.getPackageName() != null)
                    ? postRoot.getPackageName().toString()
                    : capturedPkg;
                boolean verified = postRoot != null
                    && WHATSAPP_ADAPTER.verifyPostAction(postRoot, postPkg);
                if (verified) {
                    emitWhatsAppSendResult(new AppAccessibilityAdapter.SendResult(
                        true,
                        AppAccessibilityAdapter.STATUS_SENT_VERIFIED,
                        "Sent & verified — WhatsApp composer cleared.",
                        req.idempotencyKey,
                        req.expectedRecipient
                    ));
                } else {
                    emitWhatsAppSendResult(new AppAccessibilityAdapter.SendResult(
                        false,
                        AppAccessibilityAdapter.STATUS_CLICK_ATTEMPTED_UNVERIFIED,
                        "Clicked Send, but could not verify composer cleared — check WhatsApp.",
                        req.idempotencyKey,
                        req.expectedRecipient
                    ));
                }
            }, WA_VERIFY_DELAY_MS);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void finishArmedSend(boolean ok, String status, String message, ArmedSendRequest req) {
        if (pendingArmedSend == req) {
            pendingArmedSend = null;
        }
        handler.removeCallbacks(pollRunnable);
        emitWhatsAppSendResult(new AppAccessibilityAdapter.SendResult(
            ok,
            status,
            message,
            req != null ? req.idempotencyKey : "",
            req != null ? req.expectedRecipient : ""
        ));
    }

    private static void emitWhatsAppSendResult(AppAccessibilityAdapter.SendResult result) {
        WhatsAppSendListener listener = whatsAppSendListener;
        if (listener != null && result != null) {
            listener.onWhatsAppSendResult(result.toJson());
        }
    }

    private static String buildFallbackIdempotencyKey(String recipient, String message, long nowMs) {
        String bucket = String.valueOf(nowMs / 15_000L);
        String r = WhatsAppAccessibilityAdapter.normalizeRecipient(recipient);
        String m = WhatsAppAccessibilityAdapter.normalizeMessage(message);
        return "wa-" + Integer.toHexString((r + "|" + m + "|" + bucket).hashCode());
    }

    private static boolean isDuplicateKey(String key, long nowMs) {
        if (key == null || key.isEmpty()) return false;
        synchronized (IDEMPOTENCY_LOCK) {
            Long seenAt = SENT_IDEMPOTENCY_CACHE.get(key);
            if (seenAt == null) return false;
            if (nowMs - seenAt <= IDEMPOTENCY_TTL_MS) {
                return true;
            }
            SENT_IDEMPOTENCY_CACHE.remove(key);
            return false;
        }
    }

    private static void recordIdempotencyKey(String key, long nowMs) {
        if (key == null || key.isEmpty()) return;
        synchronized (IDEMPOTENCY_LOCK) {
            SENT_IDEMPOTENCY_CACHE.put(key, nowMs);
        }
    }

    private static boolean clickNodeOrParent(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo current = node;
        for (int depth = 0; depth < 3 && current != null; depth++) {
            if (current.isClickable() && current.isEnabled()) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
            current = current.getParent();
        }
        return false;
    }

    static boolean hasSensitiveInputInSubtree(AccessibilityNodeInfo node) {
        if (node == null) return false;
        if (isSensitiveInputNode(node)) return true;
        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            if (hasSensitiveInputInSubtree(node.getChild(i))) {
                return true;
            }
        }
        return false;
    }
}

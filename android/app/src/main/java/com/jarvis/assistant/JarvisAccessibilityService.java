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
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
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

    private static volatile JarvisAccessibilityService activeInstance = null;
    private static volatile long pendingAutoSendUntilMs = 0L;
    private static volatile boolean agentEmergencyStopArmed = false;
    private static volatile EmergencyStopListener emergencyStopListener = null;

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

    private final Runnable pollRunnable = new Runnable() {
        @Override
        public void run() {
            if (System.currentTimeMillis() > pendingAutoSendUntilMs) {
                return;
            }
            if (!tryClickWhatsAppSend()) {
                handler.postDelayed(this, 350L);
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

    public static void armWhatsAppAutoSend() {
        pendingAutoSendUntilMs = System.currentTimeMillis() + 20000L;
        JarvisAccessibilityService instance = activeInstance;
        if (instance != null) {
            instance.handler.removeCallbacks(instance.pollRunnable);
            instance.handler.postDelayed(instance.pollRunnable, 450L);
        }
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
        if (
            agentEmergencyStopArmed
            && event != null
            && event.getKeyCode() == KeyEvent.KEYCODE_BACK
            && event.getAction() == KeyEvent.ACTION_UP
        ) {
            long now = System.currentTimeMillis();
            if (now - lastBackPressMs <= DOUBLE_BACK_WINDOW_MS) {
                lastBackPressMs = 0L;
                EmergencyStopListener listener = emergencyStopListener;
                if (listener != null) {
                    handler.post(() -> listener.onEmergencyStop("Stopped via double Back press."));
                }
                return true;
            }
            lastBackPressMs = now;
        }
        return super.onKeyEvent(event);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        if (System.currentTimeMillis() > pendingAutoSendUntilMs) return;

        CharSequence pkgChars = event.getPackageName();
        if (pkgChars == null) return;
        String pkg = pkgChars.toString();
        if (!"com.whatsapp".equals(pkg) && !"com.whatsapp.w4b".equals(pkg)) return;

        tryClickWhatsAppSend();
    }

    /**
     * Reads rootInActiveWindow and extracts visible meaningful interactive nodes into
     * a compact capped JSON array so Gemini Action Agent stays low-latency on 6 GB RAM.
     */
    public UiTreeSnapshot captureUiTree(int maxNodesLimit) {
        int cap = Math.max(12, Math.min(80, maxNodesLimit));
        AccessibilityNodeInfo root = null;
        try {
            root = getRootInActiveWindow();
        } catch (Exception ignored) {
            root = null;
        }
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
        AccessibilityNodeInfo root = getRootInActiveWindow();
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
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || targetId == null || targetId.trim().isEmpty()) return "";
        AccessibilityNodeInfo matched = findNodeByTargetRef(root, targetId.trim(), DEFAULT_MAX_NODES);
        if (matched == null) return "";
        String txt = truncate(matched.getText(), 64);
        String desc = truncate(matched.getContentDescription(), 64);
        String id = shortenViewId(matched.getViewIdResourceName());
        return (txt + " " + desc + " " + id).trim();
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
        AccessibilityNodeInfo root = getRootInActiveWindow();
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

        AccessibilityNodeInfo root = getRootInActiveWindow();
        AccessibilityNodeInfo targetEdit = null;

        if (root != null) {
            if (targetId != null && !targetId.trim().isEmpty()) {
                AccessibilityNodeInfo matched = findNodeByTargetRef(root, targetId.trim(), DEFAULT_MAX_NODES);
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
            applyTextToNode(targetEdit, text, submit, callback);
            return;
        }

        // Fallback: tap target coordinates to focus search box, then retry editable lookup
        DisplayMetrics dm = getResources().getDisplayMetrics();
        float px = (Math.max(0, Math.min(1000, normX)) / 1000f) * Math.max(320, dm.widthPixels);
        float py = (Math.max(0, Math.min(1000, normY)) / 1000f) * Math.max(320, dm.heightPixels);
        dispatchTapPx(px, py, (ok, detail) -> handler.postDelayed(() -> {
            AccessibilityNodeInfo freshRoot = getRootInActiveWindow();
            AccessibilityNodeInfo freshEdit = freshRoot != null ? findFocusedOrFirstEditable(freshRoot) : null;
            if (freshEdit != null) {
                applyTextToNode(freshEdit, text, submit, callback);
            } else {
                notifyActionCallback(callback, false, "Could not find editable input field on screen.");
            }
        }, 420L));
    }

    private void applyTextToNode(
        AccessibilityNodeInfo node,
        String text,
        boolean submit,
        ActionCallback callback
    ) {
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
                AccessibilityNodeInfo freshRoot = getRootInActiveWindow();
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
        }, 280L);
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

        AccessibilityNodeInfo root = getRootInActiveWindow();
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

    // ---- Existing WhatsApp auto-send (only runs when explicitly armed) ----

    private boolean tryClickWhatsAppSend() {
        if (System.currentTimeMillis() > pendingAutoSendUntilMs) return false;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;

        try {
            CharSequence rootPkgChars = root.getPackageName();
            if (rootPkgChars == null) return false;
            String pkg = rootPkgChars.toString();
            if (!"com.whatsapp".equals(pkg) && !"com.whatsapp.w4b".equals(pkg)) return false;

            boolean hasText = hasComposeText(root, pkg);
            if (!hasText) return false;

            List<AccessibilityNodeInfo> sendNodes = root.findAccessibilityNodeInfosByViewId(pkg + ":id/send");
            if (clickFirstClickable(sendNodes)) {
                pendingAutoSendUntilMs = 0L;
                handler.removeCallbacks(pollRunnable);
                return true;
            }

            AccessibilityNodeInfo fallback = findSendButtonByDesc(root);
            if (fallback != null && clickNodeOrParent(fallback)) {
                pendingAutoSendUntilMs = 0L;
                handler.removeCallbacks(pollRunnable);
                return true;
            }
        } catch (Exception ignored) {
            // Ignore transient accessibility tree state exceptions
        }
        return false;
    }

    private static boolean clickFirstClickable(List<AccessibilityNodeInfo> nodes) {
        if (nodes == null) return false;
        for (AccessibilityNodeInfo node : nodes) {
            if (node != null && clickNodeOrParent(node)) {
                return true;
            }
        }
        return false;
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

    private static AccessibilityNodeInfo findSendButtonByDesc(AccessibilityNodeInfo node) {
        if (node == null) return null;
        CharSequence desc = node.getContentDescription();
        if (desc != null) {
            String d = desc.toString().trim().toLowerCase(Locale.US);
            if ("send".equals(d) || "भेजें".equals(d)) {
                return node;
            }
        }
        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            AccessibilityNodeInfo match = findSendButtonByDesc(node.getChild(i));
            if (match != null) return match;
        }
        return null;
    }

    private static boolean hasComposeText(AccessibilityNodeInfo root, String pkg) {
        List<AccessibilityNodeInfo> entries = root.findAccessibilityNodeInfosByViewId(pkg + ":id/entry");
        if (entries != null) {
            for (AccessibilityNodeInfo node : entries) {
                if (node != null && node.getText() != null && node.getText().toString().trim().length() > 0) {
                    return true;
                }
            }
        }
        return hasNonEmptyEditText(root);
    }

    private static boolean hasNonEmptyEditText(AccessibilityNodeInfo node) {
        if (node == null) return false;
        CharSequence cls = node.getClassName();
        if (cls != null && "android.widget.EditText".equals(cls.toString())) {
            CharSequence txt = node.getText();
            if (txt != null && txt.toString().trim().length() > 0) {
                return true;
            }
        }
        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            if (hasNonEmptyEditText(node.getChild(i))) {
                return true;
            }
        }
        return false;
    }
}

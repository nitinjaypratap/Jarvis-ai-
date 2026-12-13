package com.jarvis.assistant;

import android.accessibilityservice.AccessibilityService;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.List;

public class JarvisAccessibilityService extends AccessibilityService {

    private static volatile JarvisAccessibilityService activeInstance = null;
    private static volatile long pendingAutoSendUntilMs = 0L;
    private final Handler handler = new Handler(Looper.getMainLooper());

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
        handler.removeCallbacks(pollRunnable);
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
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

    private boolean tryClickWhatsAppSend() {
        if (System.currentTimeMillis() > pendingAutoSendUntilMs) return false;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;

        try {
            CharSequence rootPkgChars = root.getPackageName();
            if (rootPkgChars == null) return false;
            String pkg = rootPkgChars.toString();
            if (!"com.whatsapp".equals(pkg) && !"com.whatsapp.w4b".equals(pkg)) return false;

            // Confirm WhatsApp compose box has pre-filled text before clicking Send
            boolean hasText = hasComposeText(root, pkg);
            if (!hasText) return false;

            // 1. Try known WhatsApp Send button view ID
            List<AccessibilityNodeInfo> sendNodes = root.findAccessibilityNodeInfosByViewId(pkg + ":id/send");
            if (clickFirstClickable(sendNodes)) {
                pendingAutoSendUntilMs = 0L;
                handler.removeCallbacks(pollRunnable);
                return true;
            }

            // 2. Fallback: search by contentDescription ("Send" / "भेजें")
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
            String d = desc.toString().trim().toLowerCase();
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

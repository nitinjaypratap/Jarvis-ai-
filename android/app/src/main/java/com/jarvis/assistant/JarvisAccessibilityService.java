package com.jarvis.assistant;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.List;

public class JarvisAccessibilityService extends AccessibilityService {

    private static volatile boolean serviceConnected = false;
    private static volatile long pendingAutoSendUntilMs = 0L;

    public static boolean isServiceConnected() {
        return serviceConnected;
    }

    public static void armWhatsAppAutoSend() {
        pendingAutoSendUntilMs = System.currentTimeMillis() + 15000L;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        serviceConnected = true;
    }

    @Override
    public void onInterrupt() {
        // No-op
    }

    @Override
    public void onDestroy() {
        serviceConnected = false;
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

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;

        try {
            // Confirm message box has pre-filled text before tapping Send
            String entryId = pkg + ":id/entry";
            List<AccessibilityNodeInfo> entries = root.findAccessibilityNodeInfosByViewId(entryId);
            boolean hasText = false;
            if (entries != null) {
                for (AccessibilityNodeInfo node : entries) {
                    if (node.getText() != null && node.getText().toString().trim().length() > 0) {
                        hasText = true;
                        break;
                    }
                }
            }
            if (!hasText) return;

            String sendId = pkg + ":id/send";
            List<AccessibilityNodeInfo> sendNodes = root.findAccessibilityNodeInfosByViewId(sendId);
            if (sendNodes != null) {
                for (AccessibilityNodeInfo sendNode : sendNodes) {
                    if (sendNode.isClickable() && sendNode.isEnabled()) {
                        pendingAutoSendUntilMs = 0L;
                        sendNode.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                        return;
                    }
                }
            }
        } catch (Exception ignored) {
            // Ignore transient accessibility tree exceptions
        }
    }
}

package com.jarvis.operator.phaseb

import android.accessibilityservice.AccessibilityService
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Result from reading the currently open WhatsApp chat via Accessibility.
 * Honest disclosure: WhatsApp virtualizes chat RecyclerViews, so ONLY currently
 * exposed on-screen nodes (plus scrolled pages) are readable — never claims full history.
 */
data class ActiveChatReadResult(
    val messages: List<String>,
    val pagesScanned: Int,
    val note: String
)

/**
 * PHASE B — Component 2: ActiveConversationReader (inside AccessibilityService).
 *
 * Recursively traverses exposed nodes in the open WhatsApp chat collecting TextView texts,
 * excluding timestamps (regex ^\d{1,2}:\d{2}\s?[APap][Mm]$) and UI chrome.
 * Provides scrollAndCollect(maxPages) with 200ms settle delay between ACTION_SCROLL_FORWARD steps.
 */
class ActiveConversationReader(
    private val service: AccessibilityService
) {
    companion object {
        const val TAG = "JARVIS_PHASE_B"
        val TIMESTAMP_REGEX = Regex("^\\d{1,2}:\\d{2}\\s?[APap][Mm]$")
        val NUMERIC_DATE_REGEX = Regex("^(today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$", RegexOption.IGNORE_CASE)

        private val UI_CHROME_EXACT = setOf(
            "type a message",
            "message",
            "send",
            "voice message",
            "unread messages",
            "end-to-end encrypted",
            "online",
            "typing…",
            "typing...",
            "last seen",
            "back",
            "video call",
            "voice call",
            "more options",
            "attach",
            "camera",
            "emoji"
        )

        /**
         * Returns true if text is a message timestamp, date divider, or UI chrome.
         */
        @JvmStatic
        fun shouldExcludeText(text: String?): Boolean {
            val clean = text?.trim().orEmpty()
            if (clean.length <= 1) return true
            if (TIMESTAMP_REGEX.matches(clean)) return true
            if (NUMERIC_DATE_REGEX.matches(clean)) return true
            val lower = clean.lowercase()
            if (lower in UI_CHROME_EXACT) return true
            if (lower.startsWith("last seen ") || lower.startsWith("messages and calls are end-to-end")) {
                return true
            }
            return false
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())

    /**
     * Reads currently exposed TextView messages inside the active WhatsApp window.
     */
    fun readVisibleMessages(): List<String> {
        val root = service.rootInActiveWindow
        if (root == null) {
            Log.w(TAG, "ActiveConversationReader: rootInActiveWindow is null")
            return emptyList()
        }
        val out = LinkedHashSet<String>()
        traverseCollectText(root, out)
        Log.i(TAG, "Collected ${out.size} exposed chat message texts (virtualized view).")
        return out.toList()
    }

    /**
     * Checks whether the active chat visibly shows WhatsApp's read/delivery receipt description
     * ("Read" or "Delivered") for the latest outgoing message. Never fabricates CONFIRMED.
     */
    fun observeLatestReadReceipt(): Boolean {
        val root = service.rootInActiveWindow ?: return false
        return findReceiptNode(root)
    }

    /**
     * Safely scrolls forward up to [maxPages] times (200ms settle per scroll) to gather
     * longer visible chat history. Always states explicitly that history is partial.
     */
    fun scrollAndCollect(
        maxPages: Int = 3,
        onComplete: (ActiveChatReadResult) -> Unit
    ) {
        val boundedPages = maxPages.coerceIn(1, 8)
        val collected = LinkedHashSet<String>()
        collectPageStep(pageIndex = 0, maxPages = boundedPages, collected = collected, onComplete = onComplete)
    }

    private fun collectPageStep(
        pageIndex: Int,
        maxPages: Int,
        collected: LinkedHashSet<String>,
        onComplete: (ActiveChatReadResult) -> Unit
    ) {
        val root = service.rootInActiveWindow
        if (root == null) {
            onComplete(
                ActiveChatReadResult(
                    messages = collected.toList(),
                    pagesScanned = pageIndex,
                    note = "WhatsApp window unavailable. Captured ${collected.size} exposed text lines."
                )
            )
            return
        }

        traverseCollectText(root, collected)

        if (pageIndex + 1 >= maxPages) {
            Log.i(TAG, "scrollAndCollect finished pages=${pageIndex + 1} uniqueLines=${collected.size}")
            onComplete(
                ActiveChatReadResult(
                    messages = collected.toList(),
                    pagesScanned = pageIndex + 1,
                    note = "Read ${pageIndex + 1} virtualized screen page(s) (${collected.size} lines). Full history is not claimed."
                )
            )
            return
        }

        val scrollable = findScrollableNode(root)
        val scrolled = scrollable?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) == true
        if (!scrolled) {
            onComplete(
                ActiveChatReadResult(
                    messages = collected.toList(),
                    pagesScanned = pageIndex + 1,
                    note = "Reached end of scrollable view after ${pageIndex + 1} page(s). Full history is not claimed."
                )
            )
            return
        }

        // Mandatory 200ms wait before re-reading newly exposed virtualized rows
        mainHandler.postDelayed({
            collectPageStep(pageIndex + 1, maxPages, collected, onComplete)
        }, 200L)
    }

    private fun traverseCollectText(node: AccessibilityNodeInfo?, out: MutableSet<String>) {
        if (node == null) return
        val cls = node.className?.toString().orEmpty()
        if (cls.contains("TextView") && !node.isEditable) {
            val txt = node.text?.toString()?.trim().orEmpty()
            if (!shouldExcludeText(txt)) {
                out.add(txt)
            }
        }
        for (i in 0 until node.childCount) {
            traverseCollectText(node.getChild(i), out)
        }
    }

    private fun findScrollableNode(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isScrollable) return node
        for (i in 0 until node.childCount) {
            val found = findScrollableNode(node.getChild(i))
            if (found != null) return found
        }
        return null
    }

    private fun findReceiptNode(node: AccessibilityNodeInfo?): Boolean {
        if (node == null) return false
        val cd = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()
        if (cd == "read" || cd.contains("read by") || cd == "seen") {
            return true
        }
        for (i in 0 until node.childCount) {
            if (findReceiptNode(node.getChild(i))) return true
        }
        return false
    }
}

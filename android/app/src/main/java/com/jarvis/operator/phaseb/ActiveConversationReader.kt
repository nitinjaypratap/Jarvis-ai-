package com.jarvis.operator.phaseb

import android.accessibilityservice.AccessibilityService
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Single visible message item carrying strict Phase H provenance.
 * Missing fields are ALWAYS marked "unavailable" — never manufactured.
 */
data class ObservedChatMessage @JvmOverloads constructor(
    val sourcePackage: String,
    val chatIdentity: String,
    val text: String,
    val uiTimestampLabel: String,
    val collectedAtMs: Long,
    val collectionMethod: String = "accessibility_active_window",
    val verificationStatus: String = "visible_unverified_partial"
)

/**
 * Result from reading the currently open WhatsApp chat via Accessibility.
 * Honest disclosure: WhatsApp virtualizes chat RecyclerViews, so ONLY currently
 * exposed on-screen nodes (plus scrolled pages) are readable — never claims full history.
 */
data class ActiveChatReadResult @JvmOverloads constructor(
    val messages: List<String>,
    val pagesScanned: Int,
    val note: String,
    val provenance: List<ObservedChatMessage> = emptyList(),
    val chatIdentity: String = "unavailable",
    val sourcePackage: String = "unavailable",
    val chatSwitchedAborted: Boolean = false
)

/**
 * PHASE B/H — ActiveConversationReader (invoked ONLY via existing JarvisAccessibilityService).
 *
 * Guarantees:
 * - Reads ONLY content exposed in the active com.whatsapp / com.whatsapp.w4b window.
 * - Tracks visible chat header identity across scroll steps; aborts cleanly if the user
 *   switches chats mid-read so old-chat messages are NEVER attributed to a new chat.
 * - Deduplicates repeated visible messages across virtualized scroll pages.
 * - Never invents sender names, timestamps, or full conversation history.
 */
class ActiveConversationReader(
    private val service: AccessibilityService
) {
    companion object {
        const val TAG = "JARVIS_PHASE_B"
        const val UNAVAILABLE = "unavailable"
        const val COLLECTION_METHOD = "accessibility_active_window"
        const val VERIFICATION_STATUS = "visible_unverified_partial"

        private val SUPPORTED_PACKAGES = setOf("com.whatsapp", "com.whatsapp.w4b")
        private val HEADER_VIEW_ID_SUFFIXES = listOf(
            ":id/conversation_contact_name",
            ":id/toolbar_title",
            ":id/action_bar_title"
        )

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
            "emoji",
            "ask meta ai",
            "meta ai"
        )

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

        @JvmStatic
        fun isSameChatIdentity(initialChat: String, currentChat: String): Boolean {
            if (initialChat == UNAVAILABLE || currentChat == UNAVAILABLE) return true
            return initialChat.trim().equals(currentChat.trim(), ignoreCase = true)
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())

    /**
     * Reads currently exposed TextView messages inside the active WhatsApp window.
     */
    fun readVisibleMessages(): List<String> {
        return readVisibleMessagesWithProvenance().messages
    }

    /**
     * Reads currently exposed messages along with strict non-fabricated provenance.
     */
    fun readVisibleMessagesWithProvenance(): ActiveChatReadResult {
        val root = service.rootInActiveWindow
        if (root == null) {
            Log.w(TAG, "ActiveConversationReader: rootInActiveWindow is null")
            return ActiveChatReadResult(
                messages = emptyList(),
                pagesScanned = 0,
                note = "WhatsApp window unavailable (rootInActiveWindow is null)."
            )
        }
        val pkg = root.packageName?.toString()?.trim().orEmpty()
        if (pkg !in SUPPORTED_PACKAGES) {
            return ActiveChatReadResult(
                messages = emptyList(),
                pagesScanned = 0,
                note = "Active window is not WhatsApp ($pkg).",
                sourcePackage = pkg.ifEmpty { UNAVAILABLE }
            )
        }
        val header = extractChatHeader(root, pkg)
        val out = LinkedHashSet<String>()
        val provenance = mutableListOf<ObservedChatMessage>()
        val nowMs = System.currentTimeMillis()
        traverseCollectText(root, pkg, header, nowMs, out, provenance)
        Log.i(TAG, "Collected ${out.size} exposed lines from '$header' ($pkg) — partial virtualized view.")
        return ActiveChatReadResult(
            messages = out.toList(),
            pagesScanned = 1,
            note = "Read exposed lines only (${out.size}). Full conversation history is unavailable via Accessibility.",
            provenance = provenance,
            chatIdentity = header,
            sourcePackage = pkg
        )
    }

    fun observeLatestReadReceipt(): Boolean {
        val root = service.rootInActiveWindow ?: return false
        val pkg = root.packageName?.toString()?.trim().orEmpty()
        if (pkg !in SUPPORTED_PACKAGES) return false
        return findReceiptNode(root)
    }

    /**
     * Safely scrolls forward up to [maxPages] times (200ms settle per scroll).
     * Aborts immediately if the active package leaves WhatsApp OR the chat header changes
     * so old-chat messages are NEVER mixed into a new conversation.
     */
    fun scrollAndCollect(
        maxPages: Int = 3,
        onComplete: (ActiveChatReadResult) -> Unit
    ) {
        val boundedPages = maxPages.coerceIn(1, 8)
        val collected = LinkedHashSet<String>()
        val provenance = mutableListOf<ObservedChatMessage>()
        collectPageStep(
            pageIndex = 0,
            maxPages = boundedPages,
            initialPkg = "",
            initialHeader = UNAVAILABLE,
            collected = collected,
            provenance = provenance,
            onComplete = onComplete
        )
    }

    private fun collectPageStep(
        pageIndex: Int,
        maxPages: Int,
        initialPkg: String,
        initialHeader: String,
        collected: LinkedHashSet<String>,
        provenance: MutableList<ObservedChatMessage>,
        onComplete: (ActiveChatReadResult) -> Unit
    ) {
        val root = service.rootInActiveWindow
        if (root == null) {
            onComplete(
                ActiveChatReadResult(
                    messages = collected.toList(),
                    pagesScanned = pageIndex,
                    note = "WhatsApp window unavailable. Captured ${collected.size} exposed line(s).",
                    provenance = provenance,
                    chatIdentity = initialHeader,
                    sourcePackage = initialPkg.ifEmpty { UNAVAILABLE }
                )
            )
            return
        }

        val currentPkg = root.packageName?.toString()?.trim().orEmpty()
        if (currentPkg !in SUPPORTED_PACKAGES) {
            onComplete(
                ActiveChatReadResult(
                    messages = collected.toList(),
                    pagesScanned = pageIndex,
                    note = "Stopped cleanly — active window left WhatsApp during read.",
                    provenance = provenance,
                    chatIdentity = initialHeader,
                    sourcePackage = initialPkg.ifEmpty { UNAVAILABLE },
                    chatSwitchedAborted = true
                )
            )
            return
        }

        val currentHeader = extractChatHeader(root, currentPkg)
        val resolvedPkg = initialPkg.ifEmpty { currentPkg }
        val resolvedHeader = if (initialHeader == UNAVAILABLE) currentHeader else initialHeader

        if (pageIndex > 0 && !isSameChatIdentity(resolvedHeader, currentHeader)) {
            Log.w(TAG, "Chat switch detected ('$resolvedHeader' -> '$currentHeader'); aborting read cleanly.")
            onComplete(
                ActiveChatReadResult(
                    messages = collected.toList(),
                    pagesScanned = pageIndex,
                    note = "Stopped cleanly — active chat switched from '$resolvedHeader' to '$currentHeader'. Old-chat content isolated.",
                    provenance = provenance,
                    chatIdentity = resolvedHeader,
                    sourcePackage = resolvedPkg,
                    chatSwitchedAborted = true
                )
            )
            return
        }

        traverseCollectText(root, resolvedPkg, resolvedHeader, System.currentTimeMillis(), collected, provenance)

        if (pageIndex + 1 >= maxPages) {
            onComplete(
                ActiveChatReadResult(
                    messages = collected.toList(),
                    pagesScanned = pageIndex + 1,
                    note = "Read ${pageIndex + 1} virtualized page(s) (${collected.size} lines). Full history is not claimed.",
                    provenance = provenance,
                    chatIdentity = resolvedHeader,
                    sourcePackage = resolvedPkg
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
                    note = "Reached end of scrollable view after ${pageIndex + 1} page(s). Full history is not claimed.",
                    provenance = provenance,
                    chatIdentity = resolvedHeader,
                    sourcePackage = resolvedPkg
                )
            )
            return
        }

        mainHandler.postDelayed({
            collectPageStep(pageIndex + 1, maxPages, resolvedPkg, resolvedHeader, collected, provenance, onComplete)
        }, 200L)
    }

    private fun extractChatHeader(root: AccessibilityNodeInfo, pkg: String): String {
        for (suffix in HEADER_VIEW_ID_SUFFIXES) {
            val nodes = try {
                root.findAccessibilityNodeInfosByViewId(pkg + suffix)
            } catch (_: Exception) {
                emptyList()
            }
            for (n in nodes) {
                val t = n.text?.toString()?.trim().orEmpty()
                if (t.isNotEmpty() && !shouldExcludeText(t)) {
                    return t
                }
            }
        }
        return UNAVAILABLE
    }

    private fun traverseCollectText(
        node: AccessibilityNodeInfo?,
        pkg: String,
        chatIdentity: String,
        collectedAtMs: Long,
        out: MutableSet<String>,
        provenance: MutableList<ObservedChatMessage>
    ) {
        if (node == null) return
        val cls = node.className?.toString().orEmpty()
        if (cls.contains("TextView") && !node.isEditable) {
            val txt = node.text?.toString()?.trim().orEmpty()
            // Skip repeating header title itself and excluded timestamps/chrome
            if (!shouldExcludeText(txt) && !txt.equals(chatIdentity, ignoreCase = true) && out.add(txt)) {
                provenance.add(
                    ObservedChatMessage(
                        sourcePackage = pkg,
                        chatIdentity = chatIdentity,
                        text = txt,
                        uiTimestampLabel = UNAVAILABLE, // Never invent missing timestamps
                        collectedAtMs = collectedAtMs,
                        collectionMethod = COLLECTION_METHOD,
                        verificationStatus = VERIFICATION_STATUS
                    )
                )
            }
        }
        for (i in 0 until node.childCount) {
            traverseCollectText(node.getChild(i), pkg, chatIdentity, collectedAtMs, out, provenance)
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

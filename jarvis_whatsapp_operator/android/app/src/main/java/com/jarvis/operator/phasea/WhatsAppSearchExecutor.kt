package com.jarvis.operator.phasea

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Pending Pipe 2 dispatch session kept while waiting for WhatsApp UI transitions
 * or explicit user selection from the Ambiguity Modal.
 */
data class PendingDispatchSession(
    val query: String,
    val message: String,
    val candidates: List<ScoredCandidate>,
    val awaitingAmbiguityChoice: Boolean = false
)

/**
 * PHASE A — Component 3: WhatsAppSearchExecutor (AccessibilityService helper).
 *
 * Uses robust dual-lookup node finding (resource-id FIRST, content-description/text fallback)
 * so WhatsApp UI updates never silently break automation.
 *
 * Flow:
 *   Launch com.whatsapp → click search → ACTION_SET_TEXT query → wait 350ms
 *   → collect visible result rows with indices → SmartFuzzyMatcher.resolveCandidates()
 *   → CONFIDENT_SINGLE: click row → wait 250ms → ACTION_SET_TEXT entry → wait 150ms → click send → DISPATCHED
 *   → AMBIGUOUS_CHOICE: broadcast WHATSAPP_AMBIGUITY and WAIT for confirmAmbiguousTarget(nodeIndex)
 *   → NOT_FOUND: broadcast NOT_FOUND (never guesses)
 *
 * Hard rules:
 * - Zero hardcoded screen coordinates — all clicks via performAction on located nodes.
 * - Handles rootInActiveWindow == null gracefully.
 * - Logs strictly with tag "JARVIS_PHASE_A".
 */
class WhatsAppSearchExecutor(
    private val service: AccessibilityService
) {
    companion object {
        const val TAG = "JARVIS_PHASE_A"
        const val WHATSAPP_PACKAGE = "com.whatsapp"

        // Primary resource-ids (may shift across WhatsApp updates)
        val SEARCH_BTN_IDS = listOf("com.whatsapp:id/menuitem_search", "com.whatsapp:id/search_icon")
        val SEARCH_BTN_DESCS = listOf("Search", "Search chats")

        val SEARCH_FIELD_IDS = listOf("com.whatsapp:id/search_src_text", "com.whatsapp:id/search_input")
        val SEARCH_FIELD_DESCS = listOf("Search…", "Search...", "Search")

        val RESULT_ROW_IDS = listOf(
            "com.whatsapp:id/conversations_row_contact_name",
            "com.whatsapp:id/contact_row_container",
            "com.whatsapp:id/conversations_row_header"
        )

        val CHAT_ENTRY_IDS = listOf("com.whatsapp:id/entry")
        val CHAT_ENTRY_DESCS = listOf("Type a message", "Message")

        val SEND_BTN_IDS = listOf("com.whatsapp:id/send")
        val SEND_BTN_DESCS = listOf("Send")
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val aborted = AtomicBoolean(false)

    @Volatile
    private var pendingSession: PendingDispatchSession? = null

    @Volatile
    private var cachedRowNodes: Map<Int, AccessibilityNodeInfo> = emptyMap()

    /**
     * Entry point for Pipe 2 (name or group dispatch).
     */
    fun startNameOrGroupDispatch(query: String, message: String) {
        val trimmedQuery = query.trim()
        val trimmedMessage = message.trim()
        if (trimmedQuery.isEmpty() || trimmedMessage.isEmpty()) {
            JarvisRecipientRouter.emitState(
                service,
                "ERROR",
                trimmedQuery,
                trimmedMessage,
                detail = "Query and message must both be non-empty, Boss."
            )
            return
        }

        aborted.set(false)
        clearCachedRows()
        pendingSession = PendingDispatchSession(trimmedQuery, trimmedMessage, emptyList(), awaitingAmbiguityChoice = false)

        JarvisRecipientRouter.emitState(
            service,
            "RESOLVING",
            trimmedQuery,
            trimmedMessage,
            detail = "Launching WhatsApp to search '$trimmedQuery'..."
        )

        if (!launchWhatsApp(service)) {
            JarvisRecipientRouter.emitState(
                service,
                "ERROR",
                trimmedQuery,
                trimmedMessage,
                detail = "Official WhatsApp app (com.whatsapp) is not installed or could not be opened."
            )
            pendingSession = null
            return
        }

        // Wait briefly for WhatsApp main window to appear, then start search sequence
        mainHandler.postDelayed({ attemptClickSearch(trimmedQuery, trimmedMessage, retriesLeft = 5) }, 500L)
    }

    /**
     * Confirms a user-selected candidate from the HUD Ambiguity Modal.
     */
    fun confirmAmbiguousTarget(nodeIndex: Int) {
        val session = pendingSession
        if (session == null || !session.awaitingAmbiguityChoice) {
            Log.w(TAG, "confirmAmbiguousTarget ignored — no active ambiguous session")
            return
        }
        val match = session.candidates.firstOrNull { it.nodeIndex == nodeIndex }
        if (match == null) {
            Log.w(TAG, "confirmAmbiguousTarget invalid nodeIndex=$nodeIndex")
            JarvisRecipientRouter.emitState(
                service,
                "ERROR",
                session.query,
                session.message,
                detail = "Selected option is no longer available. Please retry search."
            )
            return
        }

        Log.i(TAG, "User selected ambiguous target '${match.name}' (index=$nodeIndex, score=${match.score}%)")
        pendingSession = session.copy(awaitingAmbiguityChoice = false)
        JarvisRecipientRouter.emitState(
            service,
            "RECIPIENT_VERIFIED",
            match.name,
            session.message,
            score = match.score,
            detail = "Confirmed by Boss King Nitinjay Pratap."
        )
        clickResultRowAndSend(match, session.message)
    }

    /**
     * Immediately cancels any in-flight search or ambiguous prompt.
     */
    fun abortDispatch() {
        aborted.set(true)
        mainHandler.removeCallbacksAndMessages(null)
        val current = pendingSession
        pendingSession = null
        clearCachedRows()
        Log.i(TAG, "Dispatch aborted by operator.")
        JarvisRecipientRouter.emitState(
            service,
            "ABORTED",
            current?.query.orEmpty(),
            current?.message.orEmpty(),
            detail = "Cancelled by Boss. Nothing was sent."
        )
    }

    private fun launchWhatsApp(context: Context): Boolean {
        return try {
            val launchIntent = context.packageManager.getLaunchIntentForPackage(WHATSAPP_PACKAGE)
                ?: return false
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            context.startActivity(launchIntent)
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to launch com.whatsapp: ${e.message}", e)
            false
        }
    }

    private fun attemptClickSearch(query: String, message: String, retriesLeft: Int) {
        if (aborted.get()) return
        val root = service.rootInActiveWindow
        if (root == null) {
            handleRetryOrFail(retriesLeft, query, message, "WhatsApp window not ready (rootInActiveWindow is null)") {
                attemptClickSearch(query, message, retriesLeft - 1)
            }
            return
        }

        // If the search input field is already visible, skip straight to typing
        val existingField = findNodeByIdsThenDescs(root, SEARCH_FIELD_IDS, SEARCH_FIELD_DESCS, editableOnly = true)
        if (existingField != null) {
            Log.i(TAG, "Search field already open; injecting query '$query'")
            injectSearchQuery(existingField, query, message)
            return
        }

        val searchBtn = findNodeByIdsThenDescs(root, SEARCH_BTN_IDS, SEARCH_BTN_DESCS)
        if (searchBtn == null) {
            handleRetryOrFail(retriesLeft, query, message, "Could not locate WhatsApp search button") {
                attemptClickSearch(query, message, retriesLeft - 1)
            }
            return
        }

        val clicked = performSmartClick(searchBtn)
        Log.i(TAG, "Clicked search button result=$clicked")
        mainHandler.postDelayed({ attemptTypeQuery(query, message, retriesLeft = 4) }, 300L)
    }

    private fun attemptTypeQuery(query: String, message: String, retriesLeft: Int) {
        if (aborted.get()) return
        val root = service.rootInActiveWindow
        if (root == null) {
            handleRetryOrFail(retriesLeft, query, message, "rootInActiveWindow null while finding search box") {
                attemptTypeQuery(query, message, retriesLeft - 1)
            }
            return
        }

        val searchField = findNodeByIdsThenDescs(root, SEARCH_FIELD_IDS, SEARCH_FIELD_DESCS, editableOnly = true)
            ?: findFirstEditable(root)

        if (searchField == null) {
            handleRetryOrFail(retriesLeft, query, message, "Could not locate WhatsApp search input field") {
                attemptTypeQuery(query, message, retriesLeft - 1)
            }
            return
        }

        injectSearchQuery(searchField, query, message)
    }

    private fun injectSearchQuery(searchField: AccessibilityNodeInfo, query: String, message: String) {
        val ok = setNodeText(searchField, query)
        Log.i(TAG, "ACTION_SET_TEXT query='$query' result=$ok")
        // Mandatory 350ms settle window before reading visible result rows
        mainHandler.postDelayed({ collectAndResolveRows(query, message) }, 350L)
    }

    private fun collectAndResolveRows(query: String, message: String) {
        if (aborted.get()) return
        val root = service.rootInActiveWindow
        if (root == null) {
            Log.w(TAG, "rootInActiveWindow is null while collecting search result rows")
            JarvisRecipientRouter.emitState(
                service,
                "NOT_FOUND",
                query,
                message,
                detail = "WhatsApp window became unavailable. Please keep WhatsApp visible and retry."
            )
            pendingSession = null
            return
        }

        val collected = mutableListOf<RecipientCandidate>()
        val nodeMap = mutableMapOf<Int, AccessibilityNodeInfo>()
        val seenNames = mutableSetOf<String>()
        var idx = 0

        // Primary lookup via known WhatsApp result row IDs
        for (id in RESULT_ROW_IDS) {
            val nodes = try {
                root.findAccessibilityNodeInfosByViewId(id)
            } catch (_: Exception) {
                emptyList()
            }
            for (node in nodes) {
                val label = extractRowLabel(node)
                if (label.isNotEmpty() && seenNames.add(label.lowercase())) {
                    collected.add(RecipientCandidate(name = label, nodeIndex = idx))
                    nodeMap[idx] = node
                    idx++
                }
            }
            if (collected.isNotEmpty()) break
        }

        // Fallback lookup when WhatsApp renames row view IDs across updates
        if (collected.isEmpty()) {
            Log.w(TAG, "Primary row view-id returned 0 results; using text/clickable fallback")
            collectFallbackRowCandidates(root, query, collected, nodeMap, seenNames)
        }

        cachedRowNodes = nodeMap
        val resolution = SmartFuzzyMatcher.resolveCandidates(query, collected)

        when (resolution.outcome) {
            MatchOutcome.NOT_FOUND -> {
                pendingSession = null
                clearCachedRows()
                JarvisRecipientRouter.emitState(
                    service,
                    "NOT_FOUND",
                    query,
                    message,
                    score = resolution.topScore,
                    detail = "No matching contact or group found for '$query'. Nothing was sent."
                )
            }
            MatchOutcome.AMBIGUOUS_CHOICE -> {
                // Hard rule: NEVER auto-send when AMBIGUOUS. Wait for explicit Boss confirmation.
                pendingSession = PendingDispatchSession(
                    query = query,
                    message = message,
                    candidates = resolution.options,
                    awaitingAmbiguityChoice = true
                )
                val optionsJson = resolution.toOptionsJson()
                JarvisRecipientRouter.emitState(
                    service,
                    "AMBIGUOUS",
                    query,
                    message,
                    optionsJson = optionsJson,
                    score = resolution.topScore,
                    detail = "Multiple similar chats matched '$query'. Tap the exact recipient."
                )
                JarvisRecipientRouter.emitAmbiguity(service, query, message, optionsJson)
            }
            MatchOutcome.CONFIDENT_SINGLE -> {
                val target = resolution.selected!!
                JarvisRecipientRouter.emitState(
                    service,
                    "RECIPIENT_VERIFIED",
                    target.name,
                    message,
                    score = target.score,
                    detail = "Confident match (${target.score}%)."
                )
                clickResultRowAndSend(target, message)
            }
        }
    }

    private fun clickResultRowAndSend(target: ScoredCandidate, message: String) {
        if (aborted.get()) return
        val cachedNode = cachedRowNodes[target.nodeIndex]
        val clicked = if (cachedNode != null) {
            performSmartClick(cachedNode)
        } else {
            // Re-scan active window by exact name if cached reference became stale
            val root = service.rootInActiveWindow
            val refound = if (root != null) findNodeByExactText(root, target.name) else null
            if (refound != null) performSmartClick(refound) else false
        }

        Log.i(TAG, "Clicked chat row '${target.name}' (index=${target.nodeIndex}) result=$clicked")
        if (!clicked) {
            JarvisRecipientRouter.emitState(
                service,
                "ERROR",
                target.name,
                message,
                score = target.score,
                detail = "Could not open chat '${target.name}'. Nothing was sent."
            )
            pendingSession = null
            clearCachedRows()
            return
        }

        // Wait 250ms for chat window to render, then inject message text
        mainHandler.postDelayed({ attemptInjectAndSend(target, message, retriesLeft = 4) }, 250L)
    }

    private fun attemptInjectAndSend(target: ScoredCandidate, message: String, retriesLeft: Int) {
        if (aborted.get()) return
        val root = service.rootInActiveWindow
        if (root == null) {
            handleRetryOrFail(retriesLeft, target.name, message, "rootInActiveWindow null inside chat") {
                attemptInjectAndSend(target, message, retriesLeft - 1)
            }
            return
        }

        val entry = findNodeByIdsThenDescs(root, CHAT_ENTRY_IDS, CHAT_ENTRY_DESCS, editableOnly = true)
            ?: findFirstEditable(root)

        if (entry == null) {
            handleRetryOrFail(retriesLeft, target.name, message, "Could not locate WhatsApp message input box") {
                attemptInjectAndSend(target, message, retriesLeft - 1)
            }
            return
        }

        val typed = setNodeText(entry, message)
        Log.i(TAG, "ACTION_SET_TEXT message on chat entry result=$typed")

        // Mandatory 150ms wait before clicking send button
        mainHandler.postDelayed({ attemptClickSend(target, message, retriesLeft = 3) }, 150L)
    }

    private fun attemptClickSend(target: ScoredCandidate, message: String, retriesLeft: Int) {
        if (aborted.get()) return
        val root = service.rootInActiveWindow
        if (root == null) {
            handleRetryOrFail(retriesLeft, target.name, message, "rootInActiveWindow null before send click") {
                attemptClickSend(target, message, retriesLeft - 1)
            }
            return
        }

        val sendBtn = findNodeByIdsThenDescs(root, SEND_BTN_IDS, SEND_BTN_DESCS)
        if (sendBtn == null) {
            handleRetryOrFail(retriesLeft, target.name, message, "Could not locate WhatsApp Send button") {
                attemptClickSend(target, message, retriesLeft - 1)
            }
            return
        }

        val sent = performSmartClick(sendBtn)
        Log.i(TAG, "Send button clicked for '${target.name}' result=$sent")
        pendingSession = null
        clearCachedRows()

        if (sent) {
            JarvisRecipientRouter.emitState(
                service,
                MessageDeliveryState.DISPATCHED.label,
                target.name,
                message,
                score = target.score,
                detail = "Send button activated in official WhatsApp."
            )
            // Honesty state machine: transition to DELIVERY_UNVERIFIED until real receipt is observed
            mainHandler.postDelayed({
                JarvisRecipientRouter.emitState(
                    service,
                    MessageDeliveryState.DELIVERY_UNVERIFIED.label,
                    target.name,
                    message,
                    score = target.score,
                    detail = "Delivery unverified — awaiting read/delivery tick inside WhatsApp."
                )
            }, 600L)
        } else {
            JarvisRecipientRouter.emitState(
                service,
                "ERROR",
                target.name,
                message,
                score = target.score,
                detail = "WhatsApp Send button refused click action."
            )
        }
    }

    private fun handleRetryOrFail(
        retriesLeft: Int,
        recipient: String,
        message: String,
        reason: String,
        retryAction: () -> Unit
    ) {
        if (retriesLeft > 0 && !aborted.get()) {
            Log.d(TAG, "Retrying ($retriesLeft left): $reason")
            mainHandler.postDelayed(retryAction, 250L)
        } else {
            Log.w(TAG, "Failed permanently: $reason")
            pendingSession = null
            clearCachedRows()
            JarvisRecipientRouter.emitState(
                service,
                "ERROR",
                recipient,
                message,
                detail = "$reason. Nothing was sent."
            )
        }
    }

    // ------------------------------------------------------------------
    // Robust Node Finder Helpers (Resource-ID FIRST, Desc/Text FALLBACK)
    // ------------------------------------------------------------------

    private fun findNodeByIdsThenDescs(
        root: AccessibilityNodeInfo,
        ids: List<String>,
        descs: List<String>,
        editableOnly: Boolean = false
    ): AccessibilityNodeInfo? {
        for (id in ids) {
            val matches = try {
                root.findAccessibilityNodeInfosByViewId(id)
            } catch (_: Exception) {
                emptyList()
            }
            val found = matches.firstOrNull { !editableOnly || it.isEditable || it.className?.contains("EditText") == true }
            if (found != null) {
                Log.d(TAG, "Found node by view-id '$id'")
                return found
            }
        }
        val fallback = findByDescRecursive(root, descs, editableOnly)
        if (fallback != null) {
            Log.d(TAG, "Found node by content-description/text fallback for $descs")
        }
        return fallback
    }

    private fun findByDescRecursive(
        node: AccessibilityNodeInfo?,
        descs: List<String>,
        editableOnly: Boolean
    ): AccessibilityNodeInfo? {
        if (node == null) return null
        val cd = node.contentDescription?.toString().orEmpty()
        val txt = node.text?.toString().orEmpty()
        val isEditableMatch = !editableOnly || node.isEditable || node.className?.contains("EditText") == true
        if (isEditableMatch && descs.any { d ->
                cd.equals(d, ignoreCase = true) ||
                    cd.contains(d, ignoreCase = true) ||
                    txt.equals(d, ignoreCase = true) ||
                    (editableOnly && txt.contains(d, ignoreCase = true))
            }
        ) {
            return node
        }
        for (i in 0 until node.childCount) {
            val found = findByDescRecursive(node.getChild(i), descs, editableOnly)
            if (found != null) return found
        }
        return null
    }

    private fun findFirstEditable(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isEditable || node.className?.contains("EditText") == true) return node
        for (i in 0 until node.childCount) {
            val found = findFirstEditable(node.getChild(i))
            if (found != null) return found
        }
        return null
    }

    private fun findNodeByExactText(node: AccessibilityNodeInfo?, text: String): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.text?.toString()?.trim().equals(text, ignoreCase = true)) return node
        for (i in 0 until node.childCount) {
            val found = findNodeByExactText(node.getChild(i), text)
            if (found != null) return found
        }
        return null
    }

    private fun collectFallbackRowCandidates(
        node: AccessibilityNodeInfo?,
        query: String,
        outCandidates: MutableList<RecipientCandidate>,
        outMap: MutableMap<Int, AccessibilityNodeInfo>,
        seenNames: MutableSet<String>
    ) {
        if (node == null || outCandidates.size >= 25) return
        val cls = node.className?.toString().orEmpty()
        if (cls.contains("TextView")) {
            val txt = node.text?.toString()?.trim().orEmpty()
            val ignoreChrome = txt.length < 2 ||
                txt.equals("Chats", true) ||
                txt.equals("Updates", true) ||
                txt.equals("Communities", true) ||
                txt.equals("Calls", true) ||
                txt.equals("Search", true) ||
                txt.equals("Search…", true) ||
                txt.equals(query, true) ||
                txt.matches(Regex("^\\d{1,2}:\\d{2}\\s?[APap][Mm]$"))

            if (!ignoreChrome && seenNames.add(txt.lowercase())) {
                val idx = outCandidates.size
                outCandidates.add(RecipientCandidate(name = txt, nodeIndex = idx))
                outMap[idx] = node
            }
        }
        for (i in 0 until node.childCount) {
            collectFallbackRowCandidates(node.getChild(i), query, outCandidates, outMap, seenNames)
        }
    }

    private fun extractRowLabel(node: AccessibilityNodeInfo): String {
        val direct = node.text?.toString()?.trim().orEmpty()
        if (direct.isNotEmpty()) return direct
        val cd = node.contentDescription?.toString()?.trim().orEmpty()
        if (cd.isNotEmpty()) return cd
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val t = child.text?.toString()?.trim().orEmpty()
            if (t.isNotEmpty()) return t
        }
        return ""
    }

    private fun performSmartClick(node: AccessibilityNodeInfo): Boolean {
        var current: AccessibilityNodeInfo? = node
        var depth = 0
        while (current != null && depth < 5) {
            if (current.isClickable) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            }
            current = current.parent
            depth++
        }
        return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    private fun setNodeText(node: AccessibilityNodeInfo, text: String): Boolean {
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun clearCachedRows() {
        cachedRowNodes = emptyMap()
    }
}

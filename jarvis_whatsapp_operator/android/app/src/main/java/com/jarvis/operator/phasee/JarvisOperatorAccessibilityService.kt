package com.jarvis.operator.phasee

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import com.jarvis.operator.phasea.WhatsAppSearchExecutor
import com.jarvis.operator.phaseb.ActiveChatReadResult
import com.jarvis.operator.phaseb.ActiveConversationReader

/**
 * PHASE E — Dedicated ADD-ONLY AccessibilityService hosting Phase A + Phase B helpers.
 *
 * CRITICAL PRESERVATION RULE:
 * Does NOT modify or replace the existing JarvisAccessibilityService.java.
 * Lives cleanly alongside it in package com.jarvis.operator.phasee.
 */
class JarvisOperatorAccessibilityService : AccessibilityService() {

    companion object {
        const val TAG = "JARVIS_PHASE_A"

        @Volatile
        private var instance: JarvisOperatorAccessibilityService? = null

        @JvmStatic
        fun getInstance(): JarvisOperatorAccessibilityService? = instance

        @JvmStatic
        fun isConnected(): Boolean = instance != null

        @JvmStatic
        fun openAccessibilitySettings(context: Context) {
            try {
                val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to open Accessibility settings: ${e.message}")
            }
        }
    }

    private lateinit var searchExecutor: WhatsAppSearchExecutor
    private lateinit var conversationReader: ActiveConversationReader

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        searchExecutor = WhatsAppSearchExecutor(this)
        conversationReader = ActiveConversationReader(this)
        Log.i(TAG, "JarvisOperatorAccessibilityService connected and ready.")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Event-driven hooks remain lightweight to protect 6GB RAM & battery.
        // Active dispatching & scrolling are explicitly invoked by operator actions.
    }

    override fun onInterrupt() {
        Log.w(TAG, "JarvisOperatorAccessibilityService interrupted by system.")
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        Log.i(TAG, "JarvisOperatorAccessibilityService destroyed.")
        super.onDestroy()
    }

    fun dispatchByName(query: String, message: String) {
        searchExecutor.startNameOrGroupDispatch(query, message)
    }

    fun confirmAmbiguousTarget(nodeIndex: Int) {
        searchExecutor.confirmAmbiguousTarget(nodeIndex)
    }

    fun abortDispatch() {
        searchExecutor.abortDispatch()
    }

    fun readVisibleChatMessages(): List<String> {
        return conversationReader.readVisibleMessages()
    }

    fun scrollAndCollectChat(maxPages: Int, onComplete: (ActiveChatReadResult) -> Unit) {
        conversationReader.scrollAndCollect(maxPages, onComplete)
    }

    fun observeLatestReadReceipt(): Boolean {
        return conversationReader.observeLatestReadReceipt()
    }
}

package com.jarvis.operator.phasee

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import com.jarvis.operator.phasea.JarvisRecipientRouter
import com.jarvis.operator.phasea.RouteResult
import com.jarvis.operator.phaseb.JarvisNotificationListener
import com.jarvis.operator.phasec.GeminiVisionClient
import com.jarvis.operator.phasec.VoiceNoteConsentHelper
import com.jarvis.operator.phased.GhostOverlayService
import org.json.JSONArray
import org.json.JSONObject

/**
 * PHASE E — Component 4: WebView JavascriptInterface ("window.JarvisNative").
 *
 * Bridges single-file Stark HUD HTML/JS to Phase A–D Kotlin modules.
 * Every state callback is emitted through app-scoped broadcasts or dispatched
 * back to the WebView via safe JSON-escaped JS evaluation.
 */
class JarvisNative(
    private val context: Context,
    private val emitToWebView: (eventName: String, payloadJson: String) -> Unit
) {
    companion object {
        const val TAG = "JARVIS_PHASE_E"
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val visionClient = GeminiVisionClient(context)
    private val voiceHelper = VoiceNoteConsentHelper(context)

    @JavascriptInterface
    fun dispatchByPhone(phone: String, message: String): String {
        Log.i(TAG, "JS→Native dispatchByPhone()")
        val ok = JarvisRecipientRouter.launchPhonePipe(context, phone, message)
        if (ok) {
            EncryptedKeyStore.saveLastStatus(context, "DELIVERY_UNVERIFIED")
        }
        return JSONObject()
            .put("ok", ok)
            .put("pipe", "PHONE_INTENT")
            .put("state", if (ok) "DISPATCHED" else "ERROR")
            .toString()
    }

    @JavascriptInterface
    fun resolveAndDispatchByName(name: String, message: String): String {
        Log.i(TAG, "JS→Native resolveAndDispatchByName(query='$name')")
        val routed = JarvisRecipientRouter.route(name, message)
        if (routed is RouteResult.PhonePipe) {
            return dispatchByPhone(name, message)
        }
        if (routed is RouteResult.Invalid) {
            return JSONObject().put("ok", false).put("reason", routed.reason).toString()
        }

        val service = JarvisOperatorAccessibilityService.getInstance()
        if (service == null) {
            val detail = "Enable 'JARVIS WhatsApp Operator' in Android Accessibility Settings to dispatch by name/group."
            JarvisRecipientRouter.emitState(context, "ERROR", name, message, detail = detail)
            return JSONObject().put("ok", false).put("reason", detail).put("needsAccessibility", true).toString()
        }

        GhostOverlayService.startIfPermitted(context)
        EncryptedKeyStore.saveLastStatus(context, "RESOLVING")
        service.dispatchByName(name, message)
        return JSONObject().put("ok", true).put("pipe", "NAME_ACCESSIBILITY").put("state", "RESOLVING").toString()
    }

    @JavascriptInterface
    fun confirmAmbiguousTarget(nodeIndex: Int) {
        Log.i(TAG, "JS→Native confirmAmbiguousTarget(nodeIndex=$nodeIndex)")
        val service = JarvisOperatorAccessibilityService.getInstance()
        if (service == null) {
            JarvisRecipientRouter.emitState(
                context,
                "ERROR",
                "",
                "",
                detail = "Accessibility Service disconnected before confirmation."
            )
            return
        }
        service.confirmAmbiguousTarget(nodeIndex)
    }

    @JavascriptInterface
    fun abortDispatch() {
        Log.i(TAG, "JS→Native abortDispatch()")
        JarvisOperatorAccessibilityService.getInstance()?.abortDispatch()
        EncryptedKeyStore.saveLastStatus(context, "ABORTED")
    }

    @JavascriptInterface
    fun getState(): String {
        return JSONObject()
            .put("status", EncryptedKeyStore.loadLastStatus(context))
            .put("accessibilityConnected", JarvisOperatorAccessibilityService.isConnected())
            .put("notificationAccessGranted", JarvisNotificationListener.isNotificationAccessGranted(context))
            .put("overlayPermitted", GhostOverlayService.canDrawOverlays(context))
            .put("hasGeminiApiKey", EncryptedKeyStore.hasGeminiApiKey(context))
            .put("selectedModel", EncryptedKeyStore.getSelectedModel(context))
            .put("speechRecognizerAvailable", voiceHelper.isRecognitionAvailable())
            .toString()
    }

    @JavascriptInterface
    fun saveMessageLog(json: String) {
        EncryptedKeyStore.saveMessageLogJson(context, json)
    }

    @JavascriptInterface
    fun loadMessageLog(): String {
        return EncryptedKeyStore.loadMessageLogJson(context)
    }

    @JavascriptInterface
    fun setGeminiApiKey(apiKey: String): Boolean {
        return EncryptedKeyStore.putGeminiApiKey(context, apiKey)
    }

    @JavascriptInterface
    fun setGeminiModel(model: String): String {
        val safe = GeminiVisionClient.sanitizeModel(model)
        EncryptedKeyStore.putSelectedModel(context, safe)
        return safe
    }

    @JavascriptInterface
    fun analyzeImageBase64(sender: String, base64Jpeg: String, caption: String, isVideoThumb: Boolean) {
        val model = EncryptedKeyStore.getSelectedModel(context)
        visionClient.analyzeImageAsync(
            sender = sender,
            jpegBase64 = base64Jpeg,
            caption = caption.ifBlank { null },
            isVideoThumb = isVideoThumb,
            model = model
        ) { result ->
            val payload = JSONObject()
                .put("ok", result.ok)
                .put("sender", sender)
                .put("summary", result.summary)
                .put("model", result.modelUsed)
                .put("httpCode", result.httpCode)
                .put("rateLimited", result.rateLimited)
                .toString()
            mainHandler.post { emitToWebView("MEDIA_ANALYSIS_RESULT", payload) }
        }
    }

    @JavascriptInterface
    fun triggerOnDemandSnapshotAnalyze(sender: String) {
        // Invokes the existing on-demand MediaProjection snapshot pipeline via host Activity hook.
        // Never initiates continuous video capture.
        val intent = Intent("com.jarvis.REQUEST_SINGLE_SNAPSHOT").apply {
            setPackage(context.packageName)
            putExtra("SENDER", sender)
            putExtra("MAX_DIM", 1080)
            putExtra("JPEG_QUALITY", 75)
        }
        context.sendBroadcast(intent)
        Log.i(TAG, "Requested single on-demand 1080px/75% snapshot for sender='$sender'.")
    }

    @JavascriptInterface
    fun readActiveChat(maxPages: Int) {
        val service = JarvisOperatorAccessibilityService.getInstance()
        if (service == null) {
            emitToWebView(
                "ACTIVE_CHAT_RESULT",
                JSONObject().put("ok", false).put("note", "Accessibility Service not connected.").put("messages", JSONArray()).toString()
            )
            return
        }
        service.scrollAndCollectChat(maxPages) { result ->
            val arr = JSONArray()
            result.messages.forEach { arr.put(it) }
            val payload = JSONObject()
                .put("ok", true)
                .put("pagesScanned", result.pagesScanned)
                .put("note", result.note)
                .put("messages", arr)
                .toString()
            mainHandler.post { emitToWebView("ACTIVE_CHAT_RESULT", payload) }
        }
    }

    @JavascriptInterface
    fun checkLatestReadReceipt(): Boolean {
        return JarvisOperatorAccessibilityService.getInstance()?.observeLatestReadReceipt() == true
    }

    @JavascriptInterface
    fun startUserConsentedVoiceNoteTranscribe(languageTag: String) {
        // Called ONLY after explicit user tap on consent banner inside HUD.
        mainHandler.post {
            voiceHelper.startUserConsentedTranscription(
                languageTag = languageTag.ifBlank { "en-IN" },
                onStatus = { status ->
                    emitToWebView("VOICE_TRANSCRIBE_STATUS", JSONObject().put("status", status).toString())
                },
                onResult = { transcript, sourceLabel ->
                    emitToWebView(
                        "VOICE_TRANSCRIBE_RESULT",
                        JSONObject().put("ok", true).put("text", transcript).put("source", sourceLabel).toString()
                    )
                },
                onError = { err ->
                    emitToWebView(
                        "VOICE_TRANSCRIBE_RESULT",
                        JSONObject().put("ok", false).put("error", err).toString()
                    )
                }
            )
        }
    }

    @JavascriptInterface
    fun openWhatsAppChat(target: String) {
        try {
            val intent = if (JarvisRecipientRouter.isPhoneNumber(target)) {
                val digits = JarvisRecipientRouter.extractPhoneDigits(target)
                Intent(Intent.ACTION_VIEW, Uri.parse("https://api.whatsapp.com/send?phone=$digits")).apply {
                    setPackage("com.whatsapp")
                }
            } else {
                context.packageManager.getLaunchIntentForPackage("com.whatsapp")
            }
            intent?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent != null) context.startActivity(intent)
        } catch (e: Exception) {
            Log.e(TAG, "openWhatsAppChat failed: ${e.message}")
        }
    }

    @JavascriptInterface
    fun triggerLocalTestIncoming(conversation: String, sender: String, text: String, isGroup: Boolean) {
        val intent = Intent(JarvisNotificationListener.ACTION_WHATSAPP_INCOMING).apply {
            setPackage(context.packageName)
            putExtra(JarvisNotificationListener.EXTRA_CONVERSATION, conversation)
            putExtra(JarvisNotificationListener.EXTRA_SENDER, sender)
            putExtra(JarvisNotificationListener.EXTRA_TEXT, text)
            putExtra(JarvisNotificationListener.EXTRA_IS_GROUP, isGroup)
            putExtra(JarvisNotificationListener.EXTRA_TIMESTAMP, System.currentTimeMillis())
            putExtra(JarvisNotificationListener.EXTRA_IS_TRUNCATED, text.endsWith("…"))
            putExtra(JarvisNotificationListener.EXTRA_MEDIA_TYPE, "NONE")
            putExtra(JarvisNotificationListener.EXTRA_HAS_THUMBNAIL, false)
        }
        context.sendBroadcast(intent)
    }

    @JavascriptInterface
    fun openNotificationListenerSettings() = JarvisNotificationListener.openNotificationListenerSettings(context)

    @JavascriptInterface
    fun openAccessibilitySettings() = JarvisOperatorAccessibilityService.openAccessibilitySettings(context)

    @JavascriptInterface
    fun openOverlaySettings() = GhostOverlayService.openOverlayPermissionSettings(context)

    @JavascriptInterface
    fun startGhostOverlay(): Boolean = GhostOverlayService.startIfPermitted(context)

    fun release() {
        voiceHelper.stop()
    }
}

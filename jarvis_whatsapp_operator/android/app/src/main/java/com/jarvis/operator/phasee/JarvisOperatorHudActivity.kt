package com.jarvis.operator.phasee

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.view.View
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.jarvis.operator.phasea.JarvisRecipientRouter
import com.jarvis.operator.phaseb.JarvisNotificationListener
import org.json.JSONObject

/**
 * PHASE E — Component 4: Hardware-Accelerated WebView Host Activity.
 *
 * Hosts the single-file Stark HUD (assets/hud/index.html), wires window.JarvisNative,
 * keeps navigation strictly in-app, and forwards com.jarvis.* broadcasts into
 * window.onJarvisEvent(eventName, payloadJson) with safe JSON escaping.
 *
 * Google Sign-In is NOT forced (permanent guest mode). Never runs WebView OAuth.
 */
class JarvisOperatorHudActivity : AppCompatActivity() {

    companion object {
        const val TAG = "JARVIS_PHASE_E"
        private const val HUD_ASSET_URL = "file:///android_asset/hud/index.html"
    }

    private lateinit var webView: WebView
    private lateinit var jarvisNative: JarvisNative

    private val jarvisReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val action = intent?.action ?: return
            when (action) {
                JarvisRecipientRouter.ACTION_WHATSAPP_STATE -> {
                    val status = intent.getStringExtra(JarvisRecipientRouter.EXTRA_STATUS).orEmpty()
                    EncryptedKeyStore.saveLastStatus(this@JarvisOperatorHudActivity, status)
                    val payload = JSONObject().apply {
                        put("status", status)
                        put("recipient", intent.getStringExtra(JarvisRecipientRouter.EXTRA_RECIPIENT).orEmpty())
                        put("message", intent.getStringExtra(JarvisRecipientRouter.EXTRA_MESSAGE).orEmpty())
                        put("score", intent.getIntExtra(JarvisRecipientRouter.EXTRA_SCORE, -1))
                        put("detail", intent.getStringExtra(JarvisRecipientRouter.EXTRA_DETAIL).orEmpty())
                        put("optionsJson", intent.getStringExtra(JarvisRecipientRouter.EXTRA_OPTIONS_JSON).orEmpty())
                        put("timestamp", intent.getLongExtra(JarvisRecipientRouter.EXTRA_TIMESTAMP, System.currentTimeMillis()))
                    }
                    forwardEventToWebView("WHATSAPP_STATE", payload.toString())
                }

                JarvisRecipientRouter.ACTION_WHATSAPP_AMBIGUITY -> {
                    val payload = JSONObject().apply {
                        put("query", intent.getStringExtra(JarvisRecipientRouter.EXTRA_RECIPIENT).orEmpty())
                        put("message", intent.getStringExtra(JarvisRecipientRouter.EXTRA_MESSAGE).orEmpty())
                        put("optionsJson", intent.getStringExtra(JarvisRecipientRouter.EXTRA_OPTIONS_JSON).orEmpty())
                    }
                    forwardEventToWebView("WHATSAPP_AMBIGUITY", payload.toString())
                }

                JarvisNotificationListener.ACTION_WHATSAPP_INCOMING -> {
                    val payload = JSONObject().apply {
                        put("conversation", intent.getStringExtra(JarvisNotificationListener.EXTRA_CONVERSATION).orEmpty())
                        put("sender", intent.getStringExtra(JarvisNotificationListener.EXTRA_SENDER).orEmpty())
                        put("text", intent.getStringExtra(JarvisNotificationListener.EXTRA_TEXT).orEmpty())
                        put("isGroup", intent.getBooleanExtra(JarvisNotificationListener.EXTRA_IS_GROUP, false))
                        put("timestamp", intent.getLongExtra(JarvisNotificationListener.EXTRA_TIMESTAMP, System.currentTimeMillis()))
                        put("isTruncated", intent.getBooleanExtra(JarvisNotificationListener.EXTRA_IS_TRUNCATED, false))
                        put("mediaType", intent.getStringExtra(JarvisNotificationListener.EXTRA_MEDIA_TYPE).orEmpty())
                        put("hasThumbnail", intent.getBooleanExtra(JarvisNotificationListener.EXTRA_HAS_THUMBNAIL, false))
                        val thumb = intent.getStringExtra(JarvisNotificationListener.EXTRA_THUMBNAIL_BASE64)
                        if (!thumb.isNullOrEmpty()) put("thumbnailBase64", thumb)
                    }
                    forwardEventToWebView("WHATSAPP_INCOMING", payload.toString())
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#03070D"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = true
                databaseEnabled = false
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url?.toString().orEmpty()
                    // Keep local HUD pages in-app; block arbitrary external redirects inside WebView
                    return !url.startsWith("file:///android_asset/")
                }
            }
        }

        jarvisNative = JarvisNative(this) { eventName, payloadJson ->
            forwardEventToWebView(eventName, payloadJson)
        }
        webView.addJavascriptInterface(jarvisNative, "JarvisNative")
        setContentView(webView)

        val filter = IntentFilter().apply {
            addAction(JarvisRecipientRouter.ACTION_WHATSAPP_STATE)
            addAction(JarvisRecipientRouter.ACTION_WHATSAPP_AMBIGUITY)
            addAction(JarvisNotificationListener.ACTION_WHATSAPP_INCOMING)
        }
        ContextCompat.registerReceiver(this, jarvisReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)

        webView.loadUrl(HUD_ASSET_URL)
        Log.i(TAG, "JarvisOperatorHudActivity initialized for Boss King Nitinjay Pratap.")
    }

    private fun forwardEventToWebView(eventName: String, payloadJson: String) {
        val safeEvent = JSONObject.quote(eventName)
        val safePayload = JSONObject.quote(payloadJson)
        val script = "javascript:if(window.onJarvisEvent){window.onJarvisEvent($safeEvent,$safePayload);}"
        runOnUiThread {
            try {
                webView.evaluateJavascript(
                    "if(window.onJarvisEvent){window.onJarvisEvent($safeEvent,$safePayload);}",
                    null
                )
            } catch (_: Exception) {
                webView.loadUrl(script)
            }
        }
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(jarvisReceiver)
        } catch (_: Exception) {
            // Safe ignore
        }
        jarvisNative.release()
        webView.destroy()
        super.onDestroy()
    }
}

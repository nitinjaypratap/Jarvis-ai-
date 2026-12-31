package com.jarvis.operator.phaseb

import android.app.Notification
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import com.jarvis.operator.phasec.MediaExtractor
import java.util.Collections
import java.util.LinkedHashMap

/**
 * PHASE B — Component 1: Real WhatsApp Message Observer (NotificationListenerService).
 *
 * Reads real incoming notifications from package "com.whatsapp" ONLY (zero sockets/unofficial APIs).
 * Filters out sync/noise alerts, detects group messages via android.subText, catches missed
 * notifications via getActiveNotifications() on connect, and deduplicates by (package, key, timestamp).
 *
 * Also hands extras safely to Phase C MediaExtractor to detect thumbnail/media metadata without crashing.
 */
class JarvisNotificationListener : NotificationListenerService() {

    companion object {
        const val TAG = "JARVIS_PHASE_B"
        const val WHATSAPP_PACKAGE = "com.whatsapp"

        const val ACTION_WHATSAPP_INCOMING = "com.jarvis.WHATSAPP_INCOMING"
        const val EXTRA_CONVERSATION = "CONVERSATION"
        const val EXTRA_SENDER = "SENDER"
        const val EXTRA_TEXT = "TEXT"
        const val EXTRA_IS_GROUP = "IS_GROUP"
        const val EXTRA_TIMESTAMP = "TIMESTAMP"
        const val EXTRA_IS_TRUNCATED = "IS_TRUNCATED"

        // Optional Phase C media extras bundled when media metadata/thumbnail exists
        const val EXTRA_MEDIA_TYPE = "MEDIA_TYPE"
        const val EXTRA_HAS_THUMBNAIL = "HAS_THUMBNAIL"
        const val EXTRA_THUMBNAIL_BASE64 = "THUMBNAIL_BASE64"

        private const val MAX_DEDUPE_ENTRIES = 200

        private val NOISE_SUBSTRINGS = listOf(
            "checking for new messages",
            "waiting for this message",
            "messages from"
        )

        /**
         * Opens Android's Notification Access settings screen so Boss can bind this listener.
         */
        @JvmStatic
        fun openNotificationListenerSettings(context: Context) {
            try {
                val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
                Log.i(TAG, "Opened Android Notification Listener Settings.")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to open notification listener settings: ${e.message}", e)
            }
        }

        /**
         * Returns true if this listener package is enabled in system settings.
         */
        @JvmStatic
        fun isNotificationAccessGranted(context: Context): Boolean {
            val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
            return flat.contains(context.packageName)
        }

        /**
         * Shared noise filter tested identically in unit tests and live listener.
         */
        @JvmStatic
        fun isNoiseNotification(title: String?, text: String?): Boolean {
            val safeTitle = title?.trim().orEmpty()
            val safeText = text?.trim().orEmpty()
            if (safeText.isEmpty()) return true
            if (safeTitle.equals("WhatsApp", ignoreCase = true) || safeTitle.contains("WhatsApp", ignoreCase = true)) {
                return true
            }
            val lowerText = safeText.lowercase()
            return NOISE_SUBSTRINGS.any { lowerText.contains(it) }
        }
    }

    // Bounded insertion-order LRU map for (package|key|timestamp) deduplication
    private val seenKeys: MutableMap<String, Boolean> = Collections.synchronizedMap(
        object : LinkedHashMap<String, Boolean>(MAX_DEDUPE_ENTRIES, 0.75f, false) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Boolean>?): Boolean {
                return size > MAX_DEDUPE_ENTRIES
            }
        }
    )

    override fun onListenerConnected() {
        super.onListenerConnected()
        Log.i(TAG, "JarvisNotificationListener connected. Scanning active WhatsApp notifications...")
        try {
            val active = activeNotifications ?: return
            for (sbn in active) {
                processStatusBarNotification(sbn)
            }
        } catch (e: Exception) {
            Log.w(TAG, "getActiveNotifications() failed: ${e.message}")
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        processStatusBarNotification(sbn)
    }

    private fun processStatusBarNotification(sbn: StatusBarNotification) {
        if (sbn.packageName != WHATSAPP_PACKAGE) return
        val notification = sbn.notification ?: return
        val extras = notification.extras ?: return

        val rawTitle = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val rawText = (
            extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
                ?: extras.getCharSequence(Notification.EXTRA_TEXT)
            )?.toString()?.trim().orEmpty()
        val rawSubText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()
        val timestamp = extras.getLong("android.time", sbn.postTime).let { if (it > 0L) it else sbn.postTime }

        if (isNoiseNotification(rawTitle, rawText)) {
            Log.d(TAG, "Filtered noise notification title='$rawTitle' text='$rawText'")
            return
        }

        val dedupeKey = "${sbn.packageName}|${sbn.key}|$timestamp"
        if (seenKeys.containsKey(dedupeKey)) {
            Log.d(TAG, "Skipped duplicate notification key=$dedupeKey")
            return
        }
        seenKeys[dedupeKey] = true

        // Group detection: Android WhatsApp notifications populate subText with group name or sender
        val isGroup = rawSubText.isNotEmpty() || rawTitle.contains(":")
        val conversation: String
        val sender: String

        when {
            rawSubText.isNotEmpty() -> {
                // Standard Android messaging style: title = sender, subText = group name
                conversation = rawSubText
                sender = rawTitle.ifEmpty { rawSubText }
            }
            rawTitle.contains(":") -> {
                val parts = rawTitle.split(":", limit = 2)
                conversation = parts[0].trim()
                sender = parts.getOrNull(1)?.trim().orEmpty().ifEmpty { conversation }
            }
            else -> {
                conversation = rawTitle
                sender = rawTitle
            }
        }

        val isTruncated = rawText.endsWith("…") || rawText.endsWith("...")

        // Safe Phase C inspection (never throws if EXTRA_PICTURE / largeIcon are null)
        val mediaInfo = MediaExtractor.extractFromNotification(notification, rawTitle, rawText)

        val broadcast = Intent(ACTION_WHATSAPP_INCOMING).apply {
            setPackage(packageName)
            putExtra(EXTRA_CONVERSATION, conversation)
            putExtra(EXTRA_SENDER, sender)
            putExtra(EXTRA_TEXT, rawText)
            putExtra(EXTRA_IS_GROUP, isGroup)
            putExtra(EXTRA_TIMESTAMP, timestamp)
            putExtra(EXTRA_IS_TRUNCATED, isTruncated)
            putExtra(EXTRA_MEDIA_TYPE, mediaInfo.mediaType.name)
            putExtra(EXTRA_HAS_THUMBNAIL, mediaInfo.hasThumbnail)
            if (mediaInfo.thumbnailBase64 != null) {
                putExtra(EXTRA_THUMBNAIL_BASE64, mediaInfo.thumbnailBase64)
            }
        }
        sendBroadcast(broadcast)

        Log.i(
            TAG,
            "WHATSAPP_INCOMING conv='$conversation' sender='$sender' isGroup=$isGroup " +
                "media=${mediaInfo.mediaType} hasThumb=${mediaInfo.hasThumbnail} truncated=$isTruncated"
        )
    }
}

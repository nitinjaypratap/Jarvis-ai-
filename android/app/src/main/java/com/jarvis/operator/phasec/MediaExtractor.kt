package com.jarvis.operator.phasec

import android.app.Notification
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Base64
import android.util.Log
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.roundToInt

enum class WhatsAppMediaType {
    NONE,
    PHOTO,
    VIDEO,
    VOICE_NOTE,
    DOCUMENT
}

data class ExtractedMediaInfo(
    val mediaType: WhatsAppMediaType,
    val hasThumbnail: Boolean,
    val thumbnailBase64: String? = null,
    val width: Int = 0,
    val height: Int = 0,
    val note: String = ""
)

/**
 * PHASE C — Component 1: Safe MediaExtractor for incoming WhatsApp notifications.
 *
 * ZERO-budget, 6GB-RAM rules:
 * - Never assumes EXTRA_PICTURE or largeIcon exist (null-safe everywhere).
 * - Never uploads full video files — thumbnail + caption ONLY.
 * - Compresses bitmaps to max 1080px, JPEG 75%, Base64.
 */
object MediaExtractor {

    const val TAG = "JARVIS_PHASE_C"
    const val MAX_IMAGE_DIM = 1080
    const val JPEG_QUALITY = 75

    /**
     * Classifies media type strictly from notification title/body indicators.
     */
    @JvmStatic
    fun detectMediaType(title: String?, text: String?): WhatsAppMediaType {
        val combined = "${title.orEmpty()} ${text.orEmpty()}".lowercase()
        return when {
            combined.contains("photo") || combined.contains("📷") || combined.contains("image") -> WhatsAppMediaType.PHOTO
            combined.contains("video") || combined.contains("🎥") || combined.contains("📹") -> WhatsAppMediaType.VIDEO
            combined.contains("voice message") || combined.contains("audio") || combined.contains("🎤") -> WhatsAppMediaType.VOICE_NOTE
            combined.contains("document") || combined.contains(".pdf") || combined.contains("📄") || combined.contains(".docx") -> WhatsAppMediaType.DOCUMENT
            else -> WhatsAppMediaType.NONE
        }
    }

    /**
     * Safely extracts any available notification thumbnail bitmap (EXTRA_PICTURE first,
     * then large icon). Never crashes if extras are absent or hardware-backed.
     */
    @JvmStatic
    fun extractFromNotification(
        notification: Notification?,
        title: String?,
        text: String?
    ): ExtractedMediaInfo {
        val mediaType = detectMediaType(title, text)
        if (notification == null) {
            return ExtractedMediaInfo(mediaType = mediaType, hasThumbnail = false, note = "Notification object was null.")
        }

        val extras = notification.extras
        var bitmap: Bitmap? = null

        // 1. Try EXTRA_PICTURE (present on some BigPictureStyle photo notifications)
        if (extras != null) {
            try {
                @Suppress("DEPRECATION")
                val pic = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    extras.getParcelable(Notification.EXTRA_PICTURE, Bitmap::class.java)
                } else {
                    extras.getParcelable(Notification.EXTRA_PICTURE) as? Bitmap
                }
                if (pic != null && !pic.isRecycled) {
                    bitmap = pic
                    Log.d(TAG, "Extracted bitmap from Notification.EXTRA_PICTURE (${pic.width}x${pic.height})")
                }
            } catch (e: Exception) {
                Log.w(TAG, "Safe ignore EXTRA_PICTURE read failure: ${e.message}")
            }
        }

        // 2. Try large icon fallback (may be contact avatar or media preview thumbnail)
        if (bitmap == null) {
            try {
                @Suppress("DEPRECATION")
                val legacyLarge = notification.largeIcon
                if (legacyLarge != null && !legacyLarge.isRecycled) {
                    bitmap = legacyLarge
                    Log.d(TAG, "Extracted bitmap from legacy largeIcon (${legacyLarge.width}x${legacyLarge.height})")
                }
            } catch (e: Exception) {
                Log.w(TAG, "Safe ignore legacy largeIcon failure: ${e.message}")
            }
        }

        if (bitmap == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && extras != null) {
            try {
                @Suppress("DEPRECATION")
                val largeIconObj = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    extras.getParcelable(Notification.EXTRA_LARGE_ICON, Icon::class.java)
                } else {
                    extras.getParcelable(Notification.EXTRA_LARGE_ICON) as? Icon
                }
                if (largeIconObj != null) {
                    // Only attempt drawable decode when safe; never crash on remote URI icons
                    val drawable = largeIconObj.loadDrawable(null)
                    if (drawable is BitmapDrawable && drawable.bitmap != null && !drawable.bitmap.isRecycled) {
                        bitmap = drawable.bitmap
                        Log.d(TAG, "Extracted bitmap from Icon drawable.")
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Safe ignore EXTRA_LARGE_ICON decode failure: ${e.message}")
            }
        }

        if (bitmap == null) {
            Log.i(TAG, "MediaExtractor type=$mediaType HAS_THUMBNAIL=false")
            return ExtractedMediaInfo(
                mediaType = mediaType,
                hasThumbnail = false,
                note = when (mediaType) {
                    WhatsAppMediaType.VIDEO -> "No thumbnail exposed. Only single on-demand playing frame may be analyzed — never full video."
                    WhatsAppMediaType.VOICE_NOTE -> "Voice note detected. Use explicit user-assisted transcription (no auto-mic)."
                    WhatsAppMediaType.DOCUMENT -> "Document detected. Open document viewer to read text or capture single snapshot."
                    else -> "No thumbnail exposed in notification extras."
                }
            )
        }

        return try {
            val encoded = compressBitmapToJpegBase64(bitmap)
            Log.i(TAG, "MediaExtractor type=$mediaType HAS_THUMBNAIL=true encodedLen=${encoded.first.length}")
            ExtractedMediaInfo(
                mediaType = mediaType,
                hasThumbnail = true,
                thumbnailBase64 = encoded.first,
                width = encoded.second,
                height = encoded.third,
                note = "Thumbnail compressed to <=${MAX_IMAGE_DIM}px JPEG ${JPEG_QUALITY}%."
            )
        } catch (e: Exception) {
            Log.e(TAG, "Bitmap compression failed safely: ${e.message}", e)
            ExtractedMediaInfo(
                mediaType = mediaType,
                hasThumbnail = false,
                note = "Thumbnail compression failed: ${e.message ?: "unknown error"}"
            )
        }
    }

    /**
     * Scales down any bitmap exceeding 1080px on its longest side and compresses to JPEG 75% Base64.
     */
    @JvmStatic
    fun compressBitmapToJpegBase64(source: Bitmap): Triple<String, Int, Int> {
        val safeBitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && source.config == Bitmap.Config.HARDWARE) {
            source.copy(Bitmap.Config.ARGB_8888, false)
        } else {
            source
        }

        val maxSide = max(safeBitmap.width, safeBitmap.height)
        val scaled = if (maxSide > MAX_IMAGE_DIM) {
            val ratio = MAX_IMAGE_DIM.toDouble() / maxSide.toDouble()
            val newW = (safeBitmap.width * ratio).roundToInt().coerceAtLeast(1)
            val newH = (safeBitmap.height * ratio).roundToInt().coerceAtLeast(1)
            Bitmap.createScaledBitmap(safeBitmap, newW, newH, true)
        } else {
            safeBitmap
        }

        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
        val base64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        val w = scaled.width
        val h = scaled.height

        if (scaled !== safeBitmap && !scaled.isRecycled) scaled.recycle()
        if (safeBitmap !== source && !safeBitmap.isRecycled) safeBitmap.recycle()

        return Triple(base64, w, h)
    }
}

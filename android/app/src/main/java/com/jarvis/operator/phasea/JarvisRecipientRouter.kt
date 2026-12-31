package com.jarvis.operator.phasea

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import java.net.URLEncoder

/**
 * Messaging honesty state machine mandated for JARVIS WhatsApp Operator.
 * Never transition to CONFIRMED unless Accessibility actually observes blue ticks
 * or an explicit delivery receipt inside WhatsApp.
 */
enum class MessageDeliveryState(val label: String) {
    DRAFT("DRAFT"),
    DISPATCHED("DISPATCHED"),
    DELIVERY_UNVERIFIED("DELIVERY_UNVERIFIED"),
    CONFIRMED("CONFIRMED")
}

/**
 * Outcome of routing a user-supplied recipient string.
 */
sealed class RouteResult {
    data class PhonePipe(val rawInput: String, val normalizedDigits: String, val deepLinkUrl: String) : RouteResult()
    data class NameGroupPipe(val rawInput: String, val trimmedQuery: String) : RouteResult()
    data class Invalid(val reason: String) : RouteResult()
}

/**
 * PHASE A — Component 1: Dual-Pipe Smart Recipient Router.
 *
 * PIPE 1 (Phone): Matches ^\+?[0-9]{10,15}$ after stripping spaces/dashes/parens.
 * Routes via official WhatsApp deep link Intent (zero regression on existing flow).
 *
 * PIPE 2 (Name/Group): Routes to WhatsAppSearchExecutor via Android AccessibilityService
 * so com.whatsapp is searched, fuzzy-matched, and safely disambiguated.
 */
object JarvisRecipientRouter {

    const val TAG = "JARVIS_PHASE_A"
    const val WHATSAPP_PACKAGE = "com.whatsapp"

    // Broadcast actions & extras shared across Phases A–E
    const val ACTION_WHATSAPP_STATE = "com.jarvis.WHATSAPP_STATE"
    const val ACTION_WHATSAPP_AMBIGUITY = "com.jarvis.WHATSAPP_AMBIGUITY"
    const val EXTRA_STATUS = "STATUS"
    const val EXTRA_RECIPIENT = "RECIPIENT"
    const val EXTRA_MESSAGE = "MESSAGE"
    const val EXTRA_OPTIONS_JSON = "OPTIONS_JSON"
    const val EXTRA_SCORE = "SCORE"
    const val EXTRA_DETAIL = "DETAIL"
    const val EXTRA_TIMESTAMP = "TIMESTAMP"

    private val PHONE_REGEX = Regex("^\\+?[0-9]{10,15}$")
    private val STRIP_CHARS_REGEX = Regex("[\\s\\-()]+")

    /**
     * Returns true if input is a valid 10–15 digit phone number after stripping
     * whitespace, hyphens, and parentheses (optional leading '+').
     */
    @JvmStatic
    fun isPhoneNumber(input: String?): Boolean {
        if (input.isNullOrBlank()) return false
        val cleaned = input.trim().replace(STRIP_CHARS_REGEX, "")
        return PHONE_REGEX.matches(cleaned)
    }

    /**
     * Extracts digits only for WhatsApp's api.whatsapp.com/send?phone={digits} link.
     */
    @JvmStatic
    fun extractPhoneDigits(input: String): String {
        return input.trim().replace(STRIP_CHARS_REGEX, "").removePrefix("+")
    }

    /**
     * Builds the official WhatsApp deep link URL without connecting to WhatsApp servers.
     */
    @JvmStatic
    fun buildPhoneDeepLink(digits: String, message: String): String {
        val encodedText = URLEncoder.encode(message, "UTF-8")
        return "https://api.whatsapp.com/send?phone=$digits&text=$encodedText"
    }

    /**
     * Picks Pipe 1 (phone deep link) or Pipe 2 (name/group accessibility search).
     */
    @JvmStatic
    fun route(recipientInput: String?, message: String?): RouteResult {
        val raw = recipientInput?.trim().orEmpty()
        if (raw.isEmpty()) {
            return RouteResult.Invalid("Recipient cannot be empty, Boss.")
        }
        val safeMessage = message?.trim().orEmpty()
        if (safeMessage.isEmpty()) {
            return RouteResult.Invalid("Message body cannot be empty, Boss.")
        }

        return if (isPhoneNumber(raw)) {
            val digits = extractPhoneDigits(raw)
            val url = buildPhoneDeepLink(digits, safeMessage)
            Log.i(TAG, "Router selected PIPE 1 (phone) for +$digits")
            RouteResult.PhonePipe(rawInput = raw, normalizedDigits = digits, deepLinkUrl = url)
        } else {
            Log.i(TAG, "Router selected PIPE 2 (name/group) for query='$raw'")
            RouteResult.NameGroupPipe(rawInput = raw, trimmedQuery = raw)
        }
    }

    /**
     * Executes Pipe 1 directly via Android ACTION_VIEW Intent to official com.whatsapp.
     * Existing behavior is strictly preserved (zero regression).
     */
    @JvmStatic
    fun launchPhonePipe(context: Context, rawPhone: String, message: String): Boolean {
        val routeResult = route(rawPhone, message)
        if (routeResult !is RouteResult.PhonePipe) {
            Log.w(TAG, "launchPhonePipe called with non-phone input: $rawPhone")
            emitState(
                context = context,
                status = "ERROR",
                recipient = rawPhone,
                message = message,
                detail = if (routeResult is RouteResult.Invalid) routeResult.reason else "Not a valid phone number."
            )
            return false
        }

        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(routeResult.deepLinkUrl)).apply {
                setPackage(WHATSAPP_PACKAGE)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(context.packageManager) != null) {
                context.startActivity(intent)
            } else {
                // Fallback without explicit package restriction if chooser/browser handles wa.me redirect
                val fallbackIntent = Intent(Intent.ACTION_VIEW, Uri.parse(routeResult.deepLinkUrl)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(fallbackIntent)
            }
            Log.i(TAG, "PIPE 1 deep link launched for ${routeResult.normalizedDigits}")
            emitState(
                context = context,
                status = MessageDeliveryState.DISPATCHED.label,
                recipient = routeResult.rawInput,
                message = message,
                score = 100,
                detail = "Opened official WhatsApp chat pre-filled via deep link. Tap Send if WhatsApp asks for confirmation."
            )
            // Honesty rule: opening the pre-filled composer does NOT prove delivery.
            emitState(
                context = context,
                status = MessageDeliveryState.DELIVERY_UNVERIFIED.label,
                recipient = routeResult.rawInput,
                message = message,
                score = 100,
                detail = "Awaiting recipient verification inside WhatsApp (not marked CONFIRMED)."
            )
            true
        } catch (e: Exception) {
            Log.e(TAG, "PIPE 1 launch failed: ${e.message}", e)
            emitState(
                context = context,
                status = "ERROR",
                recipient = routeResult.rawInput,
                message = message,
                detail = "Could not launch WhatsApp: ${e.message ?: "unknown error"}"
            )
            false
        }
    }

    /**
     * Sends an app-scoped state broadcast (safe against third-party spoofing on Android 13/14).
     */
    @JvmStatic
    fun emitState(
        context: Context,
        status: String,
        recipient: String,
        message: String,
        optionsJson: String? = null,
        score: Int = -1,
        detail: String = ""
    ) {
        val intent = Intent(ACTION_WHATSAPP_STATE).apply {
            setPackage(context.packageName)
            putExtra(EXTRA_STATUS, status)
            putExtra(EXTRA_RECIPIENT, recipient)
            putExtra(EXTRA_MESSAGE, message)
            putExtra(EXTRA_TIMESTAMP, System.currentTimeMillis())
            if (optionsJson != null) putExtra(EXTRA_OPTIONS_JSON, optionsJson)
            if (score >= 0) putExtra(EXTRA_SCORE, score)
            if (detail.isNotEmpty()) putExtra(EXTRA_DETAIL, detail)
        }
        context.sendBroadcast(intent)
        Log.d(TAG, "Broadcast $ACTION_WHATSAPP_STATE status=$status recipient='$recipient' score=$score")
    }

    /**
     * Sends an app-scoped ambiguity broadcast to render the holographic selection modal in the HUD.
     */
    @JvmStatic
    fun emitAmbiguity(
        context: Context,
        query: String,
        message: String,
        optionsJson: String
    ) {
        val intent = Intent(ACTION_WHATSAPP_AMBIGUITY).apply {
            setPackage(context.packageName)
            putExtra(EXTRA_STATUS, "AMBIGUOUS")
            putExtra(EXTRA_RECIPIENT, query)
            putExtra(EXTRA_MESSAGE, message)
            putExtra(EXTRA_OPTIONS_JSON, optionsJson)
            putExtra(EXTRA_TIMESTAMP, System.currentTimeMillis())
        }
        context.sendBroadcast(intent)
        Log.i(TAG, "Broadcast $ACTION_WHATSAPP_AMBIGUITY for query='$query' options=$optionsJson")
    }
}

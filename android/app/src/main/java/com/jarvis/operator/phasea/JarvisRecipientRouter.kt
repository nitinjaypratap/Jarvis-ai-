package com.jarvis.operator.phasea

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import java.net.URLEncoder

/**
 * Messaging honesty & verified dispatch state machine for JARVIS WhatsApp Operator.
 * Preserves the original 4 core states (DRAFT, DISPATCHED, DELIVERY_UNVERIFIED, CONFIRMED)
 * and adds explicit Phase H safety states across the complete verified pipeline.
 *
 * Strict rule: NEVER transition to CONFIRMED unless an actual reliable confirmation
 * source (e.g., observed WhatsApp read receipt) supports it.
 */
enum class MessageDeliveryState(val label: String) {
    DRAFT("DRAFT"),
    SEARCHING("SEARCHING"),
    CANDIDATES_FOUND("CANDIDATES_FOUND"),
    AMBIGUOUS("AMBIGUOUS"),
    RECIPIENT_SELECTED("RECIPIENT_SELECTED"),
    OPENING_CHAT("OPENING_CHAT"),
    VERIFYING_RECIPIENT("VERIFYING_RECIPIENT"),
    READY_TO_DISPATCH("READY_TO_DISPATCH"),
    DISPATCHED("DISPATCHED"),
    DELIVERY_UNVERIFIED("DELIVERY_UNVERIFIED"),
    CONFIRMED("CONFIRMED"),
    CANCELLED("CANCELLED"),
    FAILED("FAILED")
}

/**
 * Outcome of enforcing the Phase H Verified Recipient Dispatch Policy before send.
 */
data class DispatchGateDecision(
    val allowed: Boolean,
    val nextState: MessageDeliveryState,
    val reason: String
)

/**
 * Pure safety gate preventing wrong-recipient, ambiguous, unverified, stale-chat,
 * or Emergency-Stop-violating WhatsApp dispatches.
 */
object VerifiedDispatchPolicy {
    @JvmStatic
    fun evaluatePreDispatch(
        emergencyStopActive: Boolean,
        cancelled: Boolean,
        ambiguous: Boolean,
        headerVerified: Boolean,
        actualHeaderMatchesExpected: Boolean,
        duplicateAlreadySent: Boolean,
        composerContainsExpectedText: Boolean
    ): DispatchGateDecision {
        return when {
            emergencyStopActive -> DispatchGateDecision(false, MessageDeliveryState.CANCELLED, "Emergency Stop is active — dispatch blocked.")
            cancelled -> DispatchGateDecision(false, MessageDeliveryState.CANCELLED, "Dispatch cancelled by operator.")
            duplicateAlreadySent -> DispatchGateDecision(false, MessageDeliveryState.FAILED, "Duplicate send prevented by idempotency guard.")
            ambiguous -> DispatchGateDecision(false, MessageDeliveryState.AMBIGUOUS, "Recipient identity is ambiguous — owner selection required.")
            !headerVerified -> DispatchGateDecision(false, MessageDeliveryState.VERIFYING_RECIPIENT, "Opened chat header has not been verified yet.")
            !actualHeaderMatchesExpected -> DispatchGateDecision(false, MessageDeliveryState.FAILED, "Wrong recipient detected — opened header does not match target.")
            !composerContainsExpectedText -> DispatchGateDecision(false, MessageDeliveryState.VERIFYING_RECIPIENT, "Composer text does not match expected message.")
            else -> DispatchGateDecision(true, MessageDeliveryState.READY_TO_DISPATCH, "Verified recipient header and composer text match.")
        }
    }

    @JvmStatic
    fun resolvePostTapState(observedDeliveryEvidence: Boolean): MessageDeliveryState {
        return if (observedDeliveryEvidence) MessageDeliveryState.CONFIRMED else MessageDeliveryState.DELIVERY_UNVERIFIED
    }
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
 * PHASE A/H — Dual-Pipe Smart Recipient Router.
 *
 * PIPE 1 (Phone): Matches ^\+?[0-9]{10,15}$ after stripping spaces/dashes/parens.
 * Routes via official WhatsApp deep link Intent (zero regression on existing flow).
 *
 * PIPE 2 (Name/Group): Routes through existing JarvisAccessibilityService +
 * WhatsAppAccessibilityAdapter + SmartFuzzyMatcher with mandatory header verification.
 */
object JarvisRecipientRouter {

    const val TAG = "JARVIS_PHASE_A"
    const val WHATSAPP_PACKAGE = "com.whatsapp"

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

    @JvmStatic
    fun isPhoneNumber(input: String?): Boolean {
        if (input.isNullOrBlank()) return false
        val cleaned = input.trim().replace(STRIP_CHARS_REGEX, "")
        return PHONE_REGEX.matches(cleaned)
    }

    @JvmStatic
    fun extractPhoneDigits(input: String): String {
        return input.trim().replace(STRIP_CHARS_REGEX, "").removePrefix("+")
    }

    @JvmStatic
    fun buildPhoneDeepLink(digits: String, message: String): String {
        val encodedText = URLEncoder.encode(message, "UTF-8")
        return "https://api.whatsapp.com/send?phone=$digits&text=$encodedText"
    }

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

    @JvmStatic
    fun launchPhonePipe(context: Context, rawPhone: String, message: String): Boolean {
        val routeResult = route(rawPhone, message)
        if (routeResult !is RouteResult.PhonePipe) {
            Log.w(TAG, "launchPhonePipe called with non-phone input: $rawPhone")
            emitState(
                context = context,
                status = MessageDeliveryState.FAILED.label,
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
                status = MessageDeliveryState.FAILED.label,
                recipient = routeResult.rawInput,
                message = message,
                detail = "Could not launch WhatsApp: ${e.message ?: "unknown error"}"
            )
            false
        }
    }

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

    @JvmStatic
    fun emitAmbiguity(
        context: Context,
        query: String,
        message: String,
        optionsJson: String
    ) {
        val intent = Intent(ACTION_WHATSAPP_AMBIGUITY).apply {
            setPackage(context.packageName)
            putExtra(EXTRA_STATUS, MessageDeliveryState.AMBIGUOUS.label)
            putExtra(EXTRA_RECIPIENT, query)
            putExtra(EXTRA_MESSAGE, message)
            putExtra(EXTRA_OPTIONS_JSON, optionsJson)
            putExtra(EXTRA_TIMESTAMP, System.currentTimeMillis())
        }
        context.sendBroadcast(intent)
        Log.i(TAG, "Broadcast $ACTION_WHATSAPP_AMBIGUITY for query='$query' options=$optionsJson")
    }
}

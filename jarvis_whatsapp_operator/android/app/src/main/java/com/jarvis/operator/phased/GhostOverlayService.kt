package com.jarvis.operator.phased

import android.animation.ValueAnimator
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.animation.LinearInterpolator
import androidx.core.content.ContextCompat
import com.jarvis.operator.phasea.JarvisRecipientRouter
import com.jarvis.operator.phaseb.JarvisNotificationListener

/**
 * PHASE D — Component 1 & 2: Ghost Reactor Overlay Service (ADD-ONLY).
 *
 * CRITICAL: Does NOT modify any existing overlay/MediaProjection/gesture code.
 * Adds a lightweight, non-blocking TYPE_APPLICATION_OVERLAY window with:
 * - FLAG_NOT_TOUCHABLE | FLAG_NOT_FOCUSABLE | FLAG_LAYOUT_NO_LIMITS (never blocks WhatsApp taps)
 * - Animated rotating Arc-Reactor ring (ValueAnimator)
 * - Live status pill with sweeping scanline animation matching Phase A/B broadcasts
 * - Check pulse on DISPATCHED & unread cyan dot on incoming message
 * - Clean removal in onDestroy() (zero window leaks)
 */
class GhostOverlayService : Service() {

    companion object {
        const val TAG = "JARVIS_PHASE_D"
        const val ACTION_SET_POSITION = "com.jarvis.OVERLAY_SET_POSITION"
        const val EXTRA_POS_X = "POS_X"
        const val EXTRA_POS_Y = "POS_Y"

        @JvmStatic
        fun canDrawOverlays(context: Context): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Settings.canDrawOverlays(context)
            } else {
                true
            }
        }

        @JvmStatic
        fun openOverlayPermissionSettings(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    val intent = Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:${context.packageName}")
                    ).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to open overlay settings: ${e.message}")
                }
            }
        }

        @JvmStatic
        fun startIfPermitted(context: Context): Boolean {
            if (!canDrawOverlays(context)) {
                Log.w(TAG, "SYSTEM_ALERT_WINDOW not granted — GhostOverlayService not started.")
                return false
            }
            val intent = Intent(context, GhostOverlayService::class.java)
            context.startService(intent)
            return true
        }
    }

    private var windowManager: WindowManager? = null
    private var overlayView: GhostReactorView? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private val eventReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val act = intent?.action ?: return
            when (act) {
                JarvisRecipientRouter.ACTION_WHATSAPP_STATE -> {
                    val status = intent.getStringExtra(JarvisRecipientRouter.EXTRA_STATUS).orEmpty()
                    val score = intent.getIntExtra(JarvisRecipientRouter.EXTRA_SCORE, -1)
                    handleStateUpdate(status, score)
                }
                JarvisRecipientRouter.ACTION_WHATSAPP_AMBIGUITY -> {
                    overlayView?.setStatus("SELECT TARGET IN HUD", Color.parseColor("#FFD700"), pulseCheck = false)
                }
                JarvisNotificationListener.ACTION_WHATSAPP_INCOMING -> {
                    overlayView?.triggerIncomingDot()
                }
                ACTION_SET_POSITION -> {
                    val lp = layoutParams ?: return
                    val v = overlayView ?: return
                    lp.x = intent.getIntExtra(EXTRA_POS_X, lp.x)
                    lp.y = intent.getIntExtra(EXTRA_POS_Y, lp.y)
                    try {
                        windowManager?.updateViewLayout(v, lp)
                    } catch (e: Exception) {
                        Log.w(TAG, "Reposition skipped: ${e.message}")
                    }
                }
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        if (!canDrawOverlays(this)) {
            Log.w(TAG, "Cannot draw overlays; stopping GhostOverlayService safely.")
            stopSelf()
            return
        }

        windowManager = getSystemService(Context.WINDOW_SERVICE) as? WindowManager
        val wm = windowManager ?: run {
            stopSelf()
            return
        }

        val view = GhostReactorView(this)
        overlayView = view

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            type,
            // Non-touchable + non-focusable guarantees WhatsApp taps are NEVER blocked
            WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.END
            x = dp(12)
            y = dp(48)
        }
        layoutParams = lp

        try {
            wm.addView(view, lp)
            Log.i(TAG, "Ghost Reactor overlay added (non-touchable, top-right).")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to add overlay window: ${e.message}", e)
            stopSelf()
            return
        }

        val filter = IntentFilter().apply {
            addAction(JarvisRecipientRouter.ACTION_WHATSAPP_STATE)
            addAction(JarvisRecipientRouter.ACTION_WHATSAPP_AMBIGUITY)
            addAction(JarvisNotificationListener.ACTION_WHATSAPP_INCOMING)
            addAction(ACTION_SET_POSITION)
        }
        ContextCompat.registerReceiver(this, eventReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // Ensure overlay stays tucked safely at top-right across rotations
        val lp = layoutParams ?: return
        val v = overlayView ?: return
        lp.gravity = Gravity.TOP or Gravity.END
        lp.x = dp(12)
        lp.y = dp(48)
        try {
            windowManager?.updateViewLayout(v, lp)
        } catch (_: Exception) {
            // Safe ignore
        }
    }

    private fun handleStateUpdate(status: String, score: Int) {
        val cyan = Color.parseColor("#00E5FF")
        val gold = Color.parseColor("#FFD700")
        val orange = Color.parseColor("#FF9800")
        val red = Color.parseColor("#FF5252")

        when (status.uppercase()) {
            "RESOLVING" -> {
                val label = if (score >= 0) "RESOLVING CONTACT… $score%" else "RESOLVING CONTACT…"
                overlayView?.setStatus(label, cyan, pulseCheck = false)
            }
            "RECIPIENT_VERIFIED" -> {
                JarvisHaptics.pulseConfirmOrDispatch(this)
                overlayView?.setStatus("RECIPIENT VERIFIED", cyan, pulseCheck = false)
            }
            "DISPATCHED" -> {
                JarvisHaptics.pulseConfirmOrDispatch(this)
                overlayView?.setStatus("DISPATCHED", gold, pulseCheck = true)
            }
            "DELIVERY_UNVERIFIED" -> {
                overlayView?.setStatus("DELIVERY UNVERIFIED", orange, pulseCheck = false)
                mainHandler.postDelayed({
                    overlayView?.setStatus("JARVIS STANDING BY", cyan, pulseCheck = false)
                }, 4000L)
            }
            "CONFIRMED" -> {
                overlayView?.setStatus("CONFIRMED", cyan, pulseCheck = true)
            }
            "NOT_FOUND", "ERROR", "ABORTED" -> {
                overlayView?.setStatus(status.uppercase(), red, pulseCheck = false)
                mainHandler.postDelayed({
                    overlayView?.setStatus("JARVIS STANDING BY", cyan, pulseCheck = false)
                }, 3000L)
            }
            else -> {
                overlayView?.setStatus("JARVIS STANDING BY", cyan, pulseCheck = false)
            }
        }
    }

    override fun onDestroy() {
        mainHandler.removeCallbacksAndMessages(null)
        try {
            unregisterReceiver(eventReceiver)
        } catch (_: Exception) {
            // Safe ignore
        }
        overlayView?.release()
        try {
            if (overlayView != null) {
                windowManager?.removeView(overlayView)
            }
        } catch (e: Exception) {
            Log.w(TAG, "removeView ignored safely: ${e.message}")
        }
        overlayView = null
        windowManager = null
        Log.i(TAG, "GhostOverlayService destroyed cleanly.")
        super.onDestroy()
    }

    private fun dp(value: Int): Int {
        return (value * resources.displayMetrics.density).toInt()
    }
}

/**
 * Custom lightweight Canvas Arc-Reactor bubble + status pill with scanline sweep.
 */
private class GhostReactorView(context: Context) : View(context) {

    private val density = context.resources.displayMetrics.density
    private fun d(v: Float): Float = v * density

    private var statusText = "JARVIS STANDING BY"
    private var accentColor = Color.parseColor("#00E5FF")
    private var ringAngle = 0f
    private var scanProgress = 0f
    private var hasUnreadDot = false
    private var checkPulseAlpha = 0f

    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#CC08101D")
        style = Paint.Style.FILL
    }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = d(1.3f)
    }
    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = d(2.4f)
        strokeCap = Paint.Cap.ROUND
    }
    private val corePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textSize = d(10.5f)
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#00E5FF")
        style = Paint.Style.FILL
    }
    private val scanPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val arcRect = RectF()
    private val pillRect = RectF()

    private val spinner = ValueAnimator.ofFloat(0f, 360f).apply {
        duration = 2800L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener { anim ->
            ringAngle = anim.animatedValue as Float
            invalidate()
        }
        start()
    }

    private var scanAnimator: ValueAnimator? = null

    fun setStatus(text: String, color: Int, pulseCheck: Boolean) {
        statusText = text
        accentColor = color
        if (pulseCheck) {
            checkPulseAlpha = 1f
            postDelayed({
                checkPulseAlpha = 0f
                invalidate()
            }, 900L)
        }
        triggerScanlineSweep()
        requestLayout()
        invalidate()
    }

    fun triggerIncomingDot() {
        hasUnreadDot = true
        triggerScanlineSweep()
        invalidate()
        postDelayed({
            hasUnreadDot = false
            invalidate()
        }, 4500L)
    }

    private fun triggerScanlineSweep() {
        scanAnimator?.cancel()
        scanAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 450L
            interpolator = LinearInterpolator()
            addUpdateListener {
                scanProgress = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val textW = textPaint.measureText(statusText)
        val totalW = (d(44f) + textW + d(18f)).toInt()
        val totalH = d(36f).toInt()
        setMeasuredDimension(totalW, totalH)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        val radius = h / 2f

        pillRect.set(d(1f), d(1f), w - d(1f), h - d(1f))
        canvas.drawRoundRect(pillRect, radius, radius, bgPaint)

        borderPaint.color = accentColor
        canvas.drawRoundRect(pillRect, radius, radius, borderPaint)

        // One-line horizontal scanline sweep across the pill on state change
        if (scanProgress > 0f && scanProgress < 1f) {
            val sx = scanProgress * w
            scanPaint.shader = LinearGradient(
                sx - d(18f), 0f, sx + d(18f), 0f,
                intArrayOf(Color.TRANSPARENT, accentColor, Color.TRANSPARENT),
                null,
                Shader.TileMode.CLAMP
            )
            scanPaint.alpha = 110
            canvas.drawRoundRect(pillRect, radius, radius, scanPaint)
        }

        // Arc-Reactor spinning ring on left
        val cx = radius
        val cy = radius
        val r = d(10.5f)
        arcRect.set(cx - r, cy - r, cx + r, cy + r)
        ringPaint.color = accentColor
        canvas.drawArc(arcRect, ringAngle, 210f, false, ringPaint)
        canvas.drawArc(arcRect, ringAngle + 240f, 80f, false, ringPaint)

        corePaint.color = accentColor
        corePaint.alpha = if (checkPulseAlpha > 0f) 255 else 180
        canvas.drawCircle(cx, cy, if (checkPulseAlpha > 0f) d(5.5f) else d(4f), corePaint)

        // Status label
        val fm = textPaint.fontMetrics
        val textY = cy - (fm.ascent + fm.descent) / 2f
        canvas.drawText(statusText, d(36f), textY, textPaint)

        // Unread incoming indicator dot on top-right edge
        if (hasUnreadDot) {
            canvas.drawCircle(w - d(9f), d(9f), d(3.8f), dotPaint)
        }
    }

    fun release() {
        spinner.cancel()
        scanAnimator?.cancel()
    }
}

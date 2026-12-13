package com.alto.ai

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.PixelFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import kotlin.math.abs

class FloatingHudService : Service() {

    private lateinit var windowManager: WindowManager
    private var floatingView: View? = null
    private var speechRecognizer: SpeechRecognizer? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var isCollapsed = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startOverlayForeground()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        val prefs = getSharedPreferences("alto_prefs", Context.MODE_PRIVATE)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 40
            y = 180
        }

        val frame = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(android.graphics.Color.parseColor("#EE0F172A"))
            setPadding(20, 14, 20, 14)
        }

        val dragHandle = TextView(this).apply {
            text = "ALTO"
            textSize = 11f
            setTextColor(android.graphics.Color.parseColor("#38BDF8"))
            setBackgroundColor(android.graphics.Color.parseColor("#1E293B"))
            setPadding(16, 8, 16, 8)
        }

        val input = EditText(this).apply {
            hint = "Command ALTO AI..."
            setHintTextColor(android.graphics.Color.parseColor("#94A3B8"))
            setTextColor(android.graphics.Color.WHITE)
            textSize = 14f
            width = 400
            setPadding(14, 0, 8, 0)
        }

        fun dispatchCommand(commandText: String) {
            val backendUrl = prefs.getString("alto_backend_url", GeminiApiClient.DEFAULT_BACKEND_URL)
                ?: GeminiApiClient.DEFAULT_BACKEND_URL
            val service = AltoAccessibilityService.instance

            if (commandText.isNotEmpty() && service != null) {
                if (service.tryOfflineKeywordMacro(commandText)) {
                    Toast.makeText(this@FloatingHudService, "Offline macro executed!", Toast.LENGTH_SHORT).show()
                    return
                }
                Toast.makeText(this@FloatingHudService, "ALTO thinking...", Toast.LENGTH_SHORT).show()
                val uiTree = service.captureUiTreeSummary()
                val currentPkg = service.currentAppPackage()

                GeminiApiClient.sendCommand(
                    backendBaseUrl = backendUrl,
                    userCommand = commandText,
                    currentPackage = currentPkg,
                    uiTreeSummary = uiTree,
                    onResponse = { plan ->
                        val actions = plan.getJSONArray("action_sequence")
                        val spoken = plan.optString("spoken_response", "")
                        service.executeActionSequence(actions, spoken)
                    },
                    onError = { err ->
                        mainHandler.post {
                            Toast.makeText(this@FloatingHudService, err, Toast.LENGTH_LONG).show()
                        }
                    }
                )
            } else if (service == null) {
                Toast.makeText(this@FloatingHudService, "Enable Accessibility Service first.", Toast.LENGTH_SHORT).show()
            }
        }

        val micBtn = ImageView(this).apply {
            setImageResource(android.R.drawable.ic_btn_speak_now)
            setColorFilter(android.graphics.Color.parseColor("#38BDF8"))
            setPadding(8, 0, 14, 0)
            setOnClickListener {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    Toast.makeText(this@FloatingHudService, "Grant Microphone permission in ALTO AI app.", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                if (!SpeechRecognizer.isRecognitionAvailable(this@FloatingHudService)) {
                    Toast.makeText(this@FloatingHudService, "Voice recognition unavailable on device.", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                speechRecognizer?.destroy()
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this@FloatingHudService).apply {
                    setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {
                            Toast.makeText(this@FloatingHudService, "Listening...", Toast.LENGTH_SHORT).show()
                        }
                        override fun onBeginningOfSpeech() {}
                        override fun onRmsChanged(rmsdB: Float) {}
                        override fun onBufferReceived(buffer: ByteArray?) {}
                        override fun onEndOfSpeech() {}
                        override fun onError(error: Int) {
                            Toast.makeText(this@FloatingHudService, "Mic error ($error). Try typing.", Toast.LENGTH_SHORT).show()
                        }
                        override fun onResults(results: Bundle?) {
                            val spokenList = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            val recognized = spokenList?.firstOrNull()?.trim() ?: ""
                            if (recognized.isNotEmpty()) {
                                input.setText(recognized)
                                dispatchCommand(recognized)
                                input.text.clear()
                            }
                        }
                        override fun onPartialResults(partialResults: Bundle?) {}
                        override fun onEvent(eventType: Int, params: Bundle?) {}
                    })
                }
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN")
                }
                speechRecognizer?.startListening(intent)
            }
        }

        val actionBtn = ImageView(this).apply {
            setImageResource(android.R.drawable.ic_menu_send)
            setColorFilter(android.graphics.Color.parseColor("#3B82F6"))
            setPadding(0, 0, 14, 0)
            setOnClickListener {
                val command = input.text.toString().trim()
                if (command.isNotEmpty()) {
                    dispatchCommand(command)
                    input.text.clear()
                }
            }
        }

        val closeBtn = TextView(this).apply {
            text = "✕"
            textSize = 14f
            setTextColor(android.graphics.Color.parseColor("#94A3B8"))
            setPadding(12, 4, 8, 4)
            setOnClickListener { stopSelf() }
        }

        var initialX = 0
        var initialY = 0
        var initialTouchX = 0f
        var initialTouchY = 0f
        dragHandle.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = params.x
                    initialY = params.y
                    initialTouchX = event.rawX
                    initialTouchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = initialX + (event.rawX - initialTouchX).toInt()
                    params.y = initialY + (event.rawY - initialTouchY).toInt()
                    windowManager.updateViewLayout(floatingView, params)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    val movedX = abs(event.rawX - initialTouchX)
                    val movedY = abs(event.rawY - initialTouchY)
                    if (movedX < 10 && movedY < 10) {
                        isCollapsed = !isCollapsed
                        val visibility = if (isCollapsed) View.GONE else View.VISIBLE
                        input.visibility = visibility
                        micBtn.visibility = visibility
                        actionBtn.visibility = visibility
                        closeBtn.visibility = visibility
                        dragHandle.text = if (isCollapsed) "ALTO +" else "ALTO"
                    }
                    true
                }
                else -> false
            }
        }

        frame.addView(dragHandle)
        frame.addView(input)
        frame.addView(micBtn)
        frame.addView(actionBtn)
        frame.addView(closeBtn)
        floatingView = frame

        windowManager.addView(floatingView, params)
    }

    private fun startOverlayForeground() {
        val channelId = "alto_hud_channel"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                channelId,
                "ALTO AI HUD",
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
            val notification = Notification.Builder(this, channelId)
                .setContentTitle("ALTO AI Active")
                .setContentText("Floating neural operator HUD ready")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .build()
            startForeground(101, notification)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        speechRecognizer?.destroy()
        if (floatingView != null) windowManager.removeView(floatingView)
    }
}
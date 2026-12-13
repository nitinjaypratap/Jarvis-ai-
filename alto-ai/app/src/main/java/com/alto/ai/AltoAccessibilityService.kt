package com.alto.ai

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.speech.tts.TextToSpeech
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

class AltoAccessibilityService : AccessibilityService() {

    companion object {
        var instance: AltoAccessibilityService? = null
    }

    private var tts: TextToSpeech? = null
    private var latestPackage: String = "com.alto.ai"

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        tts = TextToSpeech(applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.getDefault()
            }
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        event?.packageName?.toString()?.let { pkg ->
            if (pkg != packageName) {
                latestPackage = pkg
            }
        }
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        super.onDestroy()
        tts?.shutdown()
        instance = null
    }

    fun currentAppPackage(): String {
        return rootInActiveWindow?.packageName?.toString() ?: latestPackage
    }

    fun captureUiTreeSummary(maxNodes: Int = 35): JSONArray {
        val summary = JSONArray()
        val root = rootInActiveWindow ?: return summary
        collectNodes(root, summary, maxNodes)
        return summary
    }

    private fun collectNodes(node: AccessibilityNodeInfo?, out: JSONArray, maxNodes: Int) {
        if (node == null || out.length() >= maxNodes) return
        val rect = Rect()
        node.getBoundsInScreen(rect)

        val text = node.text?.toString()?.takeIf { it.isNotBlank() }
        val desc = node.contentDescription?.toString()?.takeIf { it.isNotBlank() }
        val viewId = node.viewIdResourceName

        if ((node.isClickable || node.isEditable || text != null || desc != null) && rect.width() > 0 && rect.height() > 0) {
            out.put(JSONObject().apply {
                put("id", viewId ?: "node_${out.length()}")
                put("text", text ?: JSONObject.NULL)
                put("content_desc", desc ?: JSONObject.NULL)
                put("class", node.className?.toString() ?: "android.view.View")
                put("bounds", JSONObject().apply {
                    put("left", rect.left)
                    put("top", rect.top)
                    put("right", rect.right)
                    put("bottom", rect.bottom)
                })
                put("center", JSONObject().apply {
                    put("x", (rect.left + rect.right) / 2)
                    put("y", (rect.top + rect.bottom) / 2)
                })
                put("clickable", node.isClickable)
                put("editable", node.isEditable)
            })
        }

        for (i in 0 until node.childCount) {
            if (out.length() >= maxNodes) break
            collectNodes(node.getChild(i), out, maxNodes)
        }
    }

    fun executeActionSequence(actionSequence: JSONArray, spokenResponse: String? = null) {
        if (!spokenResponse.isNullOrBlank()) {
            tts?.speak(spokenResponse, TextToSpeech.QUEUE_FLUSH, null, "alto_hud")
        }

        Thread {
            val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
            val wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AltoAI::ActionWakeLock")
            wakeLock.acquire(15_000L)
            try {
                for (i in 0 until actionSequence.length()) {
                    val actionObj = actionSequence.getJSONObject(i)
                    val actionType = actionObj.getString("action")
                    val delayMs = actionObj.optLong("delay_after_ms", 180)

                    when (actionType) {
                        "TAP", "TAP_COORDINATE", "TAP_NODE" -> {
                            val nodeId = actionObj.optString("target_node_id")
                            val nodeText = actionObj.optString("target_node_text")
                            var handled = if (nodeId.isNotEmpty() && nodeId != "null") clickNodeById(nodeId) else false
                            if (!handled && nodeText.isNotEmpty() && nodeText != "null") {
                                handled = clickNodeByTextOrDesc(nodeText)
                            }
                            if (!handled && actionObj.has("coordinates") && !actionObj.isNull("coordinates")) {
                                val coords = actionObj.getJSONObject("coordinates")
                                dispatchTapGesture(coords.getInt("x").toFloat(), coords.getInt("y").toFloat(), 50)
                            }
                        }
                        "DOUBLE_TAP" -> {
                            val coords = actionObj.getJSONObject("coordinates")
                            val x = coords.getInt("x").toFloat()
                            val y = coords.getInt("y").toFloat()
                            dispatchTapGesture(x, y, 45)
                            Thread.sleep(75)
                            dispatchTapGesture(x, y, 45)
                        }
                        "LONG_PRESS" -> {
                            val coords = actionObj.getJSONObject("coordinates")
                            dispatchTapGesture(coords.getInt("x").toFloat(), coords.getInt("y").toFloat(), 800)
                        }
                        "SWIPE", "SWIPE_GESTURE" -> {
                            val swipe = actionObj.getJSONObject("swipe_path")
                            if (swipe.has("start") && swipe.has("end")) {
                                val start = swipe.getJSONObject("start")
                                val end = swipe.getJSONObject("end")
                                dispatchSwipeGesture(
                                    start.getInt("x").toFloat(),
                                    start.getInt("y").toFloat(),
                                    end.getInt("x").toFloat(),
                                    end.getInt("y").toFloat(),
                                    swipe.optLong("duration_ms", 300)
                                )
                            } else {
                                dispatchSwipeGesture(
                                    swipe.getInt("start_x").toFloat(),
                                    swipe.getInt("start_y").toFloat(),
                                    swipe.getInt("end_x").toFloat(),
                                    swipe.getInt("end_y").toFloat(),
                                    swipe.optLong("duration_ms", 300)
                                )
                            }
                        }
                        "TYPE_TEXT", "INPUT_TEXT" -> {
                            val text = actionObj.optString("text_payload")
                            if (text.isNotEmpty() && text != "null") inputTextToFocusedNode(text)
                        }
                        "PRESS_KEY" -> {
                            val key = actionObj.optString("key_code")
                            when (key) {
                                "KEY_BACK" -> performGlobalAction(GLOBAL_ACTION_BACK)
                                "KEY_HOME" -> performGlobalAction(GLOBAL_ACTION_HOME)
                                "KEY_RECENTS" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
                                "KEY_ENTER", "66" -> triggerImeEnterOnFocusedNode()
                            }
                        }
                        "LAUNCH_APP" -> {
                            val pkg = actionObj.optString("package_name")
                            if (pkg.isNotEmpty() && pkg != "null") {
                                packageManager.getLaunchIntentForPackage(pkg)?.let { launchIntent ->
                                    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    startActivity(launchIntent)
                                }
                            }
                        }
                        "GLOBAL_ACTION" -> {
                            when (actionObj.optString("global_action")) {
                                "GLOBAL_BACK", "GLOBAL_ACTION_BACK" -> performGlobalAction(GLOBAL_ACTION_BACK)
                                "GLOBAL_HOME", "GLOBAL_ACTION_HOME" -> performGlobalAction(GLOBAL_ACTION_HOME)
                                "GLOBAL_RECENTS", "GLOBAL_ACTION_RECENTS" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
                                "GLOBAL_NOTIFICATIONS", "GLOBAL_ACTION_NOTIFICATIONS" -> performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)
                                "GLOBAL_QUICK_SETTINGS" -> performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS)
                                "GLOBAL_TAKE_SCREENSHOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                                    performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT)
                                }
                                "GLOBAL_LOCK_SCREEN" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                                    performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
                                }
                            }
                        }
                        "CALL_PREDEFINED", "EXECUTE_PREDEFINED_MACRO" -> {
                            val predefinedId = actionObj.optInt("predefined_id", -1)
                            val args = actionObj.optJSONObject("predefined_args") ?: JSONObject()
                            if (predefinedId > 0) executePredefinedMacro(predefinedId, args)
                        }
                        "WAIT_FOR_NODE" -> {
                            val nodeId = actionObj.optString("target_node_id")
                            val nodeText = actionObj.optString("target_node_text")
                            val deadline = System.currentTimeMillis() + delayMs.coerceAtLeast(1500L)
                            while (System.currentTimeMillis() < deadline) {
                                if (nodeExists(nodeId, nodeText)) break
                                Thread.sleep(100)
                            }
                        }
                        "SPEAK" -> {
                            val msg = actionObj.optString("text_payload")
                            if (msg.isNotEmpty() && msg != "null") {
                                tts?.speak(msg, TextToSpeech.QUEUE_ADD, null, "alto_step")
                            }
                        }
                        "WAIT" -> { /* Uses delay_after_ms below */ }
                    }
                    Thread.sleep(delayMs)
                }
            } finally {
                if (wakeLock.isHeld) wakeLock.release()
            }
        }.start()
    }

    private fun dispatchTapGesture(x: Float, y: Float, durationMs: Long) {
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0, durationMs)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        dispatchGesture(gesture, null, null)
    }

    private fun dispatchSwipeGesture(startX: Float, startY: Float, endX: Float, endY: Float, duration: Long) {
        val path = Path().apply {
            moveTo(startX, startY)
            lineTo(endX, endY)
        }
        val stroke = GestureDescription.StrokeDescription(path, 0, duration)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        dispatchGesture(gesture, null, null)
    }

    private fun clickSelfOrParent(node: AccessibilityNodeInfo?): Boolean {
        var curr = node
        var depth = 0
        while (curr != null && depth < 4) {
            if (curr.isClickable) {
                curr.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                return true
            }
            curr = curr.parent
            depth++
        }
        return false
    }

    private fun clickNodeById(viewId: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val nodes = root.findAccessibilityNodeInfosByViewId(viewId)
        if (!nodes.isNullOrEmpty()) {
            for (node in nodes) {
                if (clickSelfOrParent(node)) return true
            }
        }
        return false
    }

    private fun clickNodeByTextOrDesc(query: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val byText = root.findAccessibilityNodeInfosByText(query)
        if (!byText.isNullOrEmpty()) {
            for (node in byText) {
                if (clickSelfOrParent(node)) return true
            }
        }
        val match = findNodeByContentDesc(root, query)
        return if (match != null) clickSelfOrParent(match) else false
    }

    private fun findNodeByContentDesc(node: AccessibilityNodeInfo?, query: String): AccessibilityNodeInfo? {
        if (node == null) return null
        val desc = node.contentDescription?.toString()
        if (!desc.isNullOrBlank() && desc.contains(query, ignoreCase = true)) {
            return node
        }
        for (i in 0 until node.childCount) {
            val found = findNodeByContentDesc(node.getChild(i), query)
            if (found != null) return found
        }
        return null
    }

    private fun nodeExists(viewId: String, query: String): Boolean {
        val root = rootInActiveWindow ?: return false
        if (viewId.isNotEmpty() && viewId != "null") {
            val byId = root.findAccessibilityNodeInfosByViewId(viewId)
            if (!byId.isNullOrEmpty()) return true
        }
        if (query.isNotEmpty() && query != "null") {
            val byText = root.findAccessibilityNodeInfosByText(query)
            if (!byText.isNullOrEmpty()) return true
            if (findNodeByContentDesc(root, query) != null) return true
        }
        return false
    }

    private fun triggerImeEnterOnFocusedNode() {
        val root = rootInActiveWindow ?: return
        val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            focused.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
        }
    }

    private fun inputTextToFocusedNode(text: String) {
        val root = rootInActiveWindow ?: return
        val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if (focused != null) {
            val arguments = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
            }
            focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, arguments)
        }
    }

    private fun executePredefinedMacro(id: Int, args: JSONObject) {
        when (id) {
            103 -> {
                val count = args.optInt("repeat_count", 1)
                for (k in 0 until count) {
                    dispatchTapGesture(800f, 500f, 45)
                    Thread.sleep(60)
                    dispatchTapGesture(800f, 500f, 45)
                    Thread.sleep(200)
                }
            }
            104 -> {
                val count = args.optInt("repeat_count", 1)
                for (k in 0 until count) {
                    dispatchTapGesture(280f, 500f, 45)
                    Thread.sleep(60)
                    dispatchTapGesture(280f, 500f, 45)
                    Thread.sleep(200)
                }
            }
            105 -> dispatchSwipeGesture(540f, 1800f, 540f, 400f, 250)
            106 -> dispatchSwipeGesture(540f, 400f, 540f, 1800f, 250)
            209 -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT)
            }
            281 -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
            }
            601 -> {
                // Free Fire Sit-Up Gloo Wall: Crouch -> Select Gloo -> Plant -> Stand
                dispatchTapGesture(835f, 1855f, 35)
                Thread.sleep(30)
                dispatchTapGesture(150f, 1570f, 35)
                Thread.sleep(30)
                dispatchTapGesture(920f, 1560f, 35)
                Thread.sleep(40)
                dispatchTapGesture(835f, 1855f, 35)
            }
            602 -> {
                val dragPx = args.optInt("drag_intensity_px", 450).toFloat()
                dispatchSwipeGesture(920f, 1560f, 920f, (1560f - dragPx).coerceAtLeast(150f), 120L)
            }
            702 -> dispatchSwipeGesture(540f, 1850f, 540f, 350f, 220)
            703 -> {
                dispatchTapGesture(540f, 1180f, 40)
                Thread.sleep(70)
                dispatchTapGesture(540f, 1180f, 40)
            }
        }
    }

    fun tryOfflineKeywordMacro(command: String): Boolean {
        val normalized = command.trim().lowercase()
        val macroId: Int? = when {
            normalized.contains("gloo") -> 601
            normalized.contains("headshot") || normalized.contains("one-tap") -> 602
            normalized.contains("next short") || normalized.contains("agla short") -> 105
            normalized.contains("next reel") || normalized.contains("agla reel") -> 702
            normalized.contains("screenshot") -> 209
            normalized.contains("lock") && (normalized.contains("phone") || normalized.contains("screen")) -> 281
            else -> null
        }
        if (macroId != null) {
            Thread {
                executePredefinedMacro(macroId, JSONObject())
            }.start()
            tts?.speak("Executed offline macro $macroId.", TextToSpeech.QUEUE_FLUSH, null, "alto_offline")
            return true
        }
        if (normalized == "go home" || normalized == "home screen") {
            performGlobalAction(GLOBAL_ACTION_HOME)
            return true
        }
        if (normalized == "go back" || normalized == "peeche jao") {
            performGlobalAction(GLOBAL_ACTION_BACK)
            return true
        }
        return false
    }
}
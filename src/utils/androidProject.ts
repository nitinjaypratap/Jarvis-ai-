export interface AndroidProjectFile {
  path: string;
  label: string;
  language: 'kotlin' | 'toml' | 'xml' | 'yaml';
  category: 'Gradle' | 'Manifest & Res' | 'Kotlin Source' | 'GitHub CI';
  description: string;
  content: string;
}

export function buildAndroidProjectFiles(backendBaseUrl: string): AndroidProjectFile[] {
  const normalizedUrl = (backendBaseUrl || 'https://your-alto-studio-url.run.app')
    .trim()
    .replace(/\/+$/, '');

  return [
    {
      path: 'build.gradle.kts',
      label: 'build.gradle.kts',
      language: 'kotlin',
      category: 'Gradle',
      description: 'Root Gradle build configuration declaring Android Application and Kotlin plugins.',
      content: `plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
}`,
    },
    {
      path: 'settings.gradle.kts',
      label: 'settings.gradle.kts',
      language: 'kotlin',
      category: 'Gradle',
      description: 'Gradle repository management and root project module declaration.',
      content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "AltoAI"
include(":app")`,
    },
    {
      path: 'gradle.properties',
      label: 'gradle.properties',
      language: 'toml',
      category: 'Gradle',
      description: 'Enables AndroidX (required by Jetpack Compose & Core KTX) and configures Gradle JVM memory.',
      content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
kotlin.code.style=official`,
    },
    {
      path: 'gradle/libs.versions.toml',
      label: 'libs.versions.toml',
      language: 'toml',
      category: 'Gradle',
      description: 'Gradle Version Catalog for AGP 8.2.2, Kotlin 1.9.22, Compose BOM, and OkHttp.',
      content: `[versions]
agp = "8.2.2"
kotlin = "1.9.22"
coreKtx = "1.12.0"
lifecycleRuntimeKtx = "2.7.0"
activityCompose = "1.8.2"
composeBom = "2024.02.01"
okhttp = "4.12.0"

[libraries]
androidx-core-ktx = { group = "androidx.core", name = "core-ktx", version.ref = "coreKtx" }
androidx-lifecycle-runtime-ktx = { group = "androidx.lifecycle", name = "lifecycle-runtime-ktx", version.ref = "lifecycleRuntimeKtx" }
androidx-activity-compose = { group = "androidx.activity", name = "activity-compose", version.ref = "activityCompose" }
androidx-compose-bom = { group = "androidx.compose", name = "compose-bom", version.ref = "composeBom" }
androidx-ui = { group = "androidx.compose.ui", name = "ui" }
androidx-ui-graphics = { group = "androidx.compose.ui", name = "ui-graphics" }
androidx-ui-tooling-preview = { group = "androidx.compose.ui", name = "ui-tooling-preview" }
androidx-material3 = { group = "androidx.compose.material3", name = "material3" }
okhttp = { group = "com.squareup.okhttp3", name = "okhttp", version.ref = "okhttp" }

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }`,
    },
    {
      path: 'app/build.gradle.kts',
      label: 'app/build.gradle.kts',
      language: 'kotlin',
      category: 'Gradle',
      description: 'App module config targeting Android 14 (SDK 34), Jetpack Compose, and OkHttp.',
      content: `plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.alto.ai"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.alto.ai"
        minSdk = 28
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
    }
    composeOptions {
        kotlinCompilerExtensionVersion = "1.5.8"
    }
    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.okhttp)
}`,
    },
    {
      path: 'app/proguard-rules.pro',
      label: 'proguard-rules.pro',
      language: 'toml',
      category: 'Gradle',
      description: 'ProGuard keep rules placeholder referenced by app/build.gradle.kts.',
      content: `# Keep rules for ALTO AI Android Client
-keepattributes *Annotation*
-dontwarn okhttp3.**`,
    },
    {
      path: 'app/src/main/AndroidManifest.xml',
      label: 'AndroidManifest.xml',
      language: 'xml',
      category: 'Manifest & Res',
      description: 'Declares overlay, foreground service, and AccessibilityService bindings.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />

    <application
        android:allowBackup="true"
        android:label="Alto AI"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.Material.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".AltoAccessibilityService"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>

        <service
            android:name=".FloatingHudService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Floating accessibility operator HUD" />
        </service>

    </application>
</manifest>`,
    },
    {
      path: 'app/src/main/res/xml/accessibility_service_config.xml',
      label: 'accessibility_service_config.xml',
      language: 'xml',
      category: 'Manifest & Res',
      description: 'Configures window content retrieval, view ID reporting, and gesture dispatch.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/accessibility_description"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged|typeViewClicked"
    android:accessibilityFlags="flagDefault|flagRetrieveInteractiveWindows|flagReportViewIds"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:notificationTimeout="50"
    android:canRetrieveWindowContent="true"
    android:canPerformGestures="true" />`,
    },
    {
      path: 'app/src/main/res/values/strings.xml',
      label: 'strings.xml',
      language: 'xml',
      category: 'Manifest & Res',
      description: 'Required Android string resources referenced by accessibility_service_config.xml.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">Alto AI</string>
    <string name="accessibility_description">ALTO AI Autonomous Live Terminal Operator reads active UI trees and dispatches touch gestures on Vivo T3x 5G.</string>
</resources>`,
    },
    {
      path: 'app/src/main/java/com/alto/ai/AltoAccessibilityService.kt',
      label: 'AltoAccessibilityService.kt',
      language: 'kotlin',
      category: 'Kotlin Source',
      description: 'Captures live 1080×2408 UI trees, runs 3-tier Accessibility search (ID -> Text/Desc -> Coordinates), and executes Slots 1–10.',
      content: `package com.alto.ai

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
                put("id", viewId ?: "node_\${out.length()}")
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
}`,
    },
    {
      path: 'app/src/main/java/com/alto/ai/GeminiApiClient.kt',
      label: 'GeminiApiClient.kt',
      language: 'kotlin',
      category: 'Kotlin Source',
      description: 'Streams live UI tree & context payloads to ALTO AI Studio (/api/alto/reason).',
      content: `package com.alto.ai

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

object GeminiApiClient {

    const val DEFAULT_BACKEND_URL = "${normalizedUrl}"

    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(35, TimeUnit.SECONDS)
        .build()

    fun sendCommand(
        backendBaseUrl: String,
        userCommand: String,
        currentPackage: String,
        uiTreeSummary: JSONArray,
        onResponse: (JSONObject) -> Unit,
        onError: (String) -> Unit
    ) {
        val cleanBase = backendBaseUrl.trim().trimEnd('/')
        val payload = JSONObject().apply {
            put("user_command", userCommand)
            put("current_app_package", currentPackage)
            put("focused_activity", "android.app.Activity")
            put("ui_tree_summary", uiTreeSummary)
            put("device_context", JSONObject().apply {
                put("battery_pct", 85)
                put("is_charging", false)
                put("network", "5G_WIFI")
                put("time", "Live")
            })
            put("execution_history", JSONArray())
        }

        val requestBody = payload.toString().toRequestBody("application/json".toMediaType())
        val request = Request.Builder()
            .url("$cleanBase/api/alto/reason")
            .post(requestBody)
            .build()

        Thread {
            try {
                client.newCall(request).execute().use { response ->
                    val responseData = response.body?.string() ?: ""
                    if (response.isSuccessful) {
                        val root = JSONObject(responseData)
                        val plan = root.getJSONObject("plan")
                        onResponse(plan)
                    } else {
                        onError("Server Error (\${response.code}): $responseData")
                    }
                }
            } catch (e: Exception) {
                onError("Network failure: \${e.message}")
            }
        }.start()
    }

    fun checkHealth(
        backendBaseUrl: String,
        onResult: (Boolean, String) -> Unit
    ) {
        val cleanBase = backendBaseUrl.trim().trimEnd('/')
        if (cleanBase.isEmpty()) {
            onResult(false, "Enter a valid server URL first.")
            return
        }
        val request = Request.Builder()
            .url("$cleanBase/api/health")
            .get()
            .build()

        Thread {
            try {
                client.newCall(request).execute().use { response ->
                    if (response.isSuccessful) {
                        onResult(true, "Connected (HTTP \${response.code})")
                    } else {
                        onResult(false, "Server returned HTTP \${response.code}")
                    }
                }
            } catch (e: Exception) {
                onResult(false, "Unreachable: \${e.message}")
            }
        }.start()
    }
}`,
    },
    {
      path: 'app/src/main/java/com/alto/ai/MainActivity.kt',
      label: 'MainActivity.kt',
      language: 'kotlin',
      category: 'Kotlin Source',
      description: 'Jetpack Compose setup console for backend endpoint, Accessibility toggle, Vivo battery exemption, and HUD launch.',
      content: `package com.alto.ai

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = getSharedPreferences("alto_prefs", Context.MODE_PRIVATE)
        val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager

        setContent {
            var backendUrl by remember {
                mutableStateOf(
                    prefs.getString("alto_backend_url", GeminiApiClient.DEFAULT_BACKEND_URL)
                        ?: GeminiApiClient.DEFAULT_BACKEND_URL
                )
            }
            var isServiceActive by remember {
                mutableStateOf(AltoAccessibilityService.instance != null)
            }
            var isBatteryExempt by remember {
                mutableStateOf(powerManager.isIgnoringBatteryOptimizations(packageName))
            }
            var isMicGranted by remember {
                mutableStateOf(
                    checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                )
            }
            var serverStatusText by remember { mutableStateOf<String?>(null) }

            val micPermissionLauncher = rememberLauncherForActivityResult(
                ActivityResultContracts.RequestPermission()
            ) { granted ->
                isMicGranted = granted
            }

            val lifecycleOwner = LocalLifecycleOwner.current
            DisposableEffect(lifecycleOwner) {
                val observer = LifecycleEventObserver { _, event ->
                    if (event == Lifecycle.Event.ON_RESUME) {
                        isServiceActive = AltoAccessibilityService.instance != null
                        isBatteryExempt = powerManager.isIgnoringBatteryOptimizations(packageName)
                        isMicGranted = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    }
                }
                lifecycleOwner.lifecycle.addObserver(observer)
                onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
            }

            Surface(
                modifier = Modifier.fillMaxSize(),
                color = Color(0xFFF8FAFC)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Text(
                        text = "ALTO AI",
                        fontSize = 32.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF0F172A)
                    )
                    Text(
                        text = "Autonomous Vivo T3x 5G Action Agent",
                        fontSize = 14.sp,
                        color = Color(0xFF475569),
                        modifier = Modifier.padding(bottom = 24.dp)
                    )

                    OutlinedTextField(
                        value = backendUrl,
                        onValueChange = {
                            backendUrl = it
                            prefs.edit().putString("alto_backend_url", it).apply()
                        },
                        label = { Text("ALTO AI Studio Server URL") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )

                    Spacer(modifier = Modifier.height(10.dp))

                    OutlinedButton(
                        onClick = {
                            serverStatusText = "Checking server health..."
                            GeminiApiClient.checkHealth(backendUrl) { ok, msg ->
                                runOnUiThread {
                                    serverStatusText = if (ok) "Ready: $msg" else "Error: $msg"
                                }
                            }
                        },
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().height(46.dp)
                    ) {
                        Text(
                            text = "Test Server Connection",
                            fontWeight = FontWeight.Medium
                        )
                    }

                    if (serverStatusText != null) {
                        Text(
                            text = serverStatusText ?: "",
                            fontSize = 12.sp,
                            color = if (serverStatusText?.startsWith("Ready") == true) Color(0xFF059669) else Color(0xFFDC2626),
                            modifier = Modifier.padding(top = 6.dp)
                        )
                    }

                    Spacer(modifier = Modifier.height(16.dp))

                    Button(
                        onClick = {
                            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (isServiceActive) Color(0xFF059669) else Color(0xFF2563EB)
                        ),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().height(52.dp)
                    ) {
                        Text(
                            text = if (isServiceActive) "Accessibility Service Active" else "Enable Accessibility Service",
                            color = Color.White,
                            fontWeight = FontWeight.SemiBold
                        )
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    Button(
                        onClick = {
                            if (!isBatteryExempt) {
                                val intent = Intent(
                                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                                    Uri.parse("package:$packageName")
                                )
                                startActivity(intent)
                            }
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (isBatteryExempt) Color(0xFF059669) else Color(0xFFD97706)
                        ),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().height(52.dp)
                    ) {
                        Text(
                            text = if (isBatteryExempt) "Battery Unrestricted (Vivo Safe)" else "Allow Background Persistence",
                            color = Color.White,
                            fontWeight = FontWeight.SemiBold
                        )
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    Button(
                        onClick = {
                            if (!isMicGranted) {
                                micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                            }
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (isMicGranted) Color(0xFF059669) else Color(0xFF7C3AED)
                        ),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().height(52.dp)
                    ) {
                        Text(
                            text = if (isMicGranted) "Microphone Permission Granted" else "Grant Microphone Permission",
                            color = Color.White,
                            fontWeight = FontWeight.SemiBold
                        )
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    Button(
                        onClick = {
                            if (!Settings.canDrawOverlays(this@MainActivity)) {
                                val intent = Intent(
                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:$packageName")
                                )
                                startActivity(intent)
                            } else {
                                val serviceIntent = Intent(this@MainActivity, FloatingHudService::class.java)
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                    startForegroundService(serviceIntent)
                                } else {
                                    startService(serviceIntent)
                                }
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF0F172A)),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().height(52.dp)
                    ) {
                        Text(
                            text = "Launch Floating HUD",
                            color = Color.White,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }
    }
}`,
    },
    {
      path: 'app/src/main/java/com/alto/ai/FloatingHudService.kt',
      label: 'FloatingHudService.kt',
      language: 'kotlin',
      category: 'Kotlin Source',
      description: 'Draggable, collapsible floating overlay bar with Voice Mic, offline 0ms fast-path, close button, and Grok TTS execution.',
      content: `package com.alto.ai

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
}`,
    },
    {
      path: '.github/workflows/build_apk.yml',
      label: 'build_apk.yml',
      language: 'yaml',
      category: 'GitHub CI',
      description: 'GitHub Actions CI workflow (place at repo root .github/workflows/build_apk.yml); auto-detects . or alto-ai/ and uploads Alto-AI-Debug-APK.',
      content: `name: Build Alto AI APK

on:
  push:
    branches: [ "main", "master" ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout Repository
        uses: actions/checkout@v6

      - name: Set up Java 17
        uses: actions/setup-java@v5
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Setup Gradle 8.5
        uses: gradle/actions/setup-gradle@v6
        with:
          gradle-version: '8.5'

      - name: Accept Android SDK Licenses
        run: |
          SDK_MANAGER=$(find "\${ANDROID_HOME:-/usr/local/lib/android/sdk}" -name sdkmanager -type f 2>/dev/null | head -n 1 || true)
          if [ -n "\$SDK_MANAGER" ]; then
            yes | "\$SDK_MANAGER" --licenses >/dev/null 2>&1 || true
          fi

      - name: Detect Project Root & Assemble Debug APK
        run: |
          if [ -f "settings.gradle.kts" ] || [ -f "settings.gradle" ]; then
            PROJECT_DIR="."
          elif [ -f "alto-ai/settings.gradle.kts" ] || [ -f "alto-ai/settings.gradle" ]; then
            PROJECT_DIR="alto-ai"
          else
            echo "::error::Could not find settings.gradle.kts in repository root or alto-ai/ subdirectory."
            exit 1
          fi

          echo "Building Android project in: \$PROJECT_DIR"
          cd "\$PROJECT_DIR"

          if [ ! -f "gradle.properties" ]; then
            printf "org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8\\nandroid.useAndroidX=true\\nandroid.nonTransitiveRClass=true\\n" > gradle.properties
          fi

          if [ -f "./gradlew" ]; then
            chmod +x ./gradlew
            ./gradlew assembleDebug --no-daemon --stacktrace
          else
            gradle assembleDebug --no-daemon --stacktrace
          fi

      - name: Upload APK Artifact
        uses: actions/upload-artifact@v6
        with:
          name: Alto-AI-Debug-APK
          path: "**/app/build/outputs/apk/debug/app-debug.apk"
          if-no-files-found: error`,
    },
  ];
}

export function buildTermuxSetupScript(files: AndroidProjectFile[]): string {
  const lines: string[] = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    'mkdir -p alto-ai',
    'cd alto-ai',
    '',
  ];

  for (const file of files) {
    const dir = file.path.includes('/')
      ? file.path.slice(0, file.path.lastIndexOf('/'))
      : '';
    if (dir) {
      lines.push(`mkdir -p "${dir}"`);
    }
    lines.push(`cat <<'ALTO_EOF' > "${file.path}"`);
    lines.push(file.content);
    lines.push('ALTO_EOF');
    lines.push('');
  }

  lines.push('echo "ALTO AI Android Studio project created in $(pwd)"');
  return lines.join('\n');
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildAndroidProjectZip(files: AndroidProjectFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const entryName = encoder.encode(`alto-ai/${file.path}`);
    const data = encoder.encode(file.content);
    const checksum = crc32(data);

    const localHeader = new Uint8Array(30 + entryName.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true); // Local file header signature
    localView.setUint16(4, 20, true); // Version needed
    localView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    localView.setUint16(8, 0, true); // Method: STORE (uncompressed)
    localView.setUint16(10, 0, true); // Mod time
    localView.setUint16(12, 0x5421, true); // Mod date
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, entryName.length, true);
    localView.setUint16(28, 0, true); // Extra field length
    localHeader.set(entryName, 30);

    const centralHeader = new Uint8Array(46 + entryName.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true); // Central directory signature
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true); // Method: STORE
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x5421, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, entryName.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    centralHeader.set(entryName, 46);

    localParts.push(localHeader, data);
    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true); // End of central directory
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, files.length, true);
  eocdView.setUint16(10, files.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  archive.set(eocd, cursor);
  return archive;
}


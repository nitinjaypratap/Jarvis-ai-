package com.alto.ai

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

object GeminiApiClient {

    const val DEFAULT_BACKEND_URL = "https://ais-dev-szgw2pzmcfbgurtdzg7si4-897009698086.asia-southeast1.run.app"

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
                        onError("Server Error (${response.code}): $responseData")
                    }
                }
            } catch (e: Exception) {
                onError("Network failure: ${e.message}")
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
                        onResult(true, "Connected (HTTP ${response.code})")
                    } else {
                        onResult(false, "Server returned HTTP ${response.code}")
                    }
                }
            } catch (e: Exception) {
                onResult(false, "Unreachable: ${e.message}")
            }
        }.start()
    }
}
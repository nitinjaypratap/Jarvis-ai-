package com.jarvis.operator.phased

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log

/**
 * PHASE D — Component 3: Subtle Stark Haptics.
 *
 * Uses VibrationEffect.createOneShot(15, 40) on API 26+ inside try/catch.
 * Requires android.permission.VIBRATE in AndroidManifest.xml.
 */
object JarvisHaptics {

    const val TAG = "JARVIS_PHASE_D"
    private const val PULSE_MS = 15L
    private const val PULSE_AMPLITUDE = 40

    @JvmStatic
    fun pulseConfirmOrDispatch(context: Context?) {
        if (context == null) return
        try {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                vm?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }

            if (vibrator == null || !vibrator.hasVibrator()) return

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(PULSE_MS, PULSE_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                vibrator.vibrate(PULSE_MS)
            }
            Log.d(TAG, "Haptic pulse fired (${PULSE_MS}ms @ amp $PULSE_AMPLITUDE)")
        } catch (e: Exception) {
            Log.w(TAG, "Haptic pulse skipped safely: ${e.message}")
        }
    }
}

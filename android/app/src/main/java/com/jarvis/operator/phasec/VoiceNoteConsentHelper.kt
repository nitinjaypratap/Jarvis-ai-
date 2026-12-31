package com.jarvis.operator.phasec

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import java.util.Locale

/**
 * PHASE C — Component 6: Voice Note Consent Helper.
 *
 * STRICT RULE:
 * - NEVER auto-record WhatsApp voice notes via microphone.
 * - Option (a): Prefer Accessibility-exposed WhatsApp transcription text if available.
 * - Option (b): Show explicit consent banner; ONLY after Boss taps "TRANSCRIBE"
 *   does this start on-device SpeechRecognizer while the note plays aloud.
 * - Always labels output source as "TRANSCRIBED (user-assisted)".
 */
class VoiceNoteConsentHelper(
    private val context: Context
) {
    companion object {
        const val TAG = "JARVIS_PHASE_C"
        const val SOURCE_LABEL = "TRANSCRIBED (user-assisted)"
    }

    private var recognizer: SpeechRecognizer? = null

    /**
     * Checks whether on-device SpeechRecognizer is available before offering consent flow.
     */
    fun isRecognitionAvailable(): Boolean {
        return try {
            SpeechRecognizer.isRecognitionAvailable(context)
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Must ONLY be called directly from an explicit user tap on the consent banner button.
     */
    fun startUserConsentedTranscription(
        languageTag: String = "en-IN",
        onStatus: (String) -> Unit,
        onResult: (transcript: String, sourceLabel: String) -> Unit,
        onError: (String) -> Unit
    ) {
        if (!isRecognitionAvailable()) {
            onError("On-device SpeechRecognizer is unavailable on this device.")
            return
        }

        stop()

        try {
            val sr = SpeechRecognizer.createSpeechRecognizer(context)
            recognizer = sr
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    Log.i(TAG, "User-consented SpeechRecognizer ready.")
                    onStatus("Listening while voice note plays…")
                }

                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {
                    onStatus("Processing speech…")
                }

                override fun onError(error: Int) {
                    val msg = when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH -> "No clear speech heard. Turn speaker volume up and retry."
                        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Listening timed out. Play the voice note right after tapping TRANSCRIBE."
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission denied. Grant RECORD_AUDIO in settings."
                        else -> "Speech recognition error code $error."
                    }
                    Log.w(TAG, "VoiceNoteConsentHelper error: $msg")
                    stop()
                    onError(msg)
                }

                override fun onResults(results: Bundle?) {
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val text = matches?.firstOrNull().orEmpty().trim()
                    Log.i(TAG, "VoiceNoteConsentHelper transcribed chars=${text.length}")
                    stop()
                    if (text.isNotEmpty()) {
                        onResult(text, SOURCE_LABEL)
                    } else {
                        onError("No speech detected.")
                    }
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    if (!partial.isNullOrBlank()) {
                        onStatus("Heard: $partial")
                    }
                }

                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag.ifBlank { Locale.getDefault().toLanguageTag() })
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            }
            sr.startListening(intent)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start user-consented transcription: ${e.message}", e)
            stop()
            onError("Could not start recognizer: ${e.message ?: "unknown error"}")
        }
    }

    fun stop() {
        try {
            recognizer?.stopListening()
            recognizer?.cancel()
            recognizer?.destroy()
        } catch (_: Exception) {
            // Safe cleanup
        } finally {
            recognizer = null
        }
    }
}

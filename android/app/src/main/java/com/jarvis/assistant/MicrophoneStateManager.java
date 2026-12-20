package com.jarvis.assistant;

import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.Looper;
import android.speech.SpeechRecognizer;
import android.util.Log;

/**
 * Centralized microphone & TTS coordinator that prevents Android's
 * "Speech Recognition and Synthesis from Google cannot record now as JARVIS is recording"
 * hardware conflict. Enforces a 200ms audio HAL release delay before starting SpeechRecognizer.
 */
public final class MicrophoneStateManager {

    private static final String TAG = "JarvisMicManager";
    public static final long HAL_RELEASE_DELAY_MS = 200L;

    public enum State {
        IDLE,
        WAKE_WORD_LISTENING,
        SPEECH_RECOGNITION,
        TTS_SPEAKING
    }

    public interface ReleaseCallback {
        void onStopAndRelease();
    }

    public interface StateListener {
        void onStateChanged(State nextState);
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object lock = new Object();

    private volatile State currentState = State.IDLE;
    private volatile Runnable pendingStartRunnable;
    private volatile SpeechRecognizer activeSpeechRecognizer;
    private volatile AudioRecord activeAudioRecord;
    private volatile MediaRecorder activeMediaRecorder;
    private volatile ReleaseCallback wakeWordStopper;
    private volatile ReleaseCallback webMicReleaser;
    private volatile StateListener stateListener;

    public State getState() {
        return currentState;
    }

    public void setStateListener(StateListener listener) {
        this.stateListener = listener;
    }

    public void registerWakeWordStopper(ReleaseCallback stopper) {
        this.wakeWordStopper = stopper;
    }

    public void registerWebMicReleaser(ReleaseCallback releaser) {
        this.webMicReleaser = releaser;
    }

    public void attachSpeechRecognizer(SpeechRecognizer recognizer) {
        synchronized (lock) {
            this.activeSpeechRecognizer = recognizer;
        }
    }

    public void attachAudioRecord(AudioRecord record) {
        synchronized (lock) {
            this.activeAudioRecord = record;
        }
    }

    public void attachMediaRecorder(MediaRecorder recorder) {
        synchronized (lock) {
            this.activeMediaRecorder = recorder;
        }
    }

    /**
     * Releases any active AudioRecord, MediaRecorder, wake-word stream, WebView mic, or prior
     * SpeechRecognizer, then waits 200ms for Android's audio HAL to release the microphone
     * before running startAction on the main thread.
     */
    public void prepareForSpeechRecognition(Runnable startAction) {
        cancelPendingStart();
        boolean hadActiveCapture;
        synchronized (lock) {
            hadActiveCapture = currentState != State.IDLE
                || activeAudioRecord != null
                || activeMediaRecorder != null
                || activeSpeechRecognizer != null
                || wakeWordStopper != null
                || webMicReleaser != null;
            stopAndReleaseMicStreamsLocked();
        }
        setState(State.SPEECH_RECOGNITION);

        Runnable task = () -> {
            pendingStartRunnable = null;
            if (currentState != State.SPEECH_RECOGNITION) return;
            try {
                startAction.run();
            } catch (Throwable t) {
                Log.e(TAG, "Failed to start SpeechRecognizer after HAL release", t);
                setState(State.IDLE);
            }
        };

        if (hadActiveCapture) {
            pendingStartRunnable = task;
            mainHandler.postDelayed(task, HAL_RELEASE_DELAY_MS);
        } else {
            mainHandler.post(task);
        }
    }

    public void onTtsStarted() {
        cancelPendingStart();
        synchronized (lock) {
            stopAndReleaseMicStreamsLocked();
        }
        setState(State.TTS_SPEAKING);
    }

    public void onTtsFinished() {
        synchronized (lock) {
            if (currentState == State.TTS_SPEAKING) {
                setState(State.IDLE);
            }
        }
    }

    public void onSpeechRecognitionFinished() {
        synchronized (lock) {
            releaseSpeechRecognizerLocked();
            if (currentState == State.SPEECH_RECOGNITION) {
                setState(State.IDLE);
            }
        }
    }

    public void onWakeWordStarted() {
        if (currentState == State.TTS_SPEAKING || currentState == State.SPEECH_RECOGNITION) {
            return;
        }
        setState(State.WAKE_WORD_LISTENING);
    }

    public void releaseAll() {
        cancelPendingStart();
        synchronized (lock) {
            stopAndReleaseMicStreamsLocked();
        }
        setState(State.IDLE);
    }

    private void cancelPendingStart() {
        Runnable pending = pendingStartRunnable;
        if (pending != null) {
            mainHandler.removeCallbacks(pending);
            pendingStartRunnable = null;
        }
    }

    private void stopAndReleaseMicStreamsLocked() {
        // 1. Notify wake-word stream & WebView getUserMedia stream to release hardware mic
        if (wakeWordStopper != null) {
            try {
                wakeWordStopper.onStopAndRelease();
            } catch (Throwable ignored) {}
        }
        if (webMicReleaser != null) {
            try {
                webMicReleaser.onStopAndRelease();
            } catch (Throwable ignored) {}
        }

        // 2. Stop & release AudioRecord
        if (activeAudioRecord != null) {
            try {
                if (activeAudioRecord.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                    activeAudioRecord.stop();
                }
            } catch (Throwable ignored) {}
            try {
                activeAudioRecord.release();
            } catch (Throwable ignored) {}
            activeAudioRecord = null;
        }

        // 3. Stop & release MediaRecorder
        if (activeMediaRecorder != null) {
            try {
                activeMediaRecorder.stop();
            } catch (Throwable ignored) {}
            try {
                activeMediaRecorder.reset();
                activeMediaRecorder.release();
            } catch (Throwable ignored) {}
            activeMediaRecorder = null;
        }

        // 4. Release any previous SpeechRecognizer
        releaseSpeechRecognizerLocked();
    }

    private void releaseSpeechRecognizerLocked() {
        if (activeSpeechRecognizer != null) {
            SpeechRecognizer rec = activeSpeechRecognizer;
            activeSpeechRecognizer = null;
            mainHandler.post(() -> {
                try {
                    rec.stopListening();
                } catch (Throwable ignored) {}
                try {
                    rec.cancel();
                } catch (Throwable ignored) {}
                try {
                    rec.destroy();
                } catch (Throwable ignored) {}
            });
        }
    }

    private void setState(State next) {
        if (currentState == next) return;
        currentState = next;
        StateListener listener = stateListener;
        if (listener != null) {
            listener.onStateChanged(next);
        }
    }
}

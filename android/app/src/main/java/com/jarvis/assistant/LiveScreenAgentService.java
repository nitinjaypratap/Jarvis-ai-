package com.jarvis.assistant;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import java.util.Locale;

/**
 * Coordinates the live screen casting + voice interaction + Gemini multimodal agent +
 * Accessibility gesture executor + Floating Arc Reactor HUD end-to-end safely.
 */
public final class LiveScreenAgentService extends Service {

    private static final String TAG = "JarvisLiveScreenAgent";
    private static final String CHANNEL_ID = "jarvis_live_screen_agent";
    private static final int NOTIFICATION_ID = 4219;

    public static final String ACTION_START = "com.jarvis.assistant.ACTION_LIVE_AGENT_START";
    public static final String ACTION_STOP = "com.jarvis.assistant.ACTION_LIVE_AGENT_STOP";
    public static final String ACTION_VOICE_TRIGGER = "com.jarvis.assistant.ACTION_LIVE_AGENT_VOICE";
    public static final String EXTRA_RESULT_CODE = "result_code";
    public static final String EXTRA_RESULT_DATA = "result_data";

    private static volatile MicrophoneStateManager sharedMicManager;
    private static volatile boolean running = false;

    public static void attachMicManager(MicrophoneStateManager micManager) {
        sharedMicManager = micManager;
    }

    public static boolean isRunning() {
        return running;
    }

    private ScreenCastManager screenCastManager;
    private GeminiScreenAgentService agentBrain;
    private FloatingAgentOverlay overlay;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private volatile boolean privacyPaused = false;

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannel();
        screenCastManager = new ScreenCastManager(this, sharedMicManager);
        agentBrain = new GeminiScreenAgentService(this);
        overlay = new FloatingAgentOverlay(this);

        initTts();

        screenCastManager.setFrameListener(new ScreenCastManager.FrameListener() {
            @Override
            public void onFrameReady(byte[] jpegBytes, int width, int height, String foregroundPkg, long capturedAtMs) {
                if (!privacyPaused && overlay != null && overlay.getState() == FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED) {
                    overlay.setHudState(FloatingAgentOverlay.HudState.LISTENING_CYAN);
                }
            }

            @Override
            public void onPrivacyShieldBlocked(String blockedPackage) {
                privacyPaused = true;
                if (overlay != null) {
                    overlay.setHudState(FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED);
                }
                JarvisAccessibilityService svc = JarvisAccessibilityService.getActiveInstance();
                if (svc != null) {
                    svc.abortActiveGestures("Privacy Shield active for " + blockedPackage);
                }
                speak("Privacy Shield active. Screen streaming paused for your security.");
            }

            @Override
            public void onError(String message) {
                Log.w(TAG, "ScreenCastManager error: " + message);
            }
        });

        overlay.setListener(new FloatingAgentOverlay.OverlayListener() {
            @Override
            public void onBubbleTap(FloatingAgentOverlay.HudState currentState) {
                if (currentState == FloatingAgentOverlay.HudState.EXECUTING_GOLD) {
                    privacyPaused = true;
                    screenCastManager.setPaused(true);
                    overlay.setHudState(FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED);
                    speak("Action aborted. Privacy pause enabled.");
                } else if (privacyPaused) {
                    privacyPaused = false;
                    screenCastManager.setPaused(false);
                    JarvisAccessibilityService svc = JarvisAccessibilityService.getActiveInstance();
                    if (svc != null) svc.clearGestureAbort();
                    overlay.setHudState(FloatingAgentOverlay.HudState.LISTENING_CYAN);
                    triggerVoiceTurn();
                } else {
                    triggerVoiceTurn();
                }
            }

            @Override
            public void onBubbleLongPress() {
                privacyPaused = !privacyPaused;
                screenCastManager.setPaused(privacyPaused);
                overlay.setHudState(
                    privacyPaused
                        ? FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED
                        : FloatingAgentOverlay.HudState.LISTENING_CYAN
                );
                speak(privacyPaused ? "Privacy Shield enabled." : "JARVIS listening.");
            }
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : "";
        if (ACTION_STOP.equals(action)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_VOICE_TRIGGER.equals(action) && running) {
            triggerVoiceTurn();
            return START_STICKY;
        }
        if (ACTION_START.equals(action)) {
            startForegroundSafe();
            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0);
            Intent resultData = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent.class)
                : intent.getParcelableExtra(EXTRA_RESULT_DATA);
            boolean started = screenCastManager.startStreaming(resultCode, resultData);
            if (!started) {
                stopSelf();
                return START_NOT_STICKY;
            }
            running = true;
            privacyPaused = false;
            JarvisAccessibilityService.setAgentEmergencyStopArmed(true, reason -> {
                privacyPaused = true;
                screenCastManager.setPaused(true);
                overlay.setHudState(FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED);
                speak("Stopped.");
            });
            overlay.setHudState(FloatingAgentOverlay.HudState.LISTENING_CYAN);
            overlay.show();
            speak("Live Screen Agent online, Boss.");
            return START_STICKY;
        }
        return START_NOT_STICKY;
    }

    private void triggerVoiceTurn() {
        if (privacyPaused) return;
        overlay.setHudState(FloatingAgentOverlay.HudState.LISTENING_CYAN);
        screenCastManager.startVoiceCommand("en-IN", new ScreenCastManager.VoiceCallback() {
            @Override
            public void onVoiceReady() {
                overlay.setHudState(FloatingAgentOverlay.HudState.LISTENING_CYAN);
            }

            @Override
            public void onVoiceRms(float normalizedLevel) {
                overlay.setVoiceLevel(normalizedLevel);
            }

            @Override
            public void onVoiceTranscript(String transcript, byte[] accompanyingJpegFrame) {
                byte[] frame = accompanyingJpegFrame != null
                    ? accompanyingJpegFrame
                    : screenCastManager.getLatestJpegFrame();
                if (frame == null || frame.length == 0) {
                    speak("I don't have a screen frame yet. Please wait one second.");
                    return;
                }
                overlay.setHudState(FloatingAgentOverlay.HudState.EXECUTING_GOLD);
                agentBrain.analyzeScreenAndDecide(frame, transcript, new GeminiScreenAgentService.AgentCallback() {
                    @Override
                    public void onResult(GeminiScreenAgentService.AgentResponse response) {
                        speak(response.spokenReply);
                        if (privacyPaused || GeminiScreenAgentService.ACTION_WAIT.equals(response.action.type)) {
                            overlay.setHudState(
                                privacyPaused
                                    ? FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED
                                    : FloatingAgentOverlay.HudState.LISTENING_CYAN
                            );
                            return;
                        }
                        JarvisAccessibilityService svc = JarvisAccessibilityService.getActiveInstance();
                        if (svc == null) {
                            speak("Please enable JARVIS Accessibility Service to tap the screen.");
                            overlay.setHudState(FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED);
                            return;
                        }
                        svc.clearGestureAbort();
                        svc.executeAgentAction(response.action, (ok, detail) -> {
                            overlay.setHudState(
                                privacyPaused
                                    ? FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED
                                    : FloatingAgentOverlay.HudState.LISTENING_CYAN
                            );
                            if (!ok) {
                                Log.w(TAG, "Action execution failed: " + detail);
                            }
                        });
                    }

                    @Override
                    public void onError(String message) {
                        overlay.setHudState(FloatingAgentOverlay.HudState.PRIVACY_PAUSED_RED);
                        speak(message);
                    }
                });
            }

            @Override
            public void onVoiceError(String error) {
                Log.w(TAG, "Voice error: " + error);
            }
        });
    }

    private void initTts() {
        try {
            tts = new TextToSpeech(this, status -> {
                if (status == TextToSpeech.SUCCESS) {
                    ttsReady = true;
                    try {
                        tts.setLanguage(new Locale("en", "IN"));
                    } catch (Throwable ignored) {}
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override
                        public void onStart(String utteranceId) {
                            if (sharedMicManager != null) sharedMicManager.onTtsStarted();
                        }

                        @Override
                        public void onDone(String utteranceId) {
                            if (sharedMicManager != null) sharedMicManager.onTtsFinished();
                        }

                        @Override
                        public void onError(String utteranceId) {
                            if (sharedMicManager != null) sharedMicManager.onTtsFinished();
                        }
                    });
                }
            });
        } catch (Throwable ignored) {}
    }

    private void speak(String text) {
        if (!ttsReady || tts == null || text == null || text.trim().isEmpty()) return;
        try {
            tts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "jarvis_live_agent_" + System.currentTimeMillis());
        } catch (Throwable ignored) {}
    }

    private void startForegroundSafe() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildNotification() {
        Intent stopIntent = new Intent(this, LiveScreenAgentService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(
            this,
            101,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("JARVIS Live Screen Agent")
            .setContentText("Watching screen at 1 FPS with Privacy Shield active")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPi)
            .build();
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "JARVIS Live Screen Agent",
                NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    @Override
    public void onDestroy() {
        running = false;
        JarvisAccessibilityService.setAgentEmergencyStopArmed(false, null);
        if (overlay != null) overlay.hide();
        if (screenCastManager != null) screenCastManager.stopStreaming();
        if (agentBrain != null) agentBrain.shutdown();
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Throwable ignored) {}
            tts = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

package com.jarvis.assistant;

import android.animation.ValueAnimator;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.Manifest;
import android.content.pm.PackageManager;
import android.media.Image;
import android.media.ImageReader;
import android.media.MediaMetadataRetriever;
import android.media.MediaRecorder;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Locale;

/**
 * On-demand Foreground Service ("JARVIS Visual Coach") powered by MediaProjection + ImageReader +
 * VirtualDisplay and direct Google Gemini Vision API:
 * - 52dp circular animated dark-glass Orb with smooth left/right edge snapping & 80% idle alpha
 * - Pre-dock capture (hides orb 250ms -> single <=1080px JPEG @ quality 75 -> verifies non-null)
 * - 24dp glassmorphic Floating Command Dock with voice waveform bar, quick suggestion chips,
 *   model switcher ("Hydrogen"/"Helium"), AI Result Card, and explicit Error Card + Retry
 * - Click-through hardware-accelerated Canvas HUD highlights with smooth fade-out timer
 */
public final class ScreenCoachService extends Service {

    private static final String TAG = "JarvisScreenCoachSvc";
    private static final String CHANNEL_ID = "jarvis_screen_coach_channel";
    private static final int NOTIFICATION_ID = 4208;
    private static final int MAX_CAPTURE_WIDTH = 1080;
    private static final int AGENT_CAPTURE_WIDTH = 720;
    private static final int JPEG_QUALITY = 75;
    private static final int AGENT_JPEG_QUALITY = 68;
    private static final long ORB_HIDE_CAPTURE_DELAY_MS = 250L;
    private static final long AGENT_HIDE_CAPTURE_DELAY_MS = 110L;
    private static final long DUPLICATE_CMD_WINDOW_MS = 1200L;
    private static final float ORB_IDLE_ALPHA = 0.80f;
    private static final String DEFAULT_SCREEN_PROMPT =
        "Analyze this screen and guide my next best tap or move.";
    private static final String MODEL_HYDROGEN = "gemini-4-hydrogen";
    private static final String MODEL_HELIUM = "gemini-helium";

    public static final String ACTION_START = "com.jarvis.assistant.ACTION_SCREEN_COACH_START";
    public static final String ACTION_STOP = "com.jarvis.assistant.ACTION_SCREEN_COACH_STOP";
    public static final String ACTION_TOGGLE_PRIVACY = "com.jarvis.assistant.ACTION_SCREEN_COACH_TOGGLE_PRIVACY";
    public static final String ACTION_SET_PRIVACY = "com.jarvis.assistant.ACTION_SCREEN_COACH_SET_PRIVACY";
    public static final String ACTION_SNAP_ASK = "com.jarvis.assistant.ACTION_SCREEN_COACH_SNAP_ASK";
    public static final String ACTION_HIDE_OVERLAY = "com.jarvis.assistant.ACTION_SCREEN_COACH_HIDE_OVERLAY";
    public static final String ACTION_START_CLIP = "com.jarvis.assistant.ACTION_SCREEN_COACH_START_CLIP";
    public static final String ACTION_STOP_CLIP = "com.jarvis.assistant.ACTION_SCREEN_COACH_STOP_CLIP";
    public static final String ACTION_SET_CONTROL_MODE = "com.jarvis.assistant.ACTION_SCREEN_COACH_SET_CONTROL_MODE";
    public static final String ACTION_START_AGENT = "com.jarvis.assistant.ACTION_SCREEN_COACH_START_AGENT";
    public static final String ACTION_STOP_AGENT = "com.jarvis.assistant.ACTION_SCREEN_COACH_STOP_AGENT";
    public static final String ACTION_PAUSE_AGENT = "com.jarvis.assistant.ACTION_SCREEN_COACH_PAUSE_AGENT";

    public static final String EXTRA_RESULT_CODE = "result_code";
    public static final String EXTRA_RESULT_DATA = "result_data";
    public static final String EXTRA_PRIVACY_PAUSED = "privacy_paused";
    public static final String EXTRA_PROMPT = "prompt";
    public static final String EXTRA_CLIP_MAX_SEC = "clip_max_sec";
    public static final String EXTRA_CONTROL_MODE = "control_mode";
    public static final String EXTRA_MAX_STEPS = "max_steps";

    public interface ScreenClipListener {
        void onClipCaptured(String videoPath, String posterBase64, int durationSec, String error);
    }

    private static volatile MicrophoneStateManager sharedMicManager;
    private static volatile ScreenClipListener sharedClipListener;

    public static void attachMicManager(MicrophoneStateManager micManager) {
        sharedMicManager = micManager;
    }

    public static void setScreenClipListener(ScreenClipListener listener) {
        sharedClipListener = listener;
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private HandlerThread captureThread;
    private Handler captureHandler;
    private final Runnable autoHideRunnable = this::fadeOutAndHideCoachingOverlay;

    private WindowManager windowManager;
    private ScreenCoachOrbView orbView;
    private WindowManager.LayoutParams orbParams;
    private ValueAnimator orbSnapAnimator;

    private ScreenCoachDockView dockView;
    private WindowManager.LayoutParams dockParams;
    private boolean dockAdded = false;

    private ScreenCoachOverlayView overlayView;
    private boolean overlayAdded = false;

    private ScreenCoachAgentBarView agentBarView;
    private WindowManager.LayoutParams agentBarParams;
    private boolean agentBarAdded = false;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private int captureWidth = 0;
    private int captureHeight = 0;
    private int screenDensityDpi = DisplayMetrics.DENSITY_HIGH;

    private SettingsRepository settingsRepo;
    private GeminiService geminiService;
    private ScreenCoachState coachState;
    private SpeechRecognizer speechRecognizer;
    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;

    private byte[] capturedScreenshotJpeg;
    private boolean forceRecaptureOnNextSubmit = false;
    private ScreenCoachModels.CoachingResult lastCoachingResult;
    private String lastSubmittedPrompt = DEFAULT_SCREEN_PROMPT;
    private String activeGeminiRequestId;
    private String activeAgentRequestId;
    private boolean isListening = false;
    private volatile boolean captureInFlight = false;
    private volatile boolean destroyed = false;

    // Phase 6 Autonomous Action Agent state
    private volatile boolean agentActive = false;
    private volatile boolean agentPaused = false;
    private volatile long agentRunId = 0L;
    private String agentGoal = "";
    private int agentStep = 0;
    private int agentMaxSteps = ActionAgentModels.DEFAULT_MAX_STEPS;
    private final ArrayList<String> agentHistory = new ArrayList<>();
    private ActionAgentModels.AgentStepDecision pendingApprovalDecision = null;
    private boolean pendingStartAgentAfterProjection = false;
    private String pendingAgentGoal = "";
    private ScreenAgentMemory agentMemory;
    private ScreenAgentRouter.RouteDecision activeRoute = null;
    private ScreenAgentPlanner.ExecutionPlan activePlan = null;
    private Runnable pendingUiWaitRunnable = null;
    private Runnable pendingUiWaitTimeout = null;
    private String activeUiWaitExpectedPkg = "";
    private long uiWaitArmedAtMs = 0L;
    private String lastCommandSignature = "";
    private long lastCommandAtMs = 0L;
    private long taskStartedAtMs = 0L;
    private long routingLatencyMs = 0L;
    private long totalAiLatencyMs = 0L;
    private long totalScreenAnalysisMs = 0L;
    private long totalActionLatencyMs = 0L;
    private int taskApiCallCount = 0;
    private int taskFailedActionCount = 0;
    private boolean agentUsingPlan = false;

    private SensorManager sensorManager;
    private boolean shakeRegistered = false;
    private long lastShakeSpikeMs = 0L;
    private final SensorEventListener shakeListener = new SensorEventListener() {
        @Override
        public void onSensorChanged(SensorEvent event) {
            if (!agentActive || agentPaused || event == null || event.values == null || event.values.length < 3) {
                return;
            }
            float gx = event.values[0] / SensorManager.GRAVITY_EARTH;
            float gy = event.values[1] / SensorManager.GRAVITY_EARTH;
            float gz = event.values[2] / SensorManager.GRAVITY_EARTH;
            double gForce = Math.sqrt(gx * gx + gy * gy + gz * gz);
            if (gForce > 2.55) {
                long now = System.currentTimeMillis();
                if (now - lastShakeSpikeMs <= 650L) {
                    lastShakeSpikeMs = 0L;
                    mainHandler.post(() -> {
                        if (agentActive) {
                            stopActionAgentInternal("Stopped via device shake.", true);
                        }
                    });
                } else {
                    lastShakeSpikeMs = now;
                }
            }
        }

        @Override
        public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    };

    private MediaRecorder clipRecorder;
    private VirtualDisplay clipVirtualDisplay;
    private File clipOutputFile;
    private long clipStartedAtMs = 0L;
    private boolean clipRecordingActive = false;
    private final Runnable clipAutoStopRunnable = this::stopScreenClipRecordingInternal;

    private final MediaProjection.Callback projectionCallback = new MediaProjection.Callback() {
        @Override
        public void onStop() {
            Log.i(TAG, "MediaProjection stopped by system");
            stopSelfCleanly();
        }
    };

    private final ScreenCoachState.Listener stateListener = snapshot -> mainHandler.post(() -> {
        if (!destroyed) {
            refreshOrbStateFromContext();
            updateForegroundNotification(snapshot.privacyPaused);
        }
    });

    @Override
    public void onCreate() {
        super.onCreate();
        settingsRepo = SettingsRepository.getInstance(this);
        geminiService = new GeminiService(this);
        agentMemory = new ScreenAgentMemory(this);
        coachState = ScreenCoachState.getInstance();
        coachState.setOverlayDurationSec(settingsRepo.getScreenCoachOverlayDurationSec());
        // Privacy Pause always defaults OFF unless user explicitly paused
        coachState.setPrivacyPaused(settingsRepo.isScreenCoachPrivacyPaused());
        coachState.setControlMode(settingsRepo.getScreenCoachControlMode());
        coachState.addListener(stateListener);

        JarvisAccessibilityService.setUiChangeListener((pkg, eventType, eventTimeMs) -> {
            Runnable wake = pendingUiWaitRunnable;
            if (wake == null || eventTimeMs < uiWaitArmedAtMs) return;
            String expected = activeUiWaitExpectedPkg;
            if (expected != null && !expected.isEmpty()) {
                if (pkg == null || !pkg.toLowerCase(Locale.US).contains(expected.toLowerCase(Locale.US))) {
                    return;
                }
            }
            mainHandler.post(() -> triggerPendingUiWait("event"));
        });

        windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        captureThread = new HandlerThread("JarvisScreenCapture");
        captureThread.start();
        captureHandler = new Handler(captureThread.getLooper());

        ensureNotificationChannel();
        initTts();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_NOT_STICKY;
        }
        String action = intent.getAction();

        if (ACTION_STOP.equals(action)) {
            stopSelfCleanly();
            return START_NOT_STICKY;
        }

        if (ACTION_TOGGLE_PRIVACY.equals(action)) {
            boolean next = !settingsRepo.isScreenCoachPrivacyPaused();
            applyPrivacyPaused(next);
            return START_STICKY;
        }

        if (ACTION_SET_PRIVACY.equals(action)) {
            boolean next = intent.getBooleanExtra(EXTRA_PRIVACY_PAUSED, false);
            applyPrivacyPaused(next);
            return START_STICKY;
        }

        if (ACTION_HIDE_OVERLAY.equals(action)) {
            hideCoachingOverlayImmediate();
            return START_STICKY;
        }

        if (ACTION_SNAP_ASK.equals(action)) {
            String customPrompt = intent.getStringExtra(EXTRA_PROMPT);
            if (customPrompt != null && !customPrompt.trim().isEmpty()) {
                if (SettingsRepository.CONTROL_MODE_AUTO.equals(settingsRepo.getScreenCoachControlMode())) {
                    startActionAgent(customPrompt.trim(), ActionAgentModels.DEFAULT_MAX_STEPS);
                } else {
                    captureThenSubmitPrompt(customPrompt.trim(), false);
                }
            } else {
                onOrbTapped();
            }
            return START_STICKY;
        }

        if (ACTION_SET_CONTROL_MODE.equals(action)) {
            String nextMode = intent.getStringExtra(EXTRA_CONTROL_MODE);
            settingsRepo.setScreenCoachControlMode(nextMode);
            coachState.setControlMode(settingsRepo.getScreenCoachControlMode());
            if (dockAdded && dockView != null) {
                dockView.setControlMode(settingsRepo.getScreenCoachControlMode());
            }
            return START_STICKY;
        }

        if (ACTION_START_AGENT.equals(action)) {
            String goal = intent.getStringExtra(EXTRA_PROMPT);
            int maxSteps = intent.getIntExtra(EXTRA_MAX_STEPS, ActionAgentModels.DEFAULT_MAX_STEPS);
            if (goal != null && !goal.trim().isEmpty()) {
                ensureForegroundForAgent();
                startActionAgent(goal.trim(), maxSteps);
            }
            return START_STICKY;
        }

        if (ACTION_STOP_AGENT.equals(action)) {
            stopActionAgentInternal("Action Agent stopped.", true);
            return START_STICKY;
        }

        if (ACTION_PAUSE_AGENT.equals(action)) {
            togglePauseActionAgent();
            return START_STICKY;
        }

        if (ACTION_START.equals(action)) {
            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0);
            Intent resultData = getParcelableIntentExtra(intent, EXTRA_RESULT_DATA);
            if (resultCode == 0 || resultData == null) {
                coachState.setLastError("Screen capture permission was not granted.");
                stopSelfCleanly();
                return START_NOT_STICKY;
            }
            try {
                boolean privacyPaused = settingsRepo.isScreenCoachPrivacyPaused();
                Notification notification = buildNotification(privacyPaused);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                    );
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
                startMediaProjection(resultCode, resultData);
                showFloatingOrb();
                coachState.updateFromService(
                    privacyPaused ? ScreenCoachState.Status.PAUSED : ScreenCoachState.Status.ACTIVE,
                    privacyPaused,
                    mediaProjection != null,
                    overlayAdded
                );
                refreshOrbStateFromContext();
                if (pendingStartAgentAfterProjection && !pendingAgentGoal.isEmpty()) {
                    String deferredGoal = pendingAgentGoal;
                    pendingStartAgentAfterProjection = false;
                    pendingAgentGoal = "";
                    startActionAgent(deferredGoal, ActionAgentModels.DEFAULT_MAX_STEPS);
                }
            } catch (Throwable t) {
                Log.e(TAG, "Failed to start ScreenCoachService", t);
                coachState.setLastError(
                    "Could not start Screen Coach: " + (t.getMessage() != null ? t.getMessage() : "unknown error")
                );
                stopSelfCleanly();
                return START_NOT_STICKY;
            }
            return START_STICKY;
        }

        if (ACTION_START_CLIP.equals(action)) {
            int maxSec = Math.max(10, Math.min(60, intent.getIntExtra(EXTRA_CLIP_MAX_SEC, 60)));
            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0);
            Intent resultData = getParcelableIntentExtra(intent, EXTRA_RESULT_DATA);
            try {
                if (mediaProjection == null) {
                    if (resultCode == 0 || resultData == null) {
                        notifyClipListener(null, null, 0, "Screen capture permission was not granted.");
                        stopSelfCleanly();
                        return START_NOT_STICKY;
                    }
                    boolean privacyPaused = settingsRepo.isScreenCoachPrivacyPaused();
                    Notification notification = buildNotification(privacyPaused);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        startForeground(
                            NOTIFICATION_ID,
                            notification,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                        );
                    } else {
                        startForeground(NOTIFICATION_ID, notification);
                    }
                    startMediaProjection(resultCode, resultData);
                }
                startScreenClipRecordingInternal(maxSec);
            } catch (Throwable t) {
                Log.e(TAG, "Failed to start Screen Clip recording", t);
                notifyClipListener(null, null, 0, "Could not start Screen Clip: " + t.getMessage());
            }
            return START_STICKY;
        }

        if (ACTION_STOP_CLIP.equals(action)) {
            stopScreenClipRecordingInternal();
            return START_STICKY;
        }

        return START_NOT_STICKY;
    }

    private void startMediaProjection(int resultCode, Intent data) {
        releaseProjectionResources();
        MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (mpm == null) {
            throw new IllegalStateException("MediaProjectionManager unavailable");
        }
        mediaProjection = mpm.getMediaProjection(resultCode, data);
        if (mediaProjection == null) {
            throw new IllegalStateException("MediaProjection returned null");
        }
        mediaProjection.registerCallback(projectionCallback, mainHandler);
    }

    private void applyPrivacyPaused(boolean paused) {
        settingsRepo.setScreenCoachPrivacyPaused(paused);
        if (paused) {
            agentRunId++;
            clearPendingUiWait();
            cancelActiveGeminiRequest();
            capturedScreenshotJpeg = null;
            forceRecaptureOnNextSubmit = true;
            if (agentActive) {
                stopActionAgentInternal("Screen access paused.", false);
            }
            stopSpeechRecognitionCleanly();
            hideCoachingOverlayImmediate();
            coachState.updateAgentProgress(
                false,
                true,
                "",
                0,
                agentMaxSteps,
                "Screen access paused.",
                "",
                ActionAgentModels.PHASE_PAUSED,
                "Paused",
                "",
                0
            );
            if (dockAdded && dockView != null) {
                dockView.setStatus(ScreenCoachOrbView.OrbVisualState.PAUSED, "Screen access paused");
                dockView.showPrivacyPaused("Screen access paused.");
            }
        } else {
            boolean hasAuthProjection = mediaProjection != null;
            boolean hasAuthAccess = JarvisAccessibilityService.isServiceConnected();
            if (dockAdded && dockView != null) {
                dockView.clearCards();
                if (hasAuthProjection || hasAuthAccess) {
                    dockView.setStatus(ScreenCoachOrbView.OrbVisualState.READY, "Ready");
                } else {
                    dockView.setStatus(ScreenCoachOrbView.OrbVisualState.PAUSED, "Permission Needed");
                }
            }
        }
        coachState.setPrivacyPaused(paused);
        refreshOrbStateFromContext();
        updateForegroundNotification(paused);
    }

    private void showFloatingOrb() {
        if (orbView != null || windowManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            coachState.setLastError("Display over other apps permission is missing.");
            return;
        }

        float density = getResources().getDisplayMetrics().density;
        int orbSizePx = Math.round(52f * density);
        int edgeMarginPx = Math.round(12f * density);

        orbView = new ScreenCoachOrbView(this);
        orbView.setAlpha(ORB_IDLE_ALPHA);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        orbParams = new WindowManager.LayoutParams(
            orbSizePx,
            orbSizePx,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        orbParams.gravity = Gravity.TOP | Gravity.START;
        orbParams.x = edgeMarginPx;
        orbParams.y = Math.round(200f * density);

        final int[] initialX = new int[1];
        final int[] initialY = new int[1];
        final float[] touchStartX = new float[1];
        final float[] touchStartY = new float[1];
        final boolean[] moved = new boolean[1];
        final boolean[] longPressed = new boolean[1];
        final Runnable longPressRunnable = () -> {
            longPressed[0] = true;
            if (settingsRepo.isScreenCoachPrivacyPaused()) {
                stopSelfCleanly();
            } else {
                applyPrivacyPaused(true);
            }
        };

        orbView.setOnTouchListener((v, event) -> {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            int screenW = Math.max(320, dm.widthPixels);
            int screenH = Math.max(320, dm.heightPixels);

            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    cancelOrbSnap();
                    orbView.setAlpha(1.0f);
                    initialX[0] = orbParams.x;
                    initialY[0] = orbParams.y;
                    touchStartX[0] = event.getRawX();
                    touchStartY[0] = event.getRawY();
                    moved[0] = false;
                    longPressed[0] = false;
                    mainHandler.postDelayed(longPressRunnable, 650L);
                    return true;
                case MotionEvent.ACTION_MOVE:
                    int dx = Math.round(event.getRawX() - touchStartX[0]);
                    int dy = Math.round(event.getRawY() - touchStartY[0]);
                    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                        moved[0] = true;
                        mainHandler.removeCallbacks(longPressRunnable);
                    }
                    orbParams.x = Math.max(0, Math.min(screenW - orbSizePx, initialX[0] + dx));
                    orbParams.y = Math.max(
                        Math.round(32f * density),
                        Math.min(screenH - orbSizePx - Math.round(48f * density), initialY[0] + dy)
                    );
                    try {
                        windowManager.updateViewLayout(orbView, orbParams);
                    } catch (Exception ignored) {
                        // Ignore layout update race
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    mainHandler.removeCallbacks(longPressRunnable);
                    if (moved[0]) {
                        int targetX = (orbParams.x + orbSizePx * 0.5f) < (screenW * 0.5f)
                            ? edgeMarginPx
                            : Math.max(edgeMarginPx, screenW - orbSizePx - edgeMarginPx);
                        snapOrbToEdge(targetX);
                    } else if (!longPressed[0]) {
                        v.performClick();
                        onOrbTapped();
                    }
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    mainHandler.removeCallbacks(longPressRunnable);
                    updateOrbRestOpacity();
                    return true;
                default:
                    return false;
            }
        });

        try {
            windowManager.addView(orbView, orbParams);
            refreshOrbStateFromContext();
        } catch (Throwable t) {
            Log.w(TAG, "Unable to add floating orb overlay", t);
            orbView = null;
            coachState.setLastError("Overlay permission required to show floating orb.");
        }
    }

    private void snapOrbToEdge(int targetX) {
        if (orbView == null || orbParams == null || windowManager == null) return;
        cancelOrbSnap();
        int startX = orbParams.x;
        orbSnapAnimator = ValueAnimator.ofInt(startX, targetX);
        orbSnapAnimator.setDuration(220L);
        orbSnapAnimator.setInterpolator(new DecelerateInterpolator());
        orbSnapAnimator.addUpdateListener(anim -> {
            if (destroyed || orbView == null || orbParams == null) return;
            orbParams.x = (int) anim.getAnimatedValue();
            try {
                windowManager.updateViewLayout(orbView, orbParams);
            } catch (Exception ignored) {
                // Ignore teardown race
            }
        });
        orbSnapAnimator.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override
            public void onAnimationEnd(android.animation.Animator animation) {
                updateOrbRestOpacity();
            }
        });
        orbSnapAnimator.start();
    }

    private void cancelOrbSnap() {
        if (orbSnapAnimator != null) {
            orbSnapAnimator.cancel();
            orbSnapAnimator = null;
        }
    }

    private void updateOrbRestOpacity() {
        if (orbView == null) return;
        boolean keepOpaque = dockAdded
            || isListening
            || captureInFlight
            || orbView.getVisualState() == ScreenCoachOrbView.OrbVisualState.THINKING
            || orbView.getVisualState() == ScreenCoachOrbView.OrbVisualState.ERROR;
        orbView.animate().alpha(keepOpaque ? 1.0f : ORB_IDLE_ALPHA).setDuration(180L).start();
    }

    private void refreshOrbStateFromContext() {
        if (orbView == null) return;
        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            orbView.setVisualState(ScreenCoachOrbView.OrbVisualState.PAUSED);
        } else if (captureInFlight || activeGeminiRequestId != null || activeAgentRequestId != null || (agentActive && !agentPaused)) {
            orbView.setVisualState(ScreenCoachOrbView.OrbVisualState.THINKING);
        } else if (isListening) {
            orbView.setVisualState(ScreenCoachOrbView.OrbVisualState.LISTENING);
        } else if (!coachState.getSnapshot().lastError.isEmpty()) {
            orbView.setVisualState(ScreenCoachOrbView.OrbVisualState.ERROR);
        } else {
            orbView.setVisualState(ScreenCoachOrbView.OrbVisualState.READY);
        }
        updateOrbRestOpacity();
    }

    /**
     * Triggered when user taps the floating 52dp Orb:
     * 1. If Privacy Pause is ON, show dock immediately with explicit Error Card + Retry (no silent fail)
     * 2. Hide orb + overlay + dock for 250ms, capture ONE crisp JPEG frame (<=1080px, q=75)
     * 3. Verify non-null, restore orb, slide up Command Dock, and start voice listening cleanly
     */
    private void onOrbTapped() {
        if (captureInFlight) return;
        if (dockAdded) {
            dismissDock();
            return;
        }

        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            showDock(
                ScreenCoachOrbView.OrbVisualState.PAUSED,
                "Privacy Paused",
                false
            );
            if (dockView != null) {
                dockView.showError("Privacy Pause is ON. Tap Retry to resume capture and analyze this screen.");
            }
            return;
        }

        String pendingErr = coachState.getSnapshot().lastError;
        if (!pendingErr.isEmpty() && orbView != null && orbView.getVisualState() == ScreenCoachOrbView.OrbVisualState.ERROR) {
            showDock(ScreenCoachOrbView.OrbVisualState.ERROR, "Error", false);
            if (dockView != null) {
                dockView.showError(pendingErr);
            }
            return;
        }

        captureThenOpenDockAndListen();
    }

    private void captureThenOpenDockAndListen() {
        captureInFlight = true;
        capturedScreenshotJpeg = null;
        forceRecaptureOnNextSubmit = false;
        refreshOrbStateFromContext();

        captureSingleFrameAfterHidingUi(jpegBytes -> {
            captureInFlight = false;
            if (destroyed) return;

            if (jpegBytes == null || jpegBytes.length == 0) {
                String err = "Screen capture failed (empty frame). Check Screen Capture permission and tap Retry.";
                coachState.setLastError(err);
                showDock(ScreenCoachOrbView.OrbVisualState.ERROR, "Capture Error", false);
                if (dockView != null) dockView.showError(err);
                refreshOrbStateFromContext();
                return;
            }

            capturedScreenshotJpeg = jpegBytes;

            if (!settingsRepo.hasGeminiApiKey()) {
                String err = "No Gemini API key saved. Open JARVIS Settings → AI Brain to add your key, then tap Retry.";
                coachState.setLastError(err);
                showDock(ScreenCoachOrbView.OrbVisualState.ERROR, "API Key Missing", false);
                if (dockView != null) dockView.showError(err);
                refreshOrbStateFromContext();
                return;
            }

            coachState.setLastError("");
            showDock(ScreenCoachOrbView.OrbVisualState.READY, "Ready", true);
            startVoiceListeningInDock();
        });
    }

    private void captureThenSubmitPrompt(String prompt, boolean ensureDockOpen) {
        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            String err = "Privacy Pause is ON. Tap Retry to resume capture and analyze this screen.";
            coachState.setLastError(err);
            showDock(ScreenCoachOrbView.OrbVisualState.PAUSED, "Privacy Paused", false);
            if (dockView != null) dockView.showError(err);
            speakText(err);
            return;
        }

        captureInFlight = true;
        refreshOrbStateFromContext();
        if (ensureDockOpen) {
            showDock(ScreenCoachOrbView.OrbVisualState.THINKING, "Capturing…", false);
        }

        captureSingleFrameAfterHidingUi(jpegBytes -> {
            captureInFlight = false;
            if (destroyed) return;

            if (jpegBytes == null || jpegBytes.length == 0) {
                String err = "Screen capture failed (empty frame). Check Screen Capture permission and tap Retry.";
                coachState.setLastError(err);
                showDock(ScreenCoachOrbView.OrbVisualState.ERROR, "Capture Error", false);
                if (dockView != null) dockView.showError(err);
                refreshOrbStateFromContext();
                speakText(err);
                return;
            }

            capturedScreenshotJpeg = jpegBytes;
            forceRecaptureOnNextSubmit = false;
            submitVisionPrompt(prompt);
        });
    }

    private void captureSingleFrameAfterHidingUi(FrameCallback callback) {
        captureSingleFrameAfterHidingUi(callback, MAX_CAPTURE_WIDTH, JPEG_QUALITY, ORB_HIDE_CAPTURE_DELAY_MS);
    }

    private void captureSingleFrameAfterHidingUi(
        FrameCallback callback,
        int maxWidth,
        int jpegQuality,
        long hideDelayMs
    ) {
        if (mediaProjection == null || captureHandler == null) {
            mainHandler.post(() -> callback.onFrame(null));
            return;
        }
        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            mainHandler.post(() -> callback.onFrame(null));
            return;
        }

        hideCoachingOverlayImmediate();
        if (orbView != null) {
            orbView.setVisibility(View.INVISIBLE);
        }
        if (dockAdded && dockView != null) {
            dockView.setVisibility(View.INVISIBLE);
        }
        if (agentBarAdded && agentBarView != null) {
            agentBarView.setVisibility(View.INVISIBLE);
        }

        mainHandler.postDelayed(() -> captureSingleFrameJpeg(jpegBytes -> mainHandler.post(() -> {
            if (orbView != null) {
                orbView.setVisibility(View.VISIBLE);
            }
            if (dockAdded && dockView != null) {
                dockView.setVisibility(View.VISIBLE);
            }
            if (agentBarAdded && agentBarView != null) {
                agentBarView.setVisibility(View.VISIBLE);
            }
            callback.onFrame(jpegBytes);
        }), maxWidth, jpegQuality), hideDelayMs);
    }

    private void showDock(
        ScreenCoachOrbView.OrbVisualState initialState,
        String statusLabel,
        boolean clearPreviousCards
    ) {
        if (windowManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            coachState.setLastError("Display over other apps permission is missing.");
            return;
        }

        if (dockView == null) {
            dockView = new ScreenCoachDockView(this, new ScreenCoachDockView.DockCallbacks() {
                @Override
                public void onSubmitPrompt(String prompt) {
                    stopSpeechRecognitionCleanly();
                    if (SettingsRepository.CONTROL_MODE_AUTO.equals(settingsRepo.getScreenCoachControlMode())) {
                        startActionAgent(prompt, ActionAgentModels.DEFAULT_MAX_STEPS);
                    } else {
                        submitVisionPrompt(prompt);
                    }
                }

                @Override
                public void onToggleMic() {
                    if (isListening) {
                        stopSpeechRecognitionCleanly();
                        if (dockView != null) {
                            dockView.setStatus(ScreenCoachOrbView.OrbVisualState.READY, "Ready");
                        }
                        refreshOrbStateFromContext();
                    } else {
                        startVoiceListeningInDock();
                    }
                }

                @Override
                public void onToggleModel() {
                    String current = settingsRepo.getGeminiVisionModel();
                    String next = (current != null && current.toLowerCase(Locale.US).contains("hydrogen"))
                        ? MODEL_HELIUM
                        : MODEL_HYDROGEN;
                    settingsRepo.saveGeminiVisionModel(next);
                    if (dockView != null) {
                        dockView.setModelName(next);
                    }
                }

                @Override
                public void onSelectControlMode(String mode) {
                    settingsRepo.setScreenCoachControlMode(mode);
                    String resolved = settingsRepo.getScreenCoachControlMode();
                    coachState.setControlMode(resolved);
                    if (dockView != null) {
                        dockView.setControlMode(resolved);
                    }
                    if (SettingsRepository.CONTROL_MODE_AUTO.equals(resolved)
                        && !JarvisAccessibilityService.isServiceConnected()) {
                        String msg = "Accessibility Screen Control is required for Auto-Control. Tap Enable Accessibility below.";
                        coachState.setLastError(msg);
                        if (dockView != null) {
                            dockView.showError(msg);
                        }
                    } else if (dockView != null) {
                        coachState.setLastError("");
                        dockView.clearCards();
                    }
                }

                @Override
                public void onApprovePendingAction() {
                    approveAndExecutePendingStep();
                }

                @Override
                public void onRejectPendingAction() {
                    stopActionAgentInternal("Action cancelled by user.", true);
                }

                @Override
                public void onOpenAccessibilitySettings() {
                    openAccessibilitySettingsIntent();
                }

                @Override
                public void onSpeakReply() {
                    if (lastCoachingResult != null && !lastCoachingResult.spokenReply.isEmpty()) {
                        speakText(lastCoachingResult.spokenReply);
                    }
                }

                @Override
                public void onReshowHighlight() {
                    if (lastCoachingResult != null) {
                        showCoachingOverlay(lastCoachingResult);
                    }
                }

                @Override
                public void onFollowUp() {
                    forceRecaptureOnNextSubmit = true;
                    if (dockView != null) {
                        dockView.setStatus(ScreenCoachOrbView.OrbVisualState.READY, "Follow-up ready");
                    }
                }

                @Override
                public void onRetry() {
                    handleRetryAction();
                }

                @Override
                public void onDismiss() {
                    dismissDock();
                }
            });
        }

        dockView.setControlMode(settingsRepo.getScreenCoachControlMode());
        dockView.setModelName(settingsRepo.getGeminiVisionModel());
        dockView.setStatus(initialState, statusLabel);
        if (clearPreviousCards) {
            dockView.clearCards();
        }

        if (!dockAdded) {
            float density = getResources().getDisplayMetrics().density;
            int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
            DisplayMetrics dm = getResources().getDisplayMetrics();
            int dockMaxWidth = Math.min(dm.widthPixels, Math.round(520f * density));

            dockParams = new WindowManager.LayoutParams(
                dockMaxWidth,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            dockParams.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            dockParams.y = Math.round(28f * density);
            dockParams.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;

            try {
                windowManager.addView(dockView, dockParams);
                dockAdded = true;
                dockView.setTranslationY(90f * density);
                dockView.setAlpha(0f);
                dockView.animate()
                    .translationY(0f)
                    .alpha(1f)
                    .setDuration(230L)
                    .setInterpolator(new DecelerateInterpolator())
                    .start();
            } catch (Throwable t) {
                Log.w(TAG, "Unable to add Floating Command Dock", t);
                dockAdded = false;
                coachState.setLastError("Overlay permission required to show Command Dock.");
            }
        }
        updateOrbRestOpacity();
    }

    private void dismissDock() {
        stopSpeechRecognitionCleanly();
        cancelActiveGeminiRequest();
        if (dockView != null) {
            if (dockAdded && windowManager != null) {
                try {
                    windowManager.removeView(dockView);
                } catch (Exception ignored) {
                    // Ignore already removed dock
                }
            }
            dockView.destroy();
            dockView = null;
            dockAdded = false;
        }
        if (!coachState.getSnapshot().lastError.isEmpty()) {
            coachState.setLastError("");
        }
        refreshOrbStateFromContext();
    }

    private void handleRetryAction() {
        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            applyPrivacyPaused(false);
            if (mediaProjection != null) {
                captureThenSubmitPrompt(lastSubmittedPrompt, true);
            } else if (dockView != null) {
                dockView.clearCards();
                dockView.setStatus(
                    JarvisAccessibilityService.isServiceConnected()
                        ? ScreenCoachOrbView.OrbVisualState.READY
                        : ScreenCoachOrbView.OrbVisualState.PAUSED,
                    JarvisAccessibilityService.isServiceConnected() ? "Ready" : "Permission Needed"
                );
            }
            return;
        }
        if (capturedScreenshotJpeg == null || capturedScreenshotJpeg.length == 0 || forceRecaptureOnNextSubmit) {
            captureThenSubmitPrompt(lastSubmittedPrompt, true);
            return;
        }
        submitVisionPrompt(lastSubmittedPrompt);
    }

    private void startVoiceListeningInDock() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            if (dockView != null) {
                dockView.setStatus(ScreenCoachOrbView.OrbVisualState.READY, "Type or tap chip");
            }
            return;
        }

        Runnable startRecognition = () -> {
            if (destroyed || !dockAdded) {
                if (sharedMicManager != null) sharedMicManager.onSpeechRecognitionFinished();
                return;
            }
            try {
                destroySpeechRecognizer();
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
                if (sharedMicManager != null) {
                    sharedMicManager.attachSpeechRecognizer(speechRecognizer);
                }
                isListening = true;
                if (dockView != null) {
                    dockView.setStatus(ScreenCoachOrbView.OrbVisualState.LISTENING, "Listening…");
                }
                refreshOrbStateFromContext();

                speechRecognizer.setRecognitionListener(new RecognitionListener() {
                    private boolean handled = false;

                    @Override public void onReadyForSpeech(android.os.Bundle params) {}
                    @Override public void onBeginningOfSpeech() {}

                    @Override
                    public void onRmsChanged(float rmsdB) {
                        if (dockView != null && isListening) {
                            dockView.updateMicRms(rmsdB);
                        }
                        if (orbView != null && isListening) {
                            float norm = Math.max(0.08f, Math.min(1f, (rmsdB + 2f) / 12f));
                            orbView.setVoiceRmsNormalized(norm);
                        }
                    }

                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}

                    @Override
                    public void onError(int error) {
                        if (handled) return;
                        handled = true;
                        isListening = false;
                        if (sharedMicManager != null) sharedMicManager.onSpeechRecognitionFinished();
                        destroySpeechRecognizer();
                        if (dockAdded && dockView != null) {
                            if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS
                                || error == SpeechRecognizer.ERROR_AUDIO) {
                                String msg = "Microphone unavailable — grant Mic access or tap a chip below.";
                                dockView.setStatus(ScreenCoachOrbView.OrbVisualState.ERROR, "Mic Unavailable");
                                dockView.showError(msg);
                            } else {
                                dockView.setStatus(ScreenCoachOrbView.OrbVisualState.READY, "Ready");
                            }
                        }
                        refreshOrbStateFromContext();
                    }

                    @Override
                    public void onResults(android.os.Bundle results) {
                        if (handled) return;
                        handled = true;
                        isListening = false;
                        if (sharedMicManager != null) sharedMicManager.onSpeechRecognitionFinished();
                        destroySpeechRecognizer();
                        ArrayList<String> matches = results != null
                            ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        String spoken = (matches != null && !matches.isEmpty() && matches.get(0) != null)
                            ? matches.get(0).trim()
                            : "";
                        if (!spoken.isEmpty()) {
                            if (dockView != null) {
                                dockView.setPromptDraft(spoken);
                            }
                            if (SettingsRepository.CONTROL_MODE_AUTO.equals(settingsRepo.getScreenCoachControlMode())) {
                                startActionAgent(spoken, ActionAgentModels.DEFAULT_MAX_STEPS);
                            } else {
                                submitVisionPrompt(spoken);
                            }
                        } else if (dockAdded && dockView != null) {
                            dockView.setStatus(ScreenCoachOrbView.OrbVisualState.READY, "Ready");
                            refreshOrbStateFromContext();
                        }
                    }

                    @Override
                    public void onPartialResults(android.os.Bundle partialResults) {
                        ArrayList<String> partial = partialResults != null
                            ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        if (partial != null && !partial.isEmpty() && dockView != null) {
                            dockView.setPromptDraft(partial.get(0));
                        }
                    }

                    @Override public void onEvent(int eventType, android.os.Bundle params) {}
                });

                Intent recIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
                recIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                recIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                speechRecognizer.startListening(recIntent);
            } catch (Throwable t) {
                isListening = false;
                if (sharedMicManager != null) sharedMicManager.onSpeechRecognitionFinished();
                destroySpeechRecognizer();
                if (dockAdded && dockView != null) {
                    dockView.setStatus(ScreenCoachOrbView.OrbVisualState.ERROR, "Mic Error");
                    dockView.showError("Could not start voice input: " + (t.getMessage() != null ? t.getMessage() : "unknown"));
                }
                refreshOrbStateFromContext();
            }
        };

        if (sharedMicManager != null) {
            sharedMicManager.prepareForSpeechRecognition(startRecognition);
        } else {
            mainHandler.post(startRecognition);
        }
    }

    private void stopSpeechRecognitionCleanly() {
        isListening = false;
        destroySpeechRecognizer();
        if (sharedMicManager != null) {
            sharedMicManager.onSpeechRecognitionFinished();
        }
    }

    private void submitVisionPrompt(String rawPrompt) {
        String prompt = (rawPrompt != null && !rawPrompt.trim().isEmpty())
            ? rawPrompt.trim()
            : DEFAULT_SCREEN_PROMPT;
        lastSubmittedPrompt = prompt;

        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            String err = "Privacy Pause is ON. Tap Retry to resume screen capture.";
            coachState.setLastError(err);
            showDock(ScreenCoachOrbView.OrbVisualState.PAUSED, "Privacy Paused", false);
            if (dockView != null) dockView.showError(err);
            refreshOrbStateFromContext();
            return;
        }

        if (!settingsRepo.hasGeminiApiKey()) {
            String err = "No Gemini API key saved. Open Settings → AI Brain to add your key, then tap Retry.";
            coachState.setLastError(err);
            showDock(ScreenCoachOrbView.OrbVisualState.ERROR, "API Key Missing", false);
            if (dockView != null) dockView.showError(err);
            refreshOrbStateFromContext();
            speakText(err);
            return;
        }

        if (capturedScreenshotJpeg == null || capturedScreenshotJpeg.length == 0 || forceRecaptureOnNextSubmit) {
            captureThenSubmitPrompt(prompt, true);
            return;
        }

        cancelActiveGeminiRequest();
        final String reqId = "coach_" + System.currentTimeMillis();
        activeGeminiRequestId = reqId;

        String visionModel = settingsRepo.getGeminiVisionModel();
        showDock(ScreenCoachOrbView.OrbVisualState.THINKING, "Analyzing screen…", false);
        if (dockView != null) dockView.setModelName(visionModel);
        refreshOrbStateFromContext();

        geminiService.analyzeScreenVision(
            reqId,
            capturedScreenshotJpeg,
            prompt,
            visionModel,
            new GeminiService.GeminiCallback() {
                @Override
                public void onSuccess(String text, String modelUsed, long latencyMs) {
                    mainHandler.post(() -> {
                        if (!reqId.equals(activeGeminiRequestId)) return;
                        activeGeminiRequestId = null;
                        if (settingsRepo.isScreenCoachPrivacyPaused() || destroyed) return;

                        ScreenCoachModels.CoachingResult parsed = ScreenCoachModels.parseResponse(text);
                        lastCoachingResult = parsed;
                        coachState.setLastReply(parsed.spokenReply, modelUsed);

                        if (dockAdded && dockView != null) {
                            dockView.setModelName(modelUsed);
                            dockView.setStatus(
                                ScreenCoachOrbView.OrbVisualState.READY,
                                parsed.structuredJson ? "Ready" : "Text Fallback"
                            );
                            dockView.showResult(
                                parsed.spokenReply,
                                !parsed.highlights.isEmpty(),
                                parsed.structuredJson
                            );
                        }
                        refreshOrbStateFromContext();
                        showCoachingOverlay(parsed);
                        speakText(parsed.spokenReply);
                    });
                }

                @Override
                public void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted) {
                    mainHandler.post(() -> {
                        if (!reqId.equals(activeGeminiRequestId)) return;
                        activeGeminiRequestId = null;
                        if (destroyed) return;

                        String msg = (humanMessage != null && !humanMessage.trim().isEmpty())
                            ? humanMessage.trim()
                            : "Gemini Vision failed (HTTP " + statusCode + "). Tap Retry.";
                        coachState.setLastError(msg);
                        if (dockAdded && dockView != null) {
                            dockView.setStatus(ScreenCoachOrbView.OrbVisualState.ERROR, "Error");
                            dockView.showError(msg);
                        } else {
                            showDock(ScreenCoachOrbView.OrbVisualState.ERROR, "Error", false);
                            if (dockView != null) dockView.showError(msg);
                        }
                        refreshOrbStateFromContext();
                        speakText(msg);
                    });
                }
            }
        );
    }

    private void cancelActiveGeminiRequest() {
        if (activeGeminiRequestId != null) {
            if (geminiService != null) {
                geminiService.cancelRequest(activeGeminiRequestId);
            }
            activeGeminiRequestId = null;
        }
        if (activeAgentRequestId != null) {
            if (geminiService != null) {
                geminiService.cancelRequest(activeAgentRequestId);
            }
            activeAgentRequestId = null;
        }
    }

    // ---- Phase 6 Autonomous Action Agent Loop & Safety Guardrails ----

    private void ensureForegroundForAgent() {
        // Only elevate to mediaProjection FGS when an active MediaProjection exists;
        // JarvisAccessibilityService already keeps the process active for Accessibility-only runs.
        if (mediaProjection != null) {
            updateForegroundNotification(settingsRepo.isScreenCoachPrivacyPaused());
        }
    }

    private void openAccessibilitySettingsIntent() {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception ignored) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(fallback);
            } catch (Exception ignored2) {}
        }
    }

    private void startActionAgent(String rawGoal, int maxStepsOverride) {
        String goal = rawGoal == null ? "" : rawGoal.trim();
        if (goal.isEmpty()) return;

        long routeStartMs = System.currentTimeMillis();
        ScreenAgentRouter.RouteDecision route = ScreenAgentRouter.route(goal);
        long routeElapsedMs = Math.max(0L, System.currentTimeMillis() - routeStartMs);

        // Instant control commands (stop/pause/resume) work immediately even without API key
        if (route.intentKind == ScreenAgentRouter.IntentKind.STOP_AUTOMATION) {
            stopActionAgentInternal("Automation stopped.", true);
            return;
        }
        if (route.intentKind == ScreenAgentRouter.IntentKind.PAUSE_AUTOMATION) {
            if (agentActive && !agentPaused) togglePauseActionAgent();
            return;
        }
        if (route.intentKind == ScreenAgentRouter.IntentKind.RESUME_AUTOMATION) {
            if (agentActive && agentPaused) togglePauseActionAgent();
            return;
        }

        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            String err = "Screen access paused.";
            coachState.setLastError(err);
            showDock(ScreenCoachOrbView.OrbVisualState.PAUSED, "Screen access paused", false);
            if (dockView != null) dockView.showPrivacyPaused(err);
            speakText(err);
            return;
        }

        // Duplicate command debounce while identical goal is actively running
        String sig = goal.toLowerCase(Locale.US).replaceAll("\\s+", " ");
        long now = System.currentTimeMillis();
        if (agentActive && sig.equals(lastCommandSignature) && (now - lastCommandAtMs) < DUPLICATE_CMD_WINDOW_MS) {
            return;
        }
        lastCommandSignature = sig;
        lastCommandAtMs = now;

        // Require live Accessibility connection (not just Settings toggle) for taps/automation
        boolean needsAccessibility = route.intentKind != ScreenAgentRouter.IntentKind.DESCRIBE_SCREEN;
        if (needsAccessibility && !JarvisAccessibilityService.isServiceConnected()) {
            String err = "Accessibility Screen Control is disconnected. Enable 'JARVIS Screen Control' in Android Accessibility Settings first.";
            coachState.setLastError(err);
            coachState.updateAgentProgress(
                false, false, goal, 0, Math.max(1, maxStepsOverride), err, "",
                ActionAgentModels.PHASE_FAILED, "Failed", "", 0
            );
            showDock(ScreenCoachOrbView.OrbVisualState.ERROR, "Accessibility Off", false);
            if (dockView != null) dockView.showError(err);
            speakText(err);
            return;
        }

        // Only require Gemini API key for Level 3 AI commands (Level 1 & Level 2 work on ₹0 / quota exhausted!)
        if (route.level == ScreenAgentRouter.LEVEL_3_AI_REASONING && !settingsRepo.hasGeminiApiKey()) {
            String err = "No Gemini API key saved. Open JARVIS Settings → AI Brain to add your key. (Direct app & search commands still work locally.)";
            coachState.setLastError(err);
            coachState.updateAgentProgress(
                false, false, goal, 0, Math.max(1, maxStepsOverride), err, "",
                ActionAgentModels.PHASE_FAILED, "Failed", "", 0
            );
            showDock(ScreenCoachOrbView.OrbVisualState.ERROR, "API Key Missing", false);
            if (dockView != null) dockView.showError(err);
            speakText("No Gemini API key saved. Direct commands still work locally.");
            return;
        }

        // Pre-flight check for security-sensitive goals
        if (ActionAgentModels.isSecuritySensitiveCommand(goal)) {
            agentActive = true;
            agentPaused = true;
            agentGoal = goal;
            agentStep = 0;
            agentMaxSteps = Math.max(1, Math.min(ActionAgentModels.DEFAULT_MAX_STEPS, maxStepsOverride));
            String warn = "This request may perform a sensitive action (send, call, delete, or payment). I'll ask your approval before the final step.";
            coachState.updateAgentProgress(
                true, true, goal, 0, agentMaxSteps, "Confirmation required", warn,
                ActionAgentModels.PHASE_PAUSED, "", "", 0
            );
        }

        // Cancel any previous run cleanly
        agentRunId++;
        final long thisRunId = agentRunId;
        clearPendingUiWait();
        cancelActiveGeminiRequest();
        stopSpeechRecognitionCleanly();
        dismissDock();

        agentActive = true;
        agentPaused = false;
        agentGoal = goal;
        agentStep = 0;
        agentMaxSteps = Math.max(1, Math.min(ActionAgentModels.DEFAULT_MAX_STEPS, maxStepsOverride));
        agentHistory.clear();
        pendingApprovalDecision = null;
        activeRoute = route;
        activePlan = ScreenAgentPlanner.buildPlan(route);
        agentUsingPlan = activePlan != null && !activePlan.steps.isEmpty();

        taskStartedAtMs = now;
        routingLatencyMs = routeElapsedMs;
        totalAiLatencyMs = 0L;
        totalScreenAnalysisMs = 0L;
        totalActionLatencyMs = 0L;
        taskApiCallCount = 0;
        taskFailedActionCount = 0;
        coachState.setLastError("");

        registerShakeDetector();
        JarvisAccessibilityService.setAgentEmergencyStopArmed(true, reason ->
            mainHandler.post(() -> {
                if (agentActive) stopActionAgentInternal(reason, true);
            })
        );

        String planSummary = agentUsingPlan ? activePlan.summaryText() : "Gemini Hydrogen planning";
        int initialMax = agentUsingPlan ? activePlan.totalSteps() : agentMaxSteps;
        showAgentBarWithPhase(
            ActionAgentModels.PHASE_PLANNING,
            1,
            initialMax,
            route.levelLabel() + " · " + goal,
            false,
            5
        );
        coachState.updateAgentProgress(
            true, false, agentGoal, 0, initialMax,
            "Planning (" + route.levelLabel() + ")…", "",
            ActionAgentModels.PHASE_PLANNING, "", planSummary, 5
        );
        coachState.updateAgentMetrics(
            route.level, routingLatencyMs, 0L, 0L, 0L, 0, 0, 0L
        );
        updateForegroundNotification(settingsRepo.isScreenCoachPrivacyPaused());
        refreshOrbStateFromContext();

        if (agentUsingPlan) {
            mainHandler.post(() -> executeNextPlanStep(thisRunId));
        } else {
            mainHandler.post(() -> runNextAgentStep(thisRunId));
        }
    }

    private void executeNextPlanStep(final long runId) {
        if (destroyed || !agentActive || agentPaused || runId != agentRunId) return;
        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            stopActionAgentInternal("Screen access paused.", true);
            return;
        }
        if (activePlan == null) {
            escalateToLevel3(runId, "No local plan available.");
            return;
        }

        final ScreenAgentPlanner.PlanStep step = activePlan.currentStep();
        if (step == null) {
            finishActionAgentWithOutcome(
                ActionAgentModels.PHASE_COMPLETED,
                "Completed",
                "Done: " + agentGoal
            );
            return;
        }

        JarvisAccessibilityService accessSvc = JarvisAccessibilityService.getActiveInstance();
        if (accessSvc == null) {
            finishActionAgentWithOutcome(
                ActionAgentModels.PHASE_FAILED,
                "Failed",
                "Accessibility Screen Control disconnected. Re-enable JARVIS Screen Control to continue."
            );
            return;
        }

        // Sensitive screen guard before every local step too
        long screenT0 = System.currentTimeMillis();
        JarvisAccessibilityService.UiTreeSnapshot uiSnap =
            accessSvc.captureUiTree(JarvisAccessibilityService.DEFAULT_MAX_NODES);
        totalScreenAnalysisMs += Math.max(0L, System.currentTimeMillis() - screenT0);

        if (step.kind != ScreenAgentPlanner.StepKind.OPEN_APP
            && step.kind != ScreenAgentPlanner.StepKind.GLOBAL_NAV) {
            ActionAgentModels.SensitiveScreenResult sensitive =
                ActionAgentModels.checkSensitiveScreen(uiSnap.packageName, uiSnap.summaryText);
            if (sensitive.blocked) {
                pauseForSensitiveScreen(sensitive.reason);
                return;
            }
        }

        step.attempts++;
        agentStep = activePlan.displayStepNumber();
        int total = activePlan.totalSteps();
        int pct = Math.max(10, Math.min(95, activePlan.progressPercent() + 8));

        String phase = (step.kind == ScreenAgentPlanner.StepKind.VERIFY_PACKAGE
            || step.kind == ScreenAgentPlanner.StepKind.VERIFY_SEARCH_RESULTS)
            ? ActionAgentModels.PHASE_VERIFYING
            : ActionAgentModels.PHASE_EXECUTING;

        showAgentBarWithPhase(phase, agentStep, total, step.label, false, pct);
        coachState.updateAgentProgress(
            true, false, agentGoal, agentStep, total, step.label, "",
            phase, "", activePlan.summaryText(), pct
        );

        final long actionT0 = System.currentTimeMillis();

        switch (step.kind) {
            case OPEN_APP: {
                boolean opened = accessSvc.openApp(this, step.targetApp);
                totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                if (!opened) {
                    taskFailedActionCount++;
                    finishActionAgentWithOutcome(
                        ActionAgentModels.PHASE_FAILED,
                        "Failed",
                        "App \"" + step.targetApp + "\" is not installed on this device."
                    );
                    return;
                }
                agentHistory.add("OPEN_APP(" + step.targetApp + ") [ok]");
                activePlan.currentIndex++;
                waitForUiChange(runId, step.expectedPackagePrefix, 950L, () -> executeNextPlanStep(runId));
                return;
            }

            case VERIFY_PACKAGE: {
                boolean verified = accessSvc.verifyPackageForeground(step.expectedPackagePrefix);
                totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                if (verified || step.attempts >= 2) {
                    activePlan.currentIndex++;
                    finishActionAgentWithOutcome(
                        verified ? ActionAgentModels.PHASE_COMPLETED : ActionAgentModels.PHASE_PARTIAL,
                        verified ? "Completed" : "Partially Completed",
                        verified ? ("Opened " + step.targetApp + ".") : ("Launch intent sent for " + step.targetApp + ".")
                    );
                } else {
                    waitForUiChange(runId, step.expectedPackagePrefix, 600L, () -> executeNextPlanStep(runId));
                }
                return;
            }

            case OPEN_SEARCH_UI: {
                String currentPkg = accessSvc.getCurrentForegroundPackage();
                ScreenAgentMemory.NavHint hint = agentMemory != null
                    ? agentMemory.getHint(currentPkg, "search_trigger")
                    : null;
                JarvisAccessibilityService.NodeTarget searchTarget =
                    accessSvc.findSearchTriggerOrInput(hint != null ? hint.targetId : "");

                if (searchTarget == null) {
                    if (step.attempts < 2) {
                        waitForUiChange(runId, step.expectedPackagePrefix, 520L, () -> executeNextPlanStep(runId));
                        return;
                    }
                    taskFailedActionCount++;
                    escalateToLevel3(runId, "Could not locate search bar via Accessibility nodes; asking Gemini Hydrogen.");
                    return;
                }

                // If search input is already visible & editable, jump directly to typing!
                if (searchTarget.editable) {
                    if (agentMemory != null && !searchTarget.viewId.isEmpty()) {
                        agentMemory.recordVerifiedHint(currentPkg, "search_input", searchTarget.viewId, searchTarget.label, uiSnap.summaryText);
                    }
                    activePlan.currentIndex++;
                    executeNextPlanStep(runId);
                    return;
                }

                final String targetViewId = searchTarget.viewId;
                final String targetLbl = searchTarget.label;
                accessSvc.tapNodeOrCoordinates(searchTarget.targetId, searchTarget.normX, searchTarget.normY, (ok, detail) -> {
                    if (runId != agentRunId || destroyed || !agentActive || agentPaused) return;
                    totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                    if (ok) {
                        if (agentMemory != null && !targetViewId.isEmpty()) {
                            agentMemory.recordVerifiedHint(currentPkg, "search_trigger", targetViewId, targetLbl, uiSnap.summaryText);
                        }
                        agentHistory.add("OPEN_SEARCH_UI [ok]");
                        activePlan.currentIndex++;
                        waitForUiChange(runId, "", 600L, () -> executeNextPlanStep(runId));
                    } else if (step.attempts < 2) {
                        taskFailedActionCount++;
                        waitForUiChange(runId, "", 400L, () -> executeNextPlanStep(runId));
                    } else {
                        taskFailedActionCount++;
                        escalateToLevel3(runId, "Failed to open search UI: " + detail);
                    }
                });
                return;
            }

            case TYPE_QUERY_AND_SUBMIT: {
                String currentPkg = accessSvc.getCurrentForegroundPackage();
                ScreenAgentMemory.NavHint hint = agentMemory != null
                    ? agentMemory.getHint(currentPkg, "search_input")
                    : null;
                JarvisAccessibilityService.NodeTarget editTarget =
                    accessSvc.findSearchTriggerOrInput(hint != null ? hint.targetId : "");
                String targetId = editTarget != null ? editTarget.targetId : "";
                int nx = editTarget != null ? editTarget.normX : 500;
                int ny = editTarget != null ? editTarget.normY : 110;

                accessSvc.typeText(targetId, nx, ny, step.query, true, (ok, detail) -> {
                    if (runId != agentRunId || destroyed || !agentActive || agentPaused) return;
                    totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                    if (ok) {
                        agentHistory.add("TYPE(" + step.query + ") [ok]");
                        activePlan.currentIndex++;
                        waitForUiChange(runId, "", 800L, () -> executeNextPlanStep(runId));
                    } else if (step.attempts < 2) {
                        taskFailedActionCount++;
                        waitForUiChange(runId, "", 400L, () -> executeNextPlanStep(runId));
                    } else {
                        taskFailedActionCount++;
                        escalateToLevel3(runId, "Could not enter search text: " + detail);
                    }
                });
                return;
            }

            case VERIFY_SEARCH_RESULTS: {
                boolean resultsOk = accessSvc.verifySearchResultsVisible(step.query);
                totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                if (resultsOk || step.attempts >= 2) {
                    activePlan.currentIndex++;
                    if (resultsOk) {
                        finishActionAgentWithOutcome(
                            ActionAgentModels.PHASE_COMPLETED,
                            "Completed",
                            "Searched \"" + step.query + "\"" + (!step.targetApp.isEmpty() ? " in " + step.targetApp : "") + " and verified results."
                        );
                    } else {
                        finishActionAgentWithOutcome(
                            ActionAgentModels.PHASE_PARTIAL,
                            "Partially Completed",
                            "Entered search \"" + step.query + "\", but could not confirm results loaded."
                        );
                    }
                } else {
                    waitForUiChange(runId, "", 650L, () -> executeNextPlanStep(runId));
                }
                return;
            }

            case CLICK_NAMED_CONTROL: {
                JarvisAccessibilityService.NodeTarget btn = accessSvc.findControlByLabel(step.query);
                if (btn == null) {
                    taskFailedActionCount++;
                    escalateToLevel3(runId, "Control \"" + step.query + "\" not found directly; asking Gemini Hydrogen.");
                    return;
                }
                ActionAgentModels.AgentStepDecision synthetic = new ActionAgentModels.AgentStepDecision(
                    "Direct click", ActionAgentModels.ACTION_TAP, btn.targetId, btn.normX, btn.normY,
                    "", false, false, "Tap " + btn.label, true
                );
                if (ActionAgentModels.mustRequireUserApproval(synthetic, btn.label)) {
                    pauseForApproval(synthetic, "Tap \"" + btn.label + "\" requires your confirmation.");
                    return;
                }
                accessSvc.tapNodeOrCoordinates(btn.targetId, btn.normX, btn.normY, (ok, detail) -> {
                    if (runId != agentRunId || destroyed || !agentActive || agentPaused) return;
                    totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                    if (ok) {
                        finishActionAgentWithOutcome(
                            ActionAgentModels.PHASE_COMPLETED,
                            "Completed",
                            "Tapped \"" + (btn.label.isEmpty() ? step.query : btn.label) + "\"."
                        );
                    } else {
                        taskFailedActionCount++;
                        finishActionAgentWithOutcome(
                            ActionAgentModels.PHASE_FAILED,
                            "Failed",
                            "Could not tap \"" + step.query + "\": " + detail
                        );
                    }
                });
                return;
            }

            case SCROLL: {
                accessSvc.scrollScreen(step.query, (ok, detail) -> {
                    if (runId != agentRunId || destroyed || !agentActive || agentPaused) return;
                    totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                    if (ok) {
                        finishActionAgentWithOutcome(
                            ActionAgentModels.PHASE_COMPLETED,
                            "Completed",
                            "Scrolled " + step.query.toLowerCase(Locale.US) + "."
                        );
                    } else {
                        taskFailedActionCount++;
                        finishActionAgentWithOutcome(
                            ActionAgentModels.PHASE_FAILED,
                            "Failed",
                            detail
                        );
                    }
                });
                return;
            }

            case GLOBAL_NAV: {
                boolean ok = accessSvc.performGlobalNavigation(step.query);
                totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                if (ok) {
                    finishActionAgentWithOutcome(
                        ActionAgentModels.PHASE_COMPLETED,
                        "Completed",
                        step.label + " done."
                    );
                } else {
                    taskFailedActionCount++;
                    finishActionAgentWithOutcome(
                        ActionAgentModels.PHASE_FAILED,
                        "Failed",
                        "Could not perform " + step.label + "."
                    );
                }
                return;
            }
        }
    }

    private void escalateToLevel3(final long runId, String reason) {
        if (destroyed || !agentActive || agentPaused || runId != agentRunId) return;
        if (!settingsRepo.hasGeminiApiKey()) {
            finishActionAgentWithOutcome(
                ActionAgentModels.PHASE_PARTIAL,
                "Partially Completed",
                reason + " Add a Gemini API key in Settings → AI Brain for visual fallback."
            );
            return;
        }
        agentUsingPlan = false;
        activePlan = null;
        agentStep = 0;
        if (reason != null && !reason.isEmpty()) {
            agentHistory.add("FALLBACK: " + reason);
        }
        showAgentBarWithPhase(ActionAgentModels.PHASE_PLANNING, 1, agentMaxSteps, "Switching to Gemini Hydrogen…", false, 20);
        mainHandler.post(() -> runNextAgentStep(runId));
    }

    private void waitForUiChange(
        final long runId,
        String expectedPackagePrefix,
        long maxWaitMs,
        final Runnable onReady
    ) {
        clearPendingUiWait();
        activeUiWaitExpectedPkg = expectedPackagePrefix != null ? expectedPackagePrefix : "";
        uiWaitArmedAtMs = System.currentTimeMillis();
        pendingUiWaitRunnable = () -> {
            if (destroyed || !agentActive || agentPaused || runId != agentRunId) return;
            onReady.run();
        };
        pendingUiWaitTimeout = () -> triggerPendingUiWait("timeout");
        mainHandler.postDelayed(pendingUiWaitTimeout, Math.max(180L, Math.min(1800L, maxWaitMs)));
    }

    private void triggerPendingUiWait(String trigger) {
        Runnable wake = pendingUiWaitRunnable;
        if (wake == null) return;
        clearPendingUiWait();
        // Tiny settle frame so newly inflated Accessibility nodes report final bounds
        long settleMs = "event".equals(trigger) ? 75L : 0L;
        if (settleMs > 0L) {
            mainHandler.postDelayed(wake, settleMs);
        } else {
            mainHandler.post(wake);
        }
    }

    private void clearPendingUiWait() {
        if (pendingUiWaitTimeout != null) {
            mainHandler.removeCallbacks(pendingUiWaitTimeout);
            pendingUiWaitTimeout = null;
        }
        pendingUiWaitRunnable = null;
        activeUiWaitExpectedPkg = "";
    }

    private void pauseForSensitiveScreen(String reason) {
        agentPaused = true;
        pendingApprovalDecision = null;
        clearPendingUiWait();
        unregisterShakeDetector();
        int total = agentUsingPlan && activePlan != null ? activePlan.totalSteps() : agentMaxSteps;
        showAgentBarWithPhase(ActionAgentModels.PHASE_PAUSED, Math.max(1, agentStep), total, "Safety Pause", true, 50);
        coachState.updateAgentProgress(
            true, true, agentGoal, agentStep, total, "Safety Pause", reason,
            ActionAgentModels.PHASE_PAUSED, "", "", 50
        );
        showDock(ScreenCoachOrbView.OrbVisualState.PAUSED, "Safety Blocked", false);
        if (dockView != null) {
            dockView.showApprovalCard("Sensitive Screen Protected", reason, false);
        }
        speakText(reason);
    }

    private void pauseForApproval(ActionAgentModels.AgentStepDecision decision, String approvalMsg) {
        agentPaused = true;
        pendingApprovalDecision = decision;
        clearPendingUiWait();
        unregisterShakeDetector();
        int total = agentUsingPlan && activePlan != null ? activePlan.totalSteps() : agentMaxSteps;
        showAgentBarWithPhase(ActionAgentModels.PHASE_PAUSED, Math.max(1, agentStep), total, "Approval needed", true, 75);
        coachState.updateAgentProgress(
            true, true, agentGoal, agentStep, total, "Approval needed", approvalMsg,
            ActionAgentModels.PHASE_PAUSED, "", "", 75
        );
        showDock(ScreenCoachOrbView.OrbVisualState.PAUSED, "Confirm Action", false);
        if (dockView != null) {
            dockView.showApprovalCard(
                "Confirm Step " + Math.max(1, agentStep) + "/" + total,
                approvalMsg,
                true
            );
        }
        speakText(decision.spokenStatus);
    }

    private void togglePauseActionAgent() {
        if (!agentActive) return;
        agentPaused = !agentPaused;
        int total = agentUsingPlan && activePlan != null ? activePlan.totalSteps() : agentMaxSteps;
        if (agentPaused) {
            clearPendingUiWait();
            unregisterShakeDetector();
            cancelActiveGeminiRequest();
            showAgentBarWithPhase(ActionAgentModels.PHASE_PAUSED, Math.max(1, agentStep), total, "Paused", true, 50);
            coachState.updateAgentProgress(
                true, true, agentGoal, agentStep, total, "Paused", "",
                ActionAgentModels.PHASE_PAUSED, "", "", 50
            );
            refreshOrbStateFromContext();
        } else {
            registerShakeDetector();
            final long resumeRunId = agentRunId;
            showAgentBarWithPhase(ActionAgentModels.PHASE_EXECUTING, Math.max(1, agentStep), total, "Resuming…", false, 50);
            coachState.updateAgentProgress(
                true, false, agentGoal, agentStep, total, "Resuming…", "",
                ActionAgentModels.PHASE_EXECUTING, "", "", 50
            );
            refreshOrbStateFromContext();
            if (agentUsingPlan) {
                mainHandler.post(() -> executeNextPlanStep(resumeRunId));
            } else {
                mainHandler.post(() -> runNextAgentStep(resumeRunId));
            }
        }
    }

    private void approveAndExecutePendingStep() {
        if (!agentActive || pendingApprovalDecision == null) return;
        ActionAgentModels.AgentStepDecision approved = pendingApprovalDecision;
        pendingApprovalDecision = null;
        agentPaused = false;
        dismissDock();
        registerShakeDetector();
        if (dockView != null) dockView.clearCards();

        int total = agentUsingPlan && activePlan != null ? activePlan.totalSteps() : agentMaxSteps;
        showAgentBarWithPhase(ActionAgentModels.PHASE_EXECUTING, Math.max(1, agentStep), total, approved.spokenStatus, false, 80);
        coachState.updateAgentProgress(
            true, false, agentGoal, agentStep, total, approved.spokenStatus, "",
            ActionAgentModels.PHASE_EXECUTING, "", "", 80
        );
        executeAgentDecision(agentRunId, approved);
    }

    private void finishActionAgentWithSummary(String summaryText) {
        finishActionAgentWithOutcome(ActionAgentModels.PHASE_COMPLETED, "Completed", summaryText);
    }

    private void finishActionAgentWithOutcome(String phase, String outcome, String summaryText) {
        String safe = (summaryText != null && !summaryText.trim().isEmpty())
            ? summaryText.trim()
            : "Task completed.";
        long totalDuration = taskStartedAtMs > 0L ? Math.max(0L, System.currentTimeMillis() - taskStartedAtMs) : 0L;
        int routeLvl = activeRoute != null ? activeRoute.level : 0;
        int finalPct = ActionAgentModels.PHASE_COMPLETED.equals(phase) ? 100 : (ActionAgentModels.PHASE_PARTIAL.equals(phase) ? 75 : 0);

        agentRunId++;
        clearPendingUiWait();
        agentActive = false;
        agentPaused = false;
        pendingApprovalDecision = null;
        agentUsingPlan = false;
        activePlan = null;
        unregisterShakeDetector();
        JarvisAccessibilityService.setAgentEmergencyStopArmed(false, null);
        removeAgentBar();
        hideCoachingOverlayImmediate();

        coachState.updateAgentMetrics(
            routeLvl,
            routingLatencyMs,
            totalAiLatencyMs,
            totalScreenAnalysisMs,
            totalActionLatencyMs,
            taskApiCallCount,
            taskFailedActionCount,
            totalDuration
        );
        coachState.updateAgentProgress(
            false, false, agentGoal, agentStep, agentMaxSteps, safe, "",
            phase, outcome, "", finalPct
        );
        String modelLabel = taskApiCallCount > 0
            ? settingsRepo.getGeminiVisionModel()
            : (routeLvl == ScreenAgentRouter.LEVEL_1_DIRECT ? "Local · L1 Direct" : "Local · L2 UI Auto");
        coachState.setLastReply(safe, modelLabel);
        updateForegroundNotification(settingsRepo.isScreenCoachPrivacyPaused());
        refreshOrbStateFromContext();

        ScreenCoachOrbView.OrbVisualState orbState = ActionAgentModels.PHASE_FAILED.equals(phase)
            ? ScreenCoachOrbView.OrbVisualState.ERROR
            : ScreenCoachOrbView.OrbVisualState.READY;
        showDock(orbState, outcome, false);
        if (dockView != null) {
            if (ActionAgentModels.PHASE_FAILED.equals(phase)) {
                dockView.showError(safe);
            } else {
                dockView.showResult(safe, false, true);
            }
        }
        speakText(safe);
    }

    private void stopActionAgentInternal(String reason, boolean announceInDock) {
        String msg = (reason != null && !reason.trim().isEmpty()) ? reason.trim() : "Action Agent stopped.";
        long totalDuration = taskStartedAtMs > 0L ? Math.max(0L, System.currentTimeMillis() - taskStartedAtMs) : 0L;
        int routeLvl = activeRoute != null ? activeRoute.level : 0;

        agentRunId++;
        clearPendingUiWait();
        agentActive = false;
        agentPaused = false;
        pendingApprovalDecision = null;
        agentUsingPlan = false;
        activePlan = null;
        cancelActiveGeminiRequest();
        unregisterShakeDetector();
        JarvisAccessibilityService.setAgentEmergencyStopArmed(false, null);
        removeAgentBar();
        hideCoachingOverlayImmediate();

        coachState.updateAgentMetrics(
            routeLvl,
            routingLatencyMs,
            totalAiLatencyMs,
            totalScreenAnalysisMs,
            totalActionLatencyMs,
            taskApiCallCount,
            taskFailedActionCount,
            totalDuration
        );
        coachState.updateAgentProgress(
            false, false, "", agentStep, agentMaxSteps, msg, "",
            ActionAgentModels.PHASE_CANCELLED, "Cancelled", "", 0
        );
        updateForegroundNotification(settingsRepo.isScreenCoachPrivacyPaused());
        refreshOrbStateFromContext();

        if (announceInDock) {
            showDock(ScreenCoachOrbView.OrbVisualState.READY, "Stopped", false);
            if (dockView != null) {
                dockView.showResult(msg, false, true);
            }
            speakText(msg);
        }
    }

    private void runNextAgentStep(final long runId) {
        if (destroyed || !agentActive || agentPaused || runId != agentRunId) return;

        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            stopActionAgentInternal("Screen access paused.", true);
            return;
        }

        if (agentStep >= agentMaxSteps) {
            finishActionAgentWithOutcome(
                ActionAgentModels.PHASE_PARTIAL,
                "Partially Completed",
                "Reached the 10-step safety limit. Please review screen or run another command."
            );
            return;
        }

        JarvisAccessibilityService accessSvc = JarvisAccessibilityService.getActiveInstance();
        if (accessSvc == null && (activeRoute == null || activeRoute.intentKind != ScreenAgentRouter.IntentKind.DESCRIBE_SCREEN)) {
            finishActionAgentWithOutcome(
                ActionAgentModels.PHASE_FAILED,
                "Failed",
                "Accessibility Screen Control disconnected. Re-enable JARVIS Screen Control to continue."
            );
            return;
        }

        agentStep++;
        int pct = Math.max(10, Math.min(92, Math.round((agentStep * 100f) / Math.max(1, agentMaxSteps))));
        showAgentBarWithPhase(ActionAgentModels.PHASE_EXECUTING, agentStep, agentMaxSteps, "Reading screen…", false, pct);
        coachState.updateAgentProgress(
            true, false, agentGoal, agentStep, agentMaxSteps, "Reading screen…", "",
            ActionAgentModels.PHASE_EXECUTING, "", "", pct
        );

        long screenT0 = System.currentTimeMillis();
        final JarvisAccessibilityService.UiTreeSnapshot uiSnap = accessSvc != null
            ? accessSvc.captureUiTree(JarvisAccessibilityService.DEFAULT_MAX_NODES)
            : new JarvisAccessibilityService.UiTreeSnapshot("", "[]", "", 0, true);
        totalScreenAnalysisMs += Math.max(0L, System.currentTimeMillis() - screenT0);

        ActionAgentModels.SensitiveScreenResult sensitive =
            ActionAgentModels.checkSensitiveScreen(uiSnap.packageName, uiSnap.summaryText);
        if (sensitive.blocked) {
            pauseForSensitiveScreen(sensitive.reason);
            return;
        }

        // Accessibility-first: capture screenshot ONLY when UI tree is sparse, visual-heavy, or explicitly requested
        boolean explicitDescribe = activeRoute != null
            && activeRoute.intentKind == ScreenAgentRouter.IntentKind.DESCRIBE_SCREEN;
        boolean needScreenshot = mediaProjection != null
            && (uiSnap.sparseUi || explicitDescribe || isVisualHeavyPackage(uiSnap.packageName));

        if (needScreenshot) {
            captureSingleFrameAfterHidingUi(
                jpeg -> {
                    if (destroyed || !agentActive || agentPaused || runId != agentRunId) return;
                    dispatchAgentDecisionRequest(runId, uiSnap, jpeg);
                },
                AGENT_CAPTURE_WIDTH,
                AGENT_JPEG_QUALITY,
                AGENT_HIDE_CAPTURE_DELAY_MS
            );
        } else {
            dispatchAgentDecisionRequest(runId, uiSnap, null);
        }
    }

    private void dispatchAgentDecisionRequest(
        final long runId,
        JarvisAccessibilityService.UiTreeSnapshot uiSnap,
        byte[] optionalScreenshotJpeg
    ) {
        if (destroyed || !agentActive || agentPaused || runId != agentRunId) return;

        int pct = Math.max(12, Math.min(92, Math.round((agentStep * 100f) / Math.max(1, agentMaxSteps))));
        showAgentBarWithPhase(ActionAgentModels.PHASE_PLANNING, agentStep, agentMaxSteps, "Gemini Hydrogen thinking…", false, pct);
        coachState.updateAgentProgress(
            true, false, agentGoal, agentStep, agentMaxSteps, "Thinking with Gemini Hydrogen…", "",
            ActionAgentModels.PHASE_PLANNING, "", "", pct
        );
        refreshOrbStateFromContext();

        String lastAction = agentHistory.isEmpty() ? "" : agentHistory.get(agentHistory.size() - 1);
        String prompt = ActionAgentModels.buildCompactStepPrompt(
            agentGoal,
            uiSnap.packageName,
            uiSnap.nodesJson,
            lastAction,
            agentStep,
            agentMaxSteps
        );
        final String reqId = "agent_" + runId + "_" + System.currentTimeMillis();
        activeAgentRequestId = reqId;
        taskApiCallCount++;
        String model = settingsRepo.getGeminiVisionModel();
        boolean simpleReasoning = optionalScreenshotJpeg == null
            && (activeRoute == null || activeRoute.simpleReasoning);

        geminiService.analyzeActionAgentStep(
            reqId,
            prompt,
            optionalScreenshotJpeg,
            model,
            simpleReasoning,
            new GeminiService.GeminiCallback() {
                @Override
                public void onSuccess(String text, String modelUsed, long latencyMs) {
                    mainHandler.post(() -> {
                        if (!reqId.equals(activeAgentRequestId) || runId != agentRunId) return;
                        activeAgentRequestId = null;
                        if (destroyed || !agentActive || agentPaused) return;
                        totalAiLatencyMs += Math.max(0L, latencyMs);

                        ActionAgentModels.AgentStepDecision decision = ActionAgentModels.parseAgentDecision(text);
                        handleParsedAgentDecision(runId, decision);
                    });
                }

                @Override
                public void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted) {
                    mainHandler.post(() -> {
                        if (!reqId.equals(activeAgentRequestId) || runId != agentRunId) return;
                        activeAgentRequestId = null;
                        if (destroyed || !agentActive) return;

                        String msg = (humanMessage != null && !humanMessage.trim().isEmpty())
                            ? humanMessage.trim()
                            : "Action Agent failed contacting Gemini (HTTP " + statusCode + ").";
                        if (quotaExhausted) {
                            msg = "Free-tier Gemini quota reached. Direct commands (open apps, scroll, back, YouTube/Chrome search) still work locally.";
                        }
                        coachState.setLastError(msg);
                        finishActionAgentWithOutcome(ActionAgentModels.PHASE_FAILED, "Failed", msg);
                    });
                }
            }
        );
    }

    private void handleParsedAgentDecision(final long runId, ActionAgentModels.AgentStepDecision decision) {
        if (runId != agentRunId || destroyed || !agentActive || agentPaused) return;
        if (ActionAgentModels.ACTION_DONE.equals(decision.action)) {
            finishActionAgentWithOutcome(ActionAgentModels.PHASE_COMPLETED, "Completed", decision.spokenStatus);
            return;
        }

        JarvisAccessibilityService accessSvc = JarvisAccessibilityService.getActiveInstance();
        String targetDesc = accessSvc != null ? accessSvc.describeTargetElement(decision.targetId) : "";
        boolean needsApproval = ActionAgentModels.mustRequireUserApproval(decision, targetDesc);

        // Highlight target bounds visually before asking approval or tapping
        if (accessSvc != null && (
            ActionAgentModels.ACTION_TAP.equals(decision.action)
            || ActionAgentModels.ACTION_TYPE.equals(decision.action)
            || needsApproval
        )) {
            JarvisAccessibilityService.HighlightBounds hb = accessSvc.resolveHighlightBounds(
                decision.targetId,
                decision.x,
                decision.y,
                decision.spokenStatus
            );
            showAgentHighlightReticle(hb, decision.spokenStatus);
        }

        if (needsApproval) {
            String approvalMsg = decision.spokenStatus + " (" + decision.action
                + (!decision.text.isEmpty() ? ": \"" + decision.text + "\"" : "") + ")";
            pauseForApproval(decision, approvalMsg);
            return;
        }

        int pct = Math.max(15, Math.min(95, Math.round((agentStep * 100f) / Math.max(1, agentMaxSteps))));
        showAgentBarWithPhase(ActionAgentModels.PHASE_EXECUTING, agentStep, agentMaxSteps, decision.spokenStatus, false, pct);
        coachState.updateAgentProgress(
            true, false, agentGoal, agentStep, agentMaxSteps, decision.spokenStatus, "",
            ActionAgentModels.PHASE_EXECUTING, "", "", pct
        );

        long visualDelayMs = (
            ActionAgentModels.ACTION_TAP.equals(decision.action)
            || ActionAgentModels.ACTION_TYPE.equals(decision.action)
        ) ? 160L : 40L;

        mainHandler.postDelayed(() -> {
            if (!destroyed && agentActive && !agentPaused && runId == agentRunId) {
                executeAgentDecision(runId, decision);
            }
        }, visualDelayMs);
    }

    private void executeAgentDecision(final long runId, ActionAgentModels.AgentStepDecision decision) {
        if (destroyed || !agentActive || agentPaused || runId != agentRunId) return;
        JarvisAccessibilityService accessSvc = JarvisAccessibilityService.getActiveInstance();
        if (accessSvc == null) {
            finishActionAgentWithOutcome(
                ActionAgentModels.PHASE_FAILED,
                "Failed",
                "Accessibility Screen Control disconnected."
            );
            return;
        }

        hideCoachingOverlayImmediate();
        final String stepSummary = "S" + agentStep + ":" + decision.action
            + (!decision.text.isEmpty() ? "(" + decision.text + ")" : "");
        final long actionT0 = System.currentTimeMillis();

        if (ActionAgentModels.ACTION_OPEN_APP.equals(decision.action)) {
            boolean opened = accessSvc.openApp(this, decision.text);
            totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
            agentHistory.add(stepSummary + (opened ? "[ok]" : "[not found]"));
            if (!opened) {
                taskFailedActionCount++;
                finishActionAgentWithOutcome(
                    ActionAgentModels.PHASE_FAILED,
                    "Failed",
                    "Could not find app \"" + decision.text + "\" on this phone."
                );
                return;
            }
            waitForUiChange(runId, ScreenAgentRouter.expectedPackagePrefix(decision.text), 950L, () -> runNextAgentStep(runId));
            return;
        }

        if (ActionAgentModels.ACTION_TAP.equals(decision.action)) {
            accessSvc.tapNodeOrCoordinates(decision.targetId, decision.x, decision.y, (ok, detail) -> {
                if (runId != agentRunId || destroyed || !agentActive || agentPaused) return;
                totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                if (!ok) taskFailedActionCount++;
                agentHistory.add(stepSummary + (ok ? "[ok]" : "[err:" + detail + "]"));
                waitForUiChange(runId, "", 650L, () -> runNextAgentStep(runId));
            });
            return;
        }

        if (ActionAgentModels.ACTION_TYPE.equals(decision.action)) {
            accessSvc.typeText(
                decision.targetId,
                decision.x,
                decision.y,
                decision.text,
                decision.submit,
                (ok, detail) -> {
                    if (runId != agentRunId || destroyed || !agentActive || agentPaused) return;
                    totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                    if (!ok) taskFailedActionCount++;
                    agentHistory.add(stepSummary + (ok ? "[ok]" : "[err:" + detail + "]"));
                    waitForUiChange(runId, "", 750L, () -> runNextAgentStep(runId));
                }
            );
            return;
        }

        if (ActionAgentModels.ACTION_SCROLL.equals(decision.action)) {
            accessSvc.scrollScreen(decision.text, (ok, detail) -> {
                if (runId != agentRunId || destroyed || !agentActive || agentPaused) return;
                totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
                if (!ok) taskFailedActionCount++;
                agentHistory.add(stepSummary + (ok ? "[ok]" : "[" + detail + "]"));
                waitForUiChange(runId, "", 550L, () -> runNextAgentStep(runId));
            });
            return;
        }

        if (
            ActionAgentModels.ACTION_BACK.equals(decision.action)
            || ActionAgentModels.ACTION_HOME.equals(decision.action)
            || ActionAgentModels.ACTION_RECENTS.equals(decision.action)
        ) {
            boolean ok = accessSvc.performGlobalNavigation(decision.action);
            totalActionLatencyMs += Math.max(0L, System.currentTimeMillis() - actionT0);
            if (!ok) taskFailedActionCount++;
            agentHistory.add(stepSummary + (ok ? "[ok]" : "[err]"));
            waitForUiChange(runId, "", 550L, () -> runNextAgentStep(runId));
            return;
        }

        if (ActionAgentModels.ACTION_WAIT.equals(decision.action)) {
            long waitMs = 650L;
            try {
                if (!decision.text.isEmpty()) {
                    waitMs = Math.max(300L, Math.min(1800L, Long.parseLong(decision.text.replaceAll("[^0-9]", ""))));
                }
            } catch (Exception ignored) {
                waitMs = 650L;
            }
            agentHistory.add(stepSummary + "[ok]");
            waitForUiChange(runId, "", waitMs, () -> runNextAgentStep(runId));
            return;
        }

        // ASK_USER fallback
        agentPaused = true;
        pendingApprovalDecision = null;
        showDock(ScreenCoachOrbView.OrbVisualState.PAUSED, "Input Needed", false);
        if (dockView != null) {
            dockView.showApprovalCard("JARVIS Needs Guidance", decision.spokenStatus, false);
        }
        speakText(decision.spokenStatus);
    }

    private void showAgentHighlightReticle(JarvisAccessibilityService.HighlightBounds hb, String spokenHint) {
        if (hb == null) return;
        ArrayList<ScreenCoachModels.Highlight> items = new ArrayList<>();
        items.add(new ScreenCoachModels.Highlight(
            ScreenCoachModels.TYPE_RING,
            hb.x,
            hb.y,
            hb.width,
            hb.height,
            hb.x,
            hb.y,
            agentStep,
            hb.label
        ));
        showCoachingOverlay(new ScreenCoachModels.CoachingResult(spokenHint, items, true));
    }

    private static boolean isVisualHeavyPackage(String pkg) {
        if (pkg == null) return false;
        String lower = pkg.toLowerCase(Locale.US);
        return lower.contains("chess")
            || lower.contains("game")
            || lower.contains("freefire")
            || lower.contains("pubg");
    }

    private void showAgentBarWithPhase(
        String phase,
        int step,
        int maxSteps,
        String statusText,
        boolean paused,
        int progressPercent
    ) {
        if (windowManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            return;
        }
        if (agentBarView == null) {
            agentBarView = new ScreenCoachAgentBarView(this, new ScreenCoachAgentBarView.BarCallbacks() {
                @Override
                public void onTogglePause() {
                    togglePauseActionAgent();
                }

                @Override
                public void onEmergencyStop() {
                    stopActionAgentInternal("Stopped by user.", true);
                }
            });
        }
        agentBarView.updateProgressWithPhase(phase, step, maxSteps, statusText, paused, progressPercent);
        attachAgentBarIfNeeded();
    }

    private void attachAgentBarIfNeeded() {
        if (agentBarView == null || agentBarAdded || windowManager == null) return;
        float density = getResources().getDisplayMetrics().density;
        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int barWidth = Math.min(dm.widthPixels, Math.round(460f * density));
        agentBarParams = new WindowManager.LayoutParams(
            barWidth,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        agentBarParams.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        agentBarParams.y = Math.round(34f * density);
        try {
            windowManager.addView(agentBarView, agentBarParams);
            agentBarAdded = true;
        } catch (Throwable ignored) {
            agentBarAdded = false;
        }
    }

    private void showAgentBar(int step, int maxSteps, String statusText, boolean paused) {
        if (windowManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            return;
        }
        if (agentBarView == null) {
            agentBarView = new ScreenCoachAgentBarView(this, new ScreenCoachAgentBarView.BarCallbacks() {
                @Override
                public void onTogglePause() {
                    togglePauseActionAgent();
                }

                @Override
                public void onEmergencyStop() {
                    stopActionAgentInternal("Stopped by user.", true);
                }
            });
        }
        agentBarView.updateProgress(step, maxSteps, statusText, paused);
        if (!agentBarAdded) {
            float density = getResources().getDisplayMetrics().density;
            int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
            DisplayMetrics dm = getResources().getDisplayMetrics();
            int barWidth = Math.min(dm.widthPixels, Math.round(460f * density));
            agentBarParams = new WindowManager.LayoutParams(
                barWidth,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            agentBarParams.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            agentBarParams.y = Math.round(34f * density);
            try {
                windowManager.addView(agentBarView, agentBarParams);
                agentBarAdded = true;
            } catch (Throwable ignored) {
                agentBarAdded = false;
            }
        }
    }

    private void removeAgentBar() {
        if (agentBarView != null) {
            agentBarView.destroy();
            if (agentBarAdded && windowManager != null) {
                try {
                    windowManager.removeView(agentBarView);
                } catch (Exception ignored) {}
            }
            agentBarView = null;
            agentBarAdded = false;
        }
    }

    private void registerShakeDetector() {
        if (shakeRegistered || sensorManager == null) return;
        Sensor accel = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        if (accel != null) {
            try {
                shakeRegistered = sensorManager.registerListener(
                    shakeListener,
                    accel,
                    SensorManager.SENSOR_DELAY_UI
                );
            } catch (Exception ignored) {
                shakeRegistered = false;
            }
        }
    }

    private void unregisterShakeDetector() {
        if (shakeRegistered && sensorManager != null) {
            try {
                sensorManager.unregisterListener(shakeListener);
            } catch (Exception ignored) {}
            shakeRegistered = false;
        }
    }

    private interface FrameCallback {
        void onFrame(byte[] jpegBytes);
    }

    private void captureSingleFrameJpeg(FrameCallback callback) {
        captureSingleFrameJpeg(callback, MAX_CAPTURE_WIDTH, JPEG_QUALITY);
    }

    private void captureSingleFrameJpeg(FrameCallback callback, int maxWidth, int jpegQuality) {
        if (mediaProjection == null || captureHandler == null || settingsRepo.isScreenCoachPrivacyPaused()) {
            mainHandler.post(() -> callback.onFrame(null));
            return;
        }
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int rawW = Math.max(320, dm.widthPixels);
        int rawH = Math.max(320, dm.heightPixels);
        screenDensityDpi = dm.densityDpi;

        int safeMaxW = Math.max(320, maxWidth);
        float scale = rawW > safeMaxW ? ((float) safeMaxW / rawW) : 1f;
        int targetW = Math.max(320, Math.round(rawW * scale));
        int targetH = Math.max(320, Math.round(rawH * scale));
        final int safeQuality = Math.max(45, Math.min(90, jpegQuality));

        captureHandler.post(() -> {
            try {
                if (imageReader == null || captureWidth != targetW || captureHeight != targetH || virtualDisplay == null) {
                    releaseCaptureSurfaceOnly();
                    captureWidth = targetW;
                    captureHeight = targetH;
                    imageReader = ImageReader.newInstance(
                        targetW,
                        targetH,
                        android.graphics.PixelFormat.RGBA_8888,
                        2
                    );
                    virtualDisplay = mediaProjection.createVirtualDisplay(
                        "JarvisScreenCoachDisplay",
                        targetW,
                        targetH,
                        screenDensityDpi,
                        DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                        imageReader.getSurface(),
                        null,
                        captureHandler
                    );
                }

                // Short compositor settle before reading single frame
                captureHandler.postDelayed(() -> {
                    byte[] jpeg = readLatestJpegFromReader(safeQuality);
                    mainHandler.post(() -> callback.onFrame(jpeg));
                }, 80L);
            } catch (Throwable t) {
                Log.e(TAG, "Single-frame capture error", t);
                mainHandler.post(() -> callback.onFrame(null));
            }
        });
    }

    private byte[] readLatestJpegFromReader(int jpegQuality) {
        if (imageReader == null) return null;
        Image image = null;
        Bitmap rawBitmap = null;
        Bitmap croppedBitmap = null;
        try {
            image = imageReader.acquireLatestImage();
            if (image == null) {
                Thread.sleep(60L);
                image = imageReader.acquireLatestImage();
            }
            if (image == null) return null;

            Image.Plane[] planes = image.getPlanes();
            ByteBuffer buffer = planes[0].getBuffer();
            int pixelStride = planes[0].getPixelStride();
            int rowStride = planes[0].getRowStride();
            int rowPadding = rowStride - pixelStride * captureWidth;

            int bmpWidth = captureWidth + Math.max(0, rowPadding / Math.max(1, pixelStride));
            rawBitmap = Bitmap.createBitmap(bmpWidth, captureHeight, Bitmap.Config.ARGB_8888);
            rawBitmap.copyPixelsFromBuffer(buffer);

            Bitmap target = rawBitmap;
            if (bmpWidth != captureWidth) {
                croppedBitmap = Bitmap.createBitmap(rawBitmap, 0, 0, captureWidth, captureHeight);
                target = croppedBitmap;
            }

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            target.compress(Bitmap.CompressFormat.JPEG, jpegQuality, baos);
            return baos.size() == 0 ? null : baos.toByteArray();
        } catch (Throwable t) {
            Log.e(TAG, "JPEG encode error", t);
            return null;
        } finally {
            if (image != null) {
                try { image.close(); } catch (Exception ignored) {}
            }
            if (croppedBitmap != null && !croppedBitmap.isRecycled()) {
                croppedBitmap.recycle();
            }
            if (rawBitmap != null && !rawBitmap.isRecycled()) {
                rawBitmap.recycle();
            }
        }
    }

    private void showCoachingOverlay(ScreenCoachModels.CoachingResult result) {
        if (windowManager == null || result == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            return;
        }
        mainHandler.removeCallbacks(autoHideRunnable);
        if (overlayView == null) {
            overlayView = new ScreenCoachOverlayView(this);
        }
        overlayView.setCoaching(result.highlights, result.spokenReply);

        if (!overlayAdded) {
            int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                    | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            try {
                windowManager.addView(overlayView, params);
                overlayAdded = true;
            } catch (Throwable t) {
                Log.w(TAG, "Unable to attach coaching overlay", t);
                overlayAdded = false;
                return;
            }
        }
        coachState.updateFromService(
            settingsRepo.isScreenCoachPrivacyPaused() ? ScreenCoachState.Status.PAUSED : ScreenCoachState.Status.ACTIVE,
            settingsRepo.isScreenCoachPrivacyPaused(),
            mediaProjection != null,
            overlayAdded
        );

        int durationSec = settingsRepo.getScreenCoachOverlayDurationSec();
        if (durationSec > 0) {
            mainHandler.postDelayed(autoHideRunnable, durationSec * 1000L);
        }
    }

    private void fadeOutAndHideCoachingOverlay() {
        mainHandler.removeCallbacks(autoHideRunnable);
        if (overlayView != null && overlayAdded) {
            overlayView.fadeOutAndClear(this::detachOverlayView);
        } else {
            detachOverlayView();
        }
    }

    private void hideCoachingOverlayImmediate() {
        mainHandler.removeCallbacks(autoHideRunnable);
        if (overlayView != null) {
            overlayView.clearOverlay();
        }
        detachOverlayView();
    }

    private void detachOverlayView() {
        if (overlayView != null && overlayAdded && windowManager != null) {
            try {
                windowManager.removeView(overlayView);
            } catch (Exception ignored) {
                // Ignore already removed view
            }
            overlayAdded = false;
        }
        coachState.updateFromService(
            mediaProjection != null
                ? (settingsRepo.isScreenCoachPrivacyPaused() ? ScreenCoachState.Status.PAUSED : ScreenCoachState.Status.ACTIVE)
                : ScreenCoachState.Status.OFF,
            settingsRepo.isScreenCoachPrivacyPaused(),
            mediaProjection != null,
            false
        );
    }

    private void initTts() {
        try {
            textToSpeech = new TextToSpeech(this, status -> {
                if (status == TextToSpeech.SUCCESS && textToSpeech != null) {
                    int res = textToSpeech.setLanguage(new Locale("en", "IN"));
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        textToSpeech.setLanguage(Locale.US);
                    }
                    textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String utteranceId) {
                            if (sharedMicManager != null) sharedMicManager.onTtsStarted();
                        }
                        @Override public void onDone(String utteranceId) {
                            if (sharedMicManager != null) sharedMicManager.onTtsFinished();
                        }
                        @Override public void onError(String utteranceId) {
                            if (sharedMicManager != null) sharedMicManager.onTtsFinished();
                        }
                    });
                    ttsReady = true;
                }
            });
        } catch (Throwable ignored) {
            ttsReady = false;
        }
    }

    private void speakText(String text) {
        if (!ttsReady || textToSpeech == null || text == null || text.trim().isEmpty()) return;
        stopSpeechRecognitionCleanly();
        if (sharedMicManager != null) sharedMicManager.onTtsStarted();
        try {
            textToSpeech.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "jarvis-screen-coach");
        } catch (Exception ignored) {
            if (sharedMicManager != null) sharedMicManager.onTtsFinished();
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "JARVIS Screen Coach",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Controls for on-demand screen guidance and Privacy Pause.");
            nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(boolean privacyPaused) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(this, 10, openIntent, piFlags);

        Intent pauseIntent = new Intent(this, ScreenCoachService.class);
        pauseIntent.setAction(ACTION_TOGGLE_PRIVACY);
        PendingIntent pausePi = PendingIntent.getService(this, 11, pauseIntent, piFlags);

        Intent stopIntent = new Intent(this, ScreenCoachService.class);
        stopIntent.setAction(agentActive ? ACTION_STOP_AGENT : ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 12, stopIntent, piFlags);

        String title;
        String text;
        if (privacyPaused) {
            title = "Screen access paused.";
            text = "Capture & autonomous actions blocked until resumed.";
        } else if (agentActive) {
            title = "JARVIS Action Agent: Step " + Math.max(1, agentStep) + "/" + agentMaxSteps;
            text = agentPaused ? "Paused — awaiting approval or resume." : "Autonomous control active. Tap STOP anytime.";
        } else {
            title = "JARVIS Screen Coach: Active";
            text = "Tap the floating orb to snap & ask.";
        }

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openPi)
            .addAction(
                0,
                privacyPaused ? "Resume" : "Privacy Pause",
                pausePi
            )
            .addAction(0, agentActive ? "STOP" : "Stop Sharing", stopPi)
            .build();
    }

    private void updateForegroundNotification(boolean privacyPaused) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            try {
                nm.notify(NOTIFICATION_ID, buildNotification(privacyPaused));
            } catch (Exception ignored) {
                // Ignore if notification permission revoked
            }
        }
    }

    @SuppressWarnings("deprecation")
    private static Intent getParcelableIntentExtra(Intent intent, String key) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(key, Intent.class);
        }
        return intent.getParcelableExtra(key);
    }

    private void destroySpeechRecognizer() {
        if (speechRecognizer != null) {
            try {
                speechRecognizer.destroy();
            } catch (Exception ignored) {
                // Ignore destroy error
            }
            speechRecognizer = null;
        }
    }

    private void releaseCaptureSurfaceOnly() {
        if (virtualDisplay != null) {
            try { virtualDisplay.release(); } catch (Exception ignored) {}
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try { imageReader.close(); } catch (Exception ignored) {}
            imageReader = null;
        }
    }

    private void releaseProjectionResources() {
        releaseClipRecorderOnly();
        releaseCaptureSurfaceOnly();
        if (mediaProjection != null) {
            try { mediaProjection.unregisterCallback(projectionCallback); } catch (Exception ignored) {}
            try { mediaProjection.stop(); } catch (Exception ignored) {}
            mediaProjection = null;
        }
    }

    private void startScreenClipRecordingInternal(int maxSec) {
        if (clipRecordingActive || mediaProjection == null) return;
        mainHandler.removeCallbacks(clipAutoStopRunnable);
        releaseClipRecorderOnly();

        DisplayMetrics dm = getResources().getDisplayMetrics();
        int rawW = Math.max(320, dm.widthPixels);
        int rawH = Math.max(320, dm.heightPixels);
        float scale = rawW > 720 ? (720f / rawW) : 1f;
        int targetW = Math.max(320, (Math.round(rawW * scale) / 2) * 2);
        int targetH = Math.max(320, (Math.round(rawH * scale) / 2) * 2);

        File outFile = new File(getCacheDir(), "jarvis_screen_clip_" + System.currentTimeMillis() + ".mp4");
        clipOutputFile = outFile;

        MediaRecorder recorder = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
            ? new MediaRecorder(this)
            : new MediaRecorder();

        boolean hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
        if (hasMic) {
            try {
                recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            } catch (Exception ignored) {
                hasMic = false;
            }
        }
        recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE);
        recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
        if (hasMic) {
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioEncodingBitRate(96_000);
            recorder.setAudioSamplingRate(44_100);
        }
        recorder.setVideoSize(targetW, targetH);
        recorder.setVideoFrameRate(24);
        recorder.setVideoEncodingBitRate(1_800_000);
        recorder.setMaxDuration(maxSec * 1000);
        recorder.setOutputFile(outFile.getAbsolutePath());
        recorder.setOnInfoListener((mr, what, extra) -> {
            if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) {
                stopScreenClipRecordingInternal();
            }
        });

        try {
            recorder.prepare();
            clipVirtualDisplay = mediaProjection.createVirtualDisplay(
                "JarvisScreenClipDisplay",
                targetW,
                targetH,
                dm.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                recorder.getSurface(),
                null,
                mainHandler
            );
            recorder.start();
            clipRecorder = recorder;
            clipRecordingActive = true;
            clipStartedAtMs = System.currentTimeMillis();
            mainHandler.postDelayed(clipAutoStopRunnable, maxSec * 1000L);
        } catch (Throwable t) {
            releaseClipRecorderOnly();
            try { outFile.delete(); } catch (Exception ignored) {}
            notifyClipListener(null, null, 0, "Screen Clip recorder failed: " + t.getMessage());
        }
    }

    private void stopScreenClipRecordingInternal() {
        mainHandler.removeCallbacks(clipAutoStopRunnable);
        if (!clipRecordingActive || clipRecorder == null) {
            releaseClipRecorderOnly();
            return;
        }
        clipRecordingActive = false;
        int durationSec = Math.max(1, (int) Math.round((System.currentTimeMillis() - clipStartedAtMs) / 1000.0));
        File recordedFile = clipOutputFile;
        try {
            clipRecorder.stop();
        } catch (Exception ignored) {
            // Stop errors can happen on very short (<1s) clips
        }
        releaseClipRecorderOnly();

        if (recordedFile == null || !recordedFile.exists() || recordedFile.length() == 0) {
            notifyClipListener(null, null, 0, "Screen clip was empty. Try recording for at least 1 second.");
            return;
        }

        if (captureHandler != null) {
            captureHandler.post(() -> {
                String posterB64 = extractClipPosterBase64(recordedFile.getAbsolutePath());
                mainHandler.post(() -> notifyClipListener(recordedFile.getAbsolutePath(), posterB64, durationSec, null));
            });
        } else {
            notifyClipListener(recordedFile.getAbsolutePath(), null, durationSec, null);
        }
    }

    private void releaseClipRecorderOnly() {
        clipRecordingActive = false;
        if (clipVirtualDisplay != null) {
            try { clipVirtualDisplay.release(); } catch (Exception ignored) {}
            clipVirtualDisplay = null;
        }
        if (clipRecorder != null) {
            try { clipRecorder.reset(); } catch (Exception ignored) {}
            try { clipRecorder.release(); } catch (Exception ignored) {}
            clipRecorder = null;
        }
    }

    private String extractClipPosterBase64(String filePath) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(filePath);
            Bitmap frame = retriever.getFrameAtTime(200_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (frame == null) frame = retriever.getFrameAtTime(0L);
            if (frame == null) return null;
            int w = frame.getWidth();
            int h = frame.getHeight();
            int maxDim = Math.max(w, h);
            Bitmap target = frame;
            if (maxDim > 720) {
                float s = 720f / maxDim;
                target = Bitmap.createScaledBitmap(frame, Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)), true);
                frame.recycle();
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            target.compress(Bitmap.CompressFormat.JPEG, 75, baos);
            target.recycle();
            return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return null;
        } finally {
            try { retriever.release(); } catch (Exception ignored) {}
        }
    }

    private void notifyClipListener(String path, String posterB64, int durationSec, String error) {
        ScreenClipListener listener = sharedClipListener;
        if (listener != null) {
            mainHandler.post(() -> listener.onClipCaptured(path, posterB64, durationSec, error));
        }
    }

    private void stopSelfCleanly() {
        mainHandler.removeCallbacks(clipAutoStopRunnable);
        agentActive = false;
        agentPaused = false;
        pendingApprovalDecision = null;
        unregisterShakeDetector();
        JarvisAccessibilityService.setAgentEmergencyStopArmed(false, null);
        removeAgentBar();
        releaseClipRecorderOnly();
        dismissDock();
        hideCoachingOverlayImmediate();
        removeOrb();
        releaseProjectionResources();
        capturedScreenshotJpeg = null;
        lastCoachingResult = null;
        coachState.resetOff();
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {
            // Ignore foreground stop edge cases
        }
        stopSelf();
    }

    private void removeOrb() {
        cancelOrbSnap();
        if (orbView != null) {
            orbView.stopAnimations();
            if (windowManager != null) {
                try {
                    windowManager.removeView(orbView);
                } catch (Exception ignored) {
                    // Ignore already removed view
                }
            }
            orbView = null;
        }
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        agentRunId++;
        clearPendingUiWait();
        JarvisAccessibilityService.setUiChangeListener(null);
        mainHandler.removeCallbacksAndMessages(null);
        agentActive = false;
        agentPaused = false;
        unregisterShakeDetector();
        JarvisAccessibilityService.setAgentEmergencyStopArmed(false, null);
        removeAgentBar();
        coachState.removeListener(stateListener);
        cancelActiveGeminiRequest();
        stopSpeechRecognitionCleanly();
        dismissDock();
        if (dockView != null) {
            dockView.destroy();
            dockView = null;
        }
        hideCoachingOverlayImmediate();
        removeOrb();
        releaseProjectionResources();
        capturedScreenshotJpeg = null;
        lastCoachingResult = null;
        if (textToSpeech != null) {
            try { textToSpeech.stop(); textToSpeech.shutdown(); } catch (Exception ignored) {}
            textToSpeech = null;
        }
        if (captureThread != null) {
            try { captureThread.quitSafely(); } catch (Exception ignored) {}
            captureThread = null;
        }
        coachState.resetOff();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

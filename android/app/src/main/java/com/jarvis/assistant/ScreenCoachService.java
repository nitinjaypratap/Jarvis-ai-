package com.jarvis.assistant;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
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
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Locale;

/**
 * On-demand Foreground Service ("JARVIS Visual Coach") using MediaProjection + ImageReader +
 * VirtualDisplay for memory-safe, single-frame JPEG screen capture (max 1080px wide, quality 75).
 * Designed for 6GB RAM Android devices and free-tier Gemini API quotas: captures strictly on
 * floating bubble tap or explicit voice trigger, never streams continuous video frames.
 */
public final class ScreenCoachService extends Service {

    private static final String TAG = "JarvisScreenCoachSvc";
    private static final String CHANNEL_ID = "jarvis_screen_coach_channel";
    private static final int NOTIFICATION_ID = 4208;
    private static final int MAX_CAPTURE_WIDTH = 1080;
    private static final int JPEG_QUALITY = 75;
    private static final String DEFAULT_SCREEN_PROMPT = "Analyze this screen and guide my next best tap or move.";

    public static final String ACTION_START = "com.jarvis.assistant.ACTION_SCREEN_COACH_START";
    public static final String ACTION_STOP = "com.jarvis.assistant.ACTION_SCREEN_COACH_STOP";
    public static final String ACTION_TOGGLE_PRIVACY = "com.jarvis.assistant.ACTION_SCREEN_COACH_TOGGLE_PRIVACY";
    public static final String ACTION_SET_PRIVACY = "com.jarvis.assistant.ACTION_SCREEN_COACH_SET_PRIVACY";
    public static final String ACTION_SNAP_ASK = "com.jarvis.assistant.ACTION_SCREEN_COACH_SNAP_ASK";
    public static final String ACTION_HIDE_OVERLAY = "com.jarvis.assistant.ACTION_SCREEN_COACH_HIDE_OVERLAY";

    public static final String EXTRA_RESULT_CODE = "result_code";
    public static final String EXTRA_RESULT_DATA = "result_data";
    public static final String EXTRA_PRIVACY_PAUSED = "privacy_paused";
    public static final String EXTRA_PROMPT = "prompt";

    private static volatile MicrophoneStateManager sharedMicManager;

    public static void attachMicManager(MicrophoneStateManager micManager) {
        sharedMicManager = micManager;
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private HandlerThread captureThread;
    private Handler captureHandler;
    private final Runnable autoHideRunnable = this::hideCoachingOverlay;

    private WindowManager windowManager;
    private View bubbleView;
    private TextView bubbleBadge;
    private WindowManager.LayoutParams bubbleParams;
    private ScreenCoachOverlayView overlayView;
    private boolean overlayAdded = false;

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
    private volatile boolean captureInFlight = false;
    private volatile boolean destroyed = false;

    private final MediaProjection.Callback projectionCallback = new MediaProjection.Callback() {
        @Override
        public void onStop() {
            Log.i(TAG, "MediaProjection stopped by system");
            stopSelfCleanly();
        }
    };

    private final ScreenCoachState.Listener stateListener = snapshot -> mainHandler.post(() -> {
        if (!destroyed) {
            updateBubbleAppearance(snapshot.privacyPaused, captureInFlight);
            updateForegroundNotification(snapshot.privacyPaused);
        }
    });

    @Override
    public void onCreate() {
        super.onCreate();
        settingsRepo = SettingsRepository.getInstance(this);
        geminiService = new GeminiService(this);
        coachState = ScreenCoachState.getInstance();
        coachState.setOverlayDurationSec(settingsRepo.getScreenCoachOverlayDurationSec());
        coachState.setPrivacyPaused(settingsRepo.isScreenCoachPrivacyPaused());
        coachState.addListener(stateListener);

        windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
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
            hideCoachingOverlay();
            return START_STICKY;
        }

        if (ACTION_SNAP_ASK.equals(action)) {
            String customPrompt = intent.getStringExtra(EXTRA_PROMPT);
            if (customPrompt != null && !customPrompt.trim().isEmpty()) {
                triggerCaptureWithPrompt(customPrompt.trim());
            } else {
                triggerSnapAndAsk();
            }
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
                showFloatingBubble();
                coachState.updateFromService(
                    privacyPaused ? ScreenCoachState.Status.PAUSED : ScreenCoachState.Status.ACTIVE,
                    privacyPaused,
                    mediaProjection != null,
                    overlayAdded
                );
            } catch (Throwable t) {
                Log.e(TAG, "Failed to start ScreenCoachService", t);
                coachState.setLastError("Could not start Screen Coach: " + (t.getMessage() != null ? t.getMessage() : "unknown error"));
                stopSelfCleanly();
                return START_NOT_STICKY;
            }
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
            hideCoachingOverlay();
        }
        coachState.setPrivacyPaused(paused);
        updateBubbleAppearance(paused, captureInFlight);
        updateForegroundNotification(paused);
    }

    private void showFloatingBubble() {
        if (bubbleView != null || windowManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            coachState.setLastError("Display over other apps permission is missing.");
            return;
        }

        float density = getResources().getDisplayMetrics().density;
        int sizePx = Math.round(54f * density);

        FrameLayout container = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(Color.argb(232, 6, 18, 36));
        bg.setStroke(Math.round(2.5f * density), Color.rgb(34, 211, 238));
        container.setBackground(bg);
        container.setElevation(10f * density);

        TextView label = new TextView(this);
        label.setText("J");
        label.setTextSize(20f);
        label.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        label.setTextColor(Color.rgb(103, 232, 249));
        label.setGravity(Gravity.CENTER);
        container.addView(label, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        bubbleBadge = label;
        bubbleView = container;

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        bubbleParams = new WindowManager.LayoutParams(
            sizePx,
            sizePx,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        bubbleParams.gravity = Gravity.TOP | Gravity.START;
        bubbleParams.x = Math.round(16f * density);
        bubbleParams.y = Math.round(180f * density);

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

        container.setOnTouchListener((v, event) -> {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    initialX[0] = bubbleParams.x;
                    initialY[0] = bubbleParams.y;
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
                    bubbleParams.x = initialX[0] + dx;
                    bubbleParams.y = initialY[0] + dy;
                    try {
                        windowManager.updateViewLayout(bubbleView, bubbleParams);
                    } catch (Exception ignored) {
                        // Ignore layout update race during teardown
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    mainHandler.removeCallbacks(longPressRunnable);
                    if (!moved[0] && !longPressed[0]) {
                        v.performClick();
                        triggerSnapAndAsk();
                    }
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    mainHandler.removeCallbacks(longPressRunnable);
                    return true;
                default:
                    return false;
            }
        });

        try {
            windowManager.addView(bubbleView, bubbleParams);
            updateBubbleAppearance(settingsRepo.isScreenCoachPrivacyPaused(), captureInFlight);
        } catch (Throwable t) {
            Log.w(TAG, "Unable to add floating bubble overlay", t);
            bubbleView = null;
            coachState.setLastError("Overlay permission required to show floating bubble.");
        }
    }

    private void updateBubbleAppearance(boolean privacyPaused, boolean busy) {
        if (bubbleView == null || bubbleBadge == null) return;
        float density = getResources().getDisplayMetrics().density;
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        if (privacyPaused) {
            bg.setColor(Color.argb(228, 45, 22, 10));
            bg.setStroke(Math.round(2.5f * density), Color.rgb(245, 158, 11));
            bubbleBadge.setText("||");
            bubbleBadge.setTextColor(Color.rgb(252, 211, 77));
        } else if (busy) {
            bg.setColor(Color.argb(235, 8, 47, 73));
            bg.setStroke(Math.round(3f * density), Color.rgb(56, 189, 248));
            bubbleBadge.setText("...");
            bubbleBadge.setTextColor(Color.rgb(224, 242, 254));
        } else {
            bg.setColor(Color.argb(232, 6, 18, 36));
            bg.setStroke(Math.round(2.5f * density), Color.rgb(34, 211, 238));
            bubbleBadge.setText("J");
            bubbleBadge.setTextColor(Color.rgb(103, 232, 249));
        }
        bubbleView.setBackground(bg);
    }

    private void triggerSnapAndAsk() {
        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            speakText("Screen Coach is paused for privacy. Resume when ready.");
            return;
        }
        if (captureInFlight) return;
        captureInFlight = true;
        updateBubbleAppearance(false, true);

        // Temporarily hide existing overlay so snapshot sees the clean app screen
        hideCoachingOverlay();
        captureSingleFrameJpeg(jpegBytes -> {
            if (jpegBytes == null || jpegBytes.length == 0) {
                captureInFlight = false;
                updateBubbleAppearance(settingsRepo.isScreenCoachPrivacyPaused(), false);
                coachState.setLastError("Could not capture screen frame.");
                return;
            }
            listenForQuestionOrSendDefault(jpegBytes);
        });
    }

    private void triggerCaptureWithPrompt(String prompt) {
        if (settingsRepo.isScreenCoachPrivacyPaused()) {
            speakText("Screen Coach is paused for privacy.");
            return;
        }
        if (captureInFlight) return;
        captureInFlight = true;
        updateBubbleAppearance(false, true);
        hideCoachingOverlay();
        captureSingleFrameJpeg(jpegBytes -> {
            if (jpegBytes == null || jpegBytes.length == 0) {
                captureInFlight = false;
                updateBubbleAppearance(settingsRepo.isScreenCoachPrivacyPaused(), false);
                coachState.setLastError("Could not capture screen frame.");
                return;
            }
            sendSnapshotToGemini(jpegBytes, prompt);
        });
    }

    private interface FrameCallback {
        void onFrame(byte[] jpegBytes);
    }

    private void captureSingleFrameJpeg(FrameCallback callback) {
        if (mediaProjection == null || captureHandler == null) {
            mainHandler.post(() -> callback.onFrame(null));
            return;
        }
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int rawW = Math.max(320, dm.widthPixels);
        int rawH = Math.max(320, dm.heightPixels);
        screenDensityDpi = dm.densityDpi;

        float scale = rawW > MAX_CAPTURE_WIDTH ? ((float) MAX_CAPTURE_WIDTH / rawW) : 1f;
        int targetW = Math.max(320, Math.round(rawW * scale));
        int targetH = Math.max(320, Math.round(rawH * scale));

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

                // Wait briefly for compositor to publish a crisp frame
                captureHandler.postDelayed(() -> {
                    byte[] jpeg = readLatestJpegFromReader();
                    mainHandler.post(() -> callback.onFrame(jpeg));
                }, 140L);
            } catch (Throwable t) {
                Log.e(TAG, "Single-frame capture error", t);
                mainHandler.post(() -> callback.onFrame(null));
            }
        });
    }

    private byte[] readLatestJpegFromReader() {
        if (imageReader == null) return null;
        Image image = null;
        Bitmap rawBitmap = null;
        Bitmap croppedBitmap = null;
        try {
            image = imageReader.acquireLatestImage();
            if (image == null) {
                Thread.sleep(90L);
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
            target.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, baos);
            return baos.toByteArray();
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

    private void listenForQuestionOrSendDefault(byte[] jpegBytes) {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            sendSnapshotToGemini(jpegBytes, DEFAULT_SCREEN_PROMPT);
            return;
        }

        Runnable startRecognition = () -> {
            try {
                destroySpeechRecognizer();
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
                if (sharedMicManager != null) {
                    sharedMicManager.attachSpeechRecognizer(speechRecognizer);
                }
                speechRecognizer.setRecognitionListener(new RecognitionListener() {
                    private boolean handled = false;

                    private void dispatchOnce(String spoken) {
                        if (handled) return;
                        handled = true;
                        if (sharedMicManager != null) sharedMicManager.onSpeechRecognitionFinished();
                        destroySpeechRecognizer();
                        String finalPrompt = (spoken != null && !spoken.trim().isEmpty())
                            ? spoken.trim()
                            : DEFAULT_SCREEN_PROMPT;
                        sendSnapshotToGemini(jpegBytes, finalPrompt);
                    }

                    @Override public void onReadyForSpeech(android.os.Bundle params) {}
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {}
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}

                    @Override
                    public void onError(int error) {
                        dispatchOnce(DEFAULT_SCREEN_PROMPT);
                    }

                    @Override
                    public void onResults(android.os.Bundle results) {
                        ArrayList<String> matches = results != null
                            ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        dispatchOnce(matches != null && !matches.isEmpty() ? matches.get(0) : DEFAULT_SCREEN_PROMPT);
                    }

                    @Override public void onPartialResults(android.os.Bundle partialResults) {}
                    @Override public void onEvent(int eventType, android.os.Bundle params) {}
                });

                Intent recIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
                recIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                speechRecognizer.startListening(recIntent);
            } catch (Throwable t) {
                if (sharedMicManager != null) sharedMicManager.onSpeechRecognitionFinished();
                destroySpeechRecognizer();
                sendSnapshotToGemini(jpegBytes, DEFAULT_SCREEN_PROMPT);
            }
        };

        if (sharedMicManager != null) {
            sharedMicManager.prepareForSpeechRecognition(startRecognition);
        } else {
            mainHandler.post(startRecognition);
        }
    }

    private void sendSnapshotToGemini(byte[] jpegBytes, String prompt) {
        String visionModel = settingsRepo.getGeminiVisionModel();
        geminiService.analyzeScreenVision(
            "coach_" + System.currentTimeMillis(),
            jpegBytes,
            prompt,
            visionModel,
            new GeminiService.GeminiCallback() {
                @Override
                public void onSuccess(String text, String modelUsed, long latencyMs) {
                    mainHandler.post(() -> {
                        captureInFlight = false;
                        updateBubbleAppearance(settingsRepo.isScreenCoachPrivacyPaused(), false);
                        if (settingsRepo.isScreenCoachPrivacyPaused() || destroyed) return;

                        ScreenCoachModels.CoachingResult parsed = ScreenCoachModels.parseResponse(text);
                        coachState.setLastReply(parsed.spokenReply, modelUsed);
                        showCoachingOverlay(parsed);
                        speakText(parsed.spokenReply);
                    });
                }

                @Override
                public void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted) {
                    mainHandler.post(() -> {
                        captureInFlight = false;
                        updateBubbleAppearance(settingsRepo.isScreenCoachPrivacyPaused(), false);
                        String msg = humanMessage != null ? humanMessage : "Vision analysis failed.";
                        coachState.setLastError(msg);
                        speakText(msg);
                    });
                }
            }
        );
    }

    private void showCoachingOverlay(ScreenCoachModels.CoachingResult result) {
        if (windowManager == null) return;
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

    private void hideCoachingOverlay() {
        mainHandler.removeCallbacks(autoHideRunnable);
        if (overlayView != null) {
            overlayView.clearOverlay();
            if (overlayAdded && windowManager != null) {
                try {
                    windowManager.removeView(overlayView);
                } catch (Exception ignored) {
                    // Ignore already removed view
                }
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
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 12, stopIntent, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle(privacyPaused ? "JARVIS Screen Coach: Paused" : "JARVIS Screen Coach: Active")
            .setContentText(
                privacyPaused
                    ? "Privacy Pause enabled — screen capture blocked."
                    : "Tap the floating bubble to snap & ask."
            )
            .setOngoing(true)
            .setContentIntent(openPi)
            .addAction(
                0,
                privacyPaused ? "Resume" : "Privacy Pause",
                pausePi
            )
            .addAction(0, "Stop Sharing", stopPi)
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
        releaseCaptureSurfaceOnly();
        if (mediaProjection != null) {
            try { mediaProjection.unregisterCallback(projectionCallback); } catch (Exception ignored) {}
            try { mediaProjection.stop(); } catch (Exception ignored) {}
            mediaProjection = null;
        }
    }

    private void stopSelfCleanly() {
        hideCoachingOverlay();
        removeBubble();
        releaseProjectionResources();
        coachState.resetOff();
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {
            // Ignore foreground stop edge cases
        }
        stopSelf();
    }

    private void removeBubble() {
        if (bubbleView != null && windowManager != null) {
            try {
                windowManager.removeView(bubbleView);
            } catch (Exception ignored) {
                // Ignore already removed view
            }
            bubbleView = null;
            bubbleBadge = null;
        }
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        mainHandler.removeCallbacksAndMessages(null);
        coachState.removeListener(stateListener);
        destroySpeechRecognizer();
        hideCoachingOverlay();
        removeBubble();
        releaseProjectionResources();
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

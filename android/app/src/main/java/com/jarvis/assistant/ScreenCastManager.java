package com.jarvis.assistant;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.WindowManager;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * MODULE 1: Real-Time Screen Streaming & Audio Capture Manager.
 *
 * - Streams live frames via MediaProjection + VirtualDisplay + ImageReader (maxImages=2).
 * - Throttles automatic transmission to 1 FPS (1000ms) or on-demand via captureFrameNow().
 * - Resizes frames cleanly to max 720p with JPEG 70% compression to fit 6 GB RAM & free-tier quota.
 * - Enforces Privacy Shield blocking banking/UPI payment apps (Google Pay, PhonePe, Paytm, etc.).
 * - Coordinates voice input through the centralized MicrophoneStateManager (200ms HAL release lock).
 */
public final class ScreenCastManager {

    private static final String TAG = "JarvisScreenCastMgr";

    public static final long FRAME_THROTTLE_MS = 1000L; // 1 FPS
    public static final int TARGET_MAX_SHORT_SIDE = 720;
    public static final int TARGET_MAX_LONG_SIDE = 1280;
    public static final int JPEG_QUALITY = 70;

    private static final List<String> PRIVACY_BLOCKLIST = Arrays.asList(
        "com.google.android.apps.nbu.paisa.user",
        "com.phonepe.app",
        "net.one97.paytm",
        "phonepe",
        "paytm"
    );

    public interface FrameListener {
        void onFrameReady(byte[] jpegBytes, int width, int height, String foregroundPkg, long capturedAtMs);
        void onPrivacyShieldBlocked(String blockedPackage);
        void onError(String message);
    }

    public interface VoiceCallback {
        void onVoiceReady();
        void onVoiceRms(float normalizedLevel);
        void onVoiceTranscript(String transcript, byte[] accompanyingJpegFrame);
        void onVoiceError(String error);
    }

    private final Context appContext;
    private final MicrophoneStateManager micManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object stateLock = new Object();

    private HandlerThread captureThread;
    private Handler captureHandler;
    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private SpeechRecognizer speechRecognizer;

    private int captureWidth = 720;
    private int captureHeight = 1280;
    private int densityDpi = DisplayMetrics.DENSITY_HIGH;

    private volatile boolean streamingActive = false;
    private volatile boolean paused = false;
    private volatile boolean forceNextCapture = false;
    private volatile long lastSentAtMs = 0L;
    private volatile byte[] latestJpegFrame = null;
    private volatile String lastBlockedPkg = "";
    private volatile FrameListener frameListener;

    private final MediaProjection.Callback projectionCallback = new MediaProjection.Callback() {
        @Override
        public void onStop() {
            Log.i(TAG, "MediaProjection stopped by system/user");
            stopStreaming();
        }
    };

    public ScreenCastManager(Context context, MicrophoneStateManager micManager) {
        this.appContext = context.getApplicationContext();
        this.micManager = micManager;
    }

    public void setFrameListener(FrameListener listener) {
        this.frameListener = listener;
    }

    public boolean isStreaming() {
        return streamingActive;
    }

    public boolean isPaused() {
        return paused;
    }

    public void setPaused(boolean paused) {
        this.paused = paused;
        if (paused) {
            latestJpegFrame = null;
        }
    }

    public byte[] getLatestJpegFrame() {
        return latestJpegFrame;
    }

    /**
     * Checks whether the current foreground package must be hidden from screen streaming.
     */
    public static boolean isPrivacyBlockedPackage(String pkg) {
        if (pkg == null || pkg.trim().isEmpty()) return false;
        String lower = pkg.trim().toLowerCase(Locale.US);
        for (String blocked : PRIVACY_BLOCKLIST) {
            if (lower.equals(blocked) || lower.contains(blocked)) {
                return true;
            }
        }
        return ActionAgentModels.checkSensitiveScreen(lower, "").blocked;
    }

    /**
     * Starts MediaProjection streaming safely with 1 FPS throttling and 720p JPEG 70% output.
     */
    public boolean startStreaming(int resultCode, Intent resultData) {
        stopStreaming();
        if (resultData == null) {
            notifyError("Screen capture permission data is missing.");
            return false;
        }
        try {
            MediaProjectionManager mpm = (MediaProjectionManager) appContext.getSystemService(
                Context.MEDIA_PROJECTION_SERVICE
            );
            if (mpm == null) {
                notifyError("MediaProjectionManager unavailable on this device.");
                return false;
            }

            DisplayMetrics dm = readRealDisplayMetrics();
            densityDpi = dm.densityDpi > 0 ? dm.densityDpi : DisplayMetrics.DENSITY_HIGH;
            int[] scaled = compute720pSize(dm.widthPixels, dm.heightPixels);
            captureWidth = scaled[0];
            captureHeight = scaled[1];

            captureThread = new HandlerThread("JarvisScreenCastThread");
            captureThread.start();
            captureHandler = new Handler(captureThread.getLooper());

            mediaProjection = mpm.getMediaProjection(resultCode, resultData);
            if (mediaProjection == null) {
                notifyError("Could not obtain MediaProjection session.");
                cleanupProjectionLocked();
                return false;
            }
            mediaProjection.registerCallback(projectionCallback, mainHandler);

            imageReader = ImageReader.newInstance(
                captureWidth,
                captureHeight,
                PixelFormat.RGBA_8888,
                2
            );
            imageReader.setOnImageAvailableListener(this::handleImageAvailable, captureHandler);

            virtualDisplay = mediaProjection.createVirtualDisplay(
                "JarvisLiveCast",
                captureWidth,
                captureHeight,
                densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                captureHandler
            );

            streamingActive = true;
            paused = false;
            lastSentAtMs = 0L;
            lastBlockedPkg = "";
            return true;
        } catch (Throwable t) {
            Log.e(TAG, "Failed to start screen streaming", t);
            notifyError("Screen streaming failed: " + safeMsg(t));
            stopStreaming();
            return false;
        }
    }

    /**
     * Requests an immediate frame grab bypassing the 1 FPS throttle (e.g. on voice trigger).
     */
    public void captureFrameNow() {
        forceNextCapture = true;
    }

    /**
     * Captures user voice input safely using MicrophoneStateManager (centralized HAL lock)
     * and pairs the final spoken transcript with the latest 720p screen frame.
     */
    public void startVoiceCommand(String localeTag, VoiceCallback callback) {
        if (callback == null) return;
        captureFrameNow();

        Runnable startRecognizer = () -> {
            if (!SpeechRecognizer.isRecognitionAvailable(appContext)) {
                callback.onVoiceError("Speech recognition service unavailable.");
                return;
            }
            try {
                releaseLocalSpeechRecognizer();
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(appContext);
                if (micManager != null) {
                    micManager.attachSpeechRecognizer(speechRecognizer);
                }
                speechRecognizer.setRecognitionListener(new RecognitionListener() {
                    @Override
                    public void onReadyForSpeech(Bundle params) {
                        callback.onVoiceReady();
                    }

                    @Override
                    public void onBeginningOfSpeech() {}

                    @Override
                    public void onRmsChanged(float rmsdB) {
                        float norm = Math.max(0.05f, Math.min(1f, (rmsdB + 2f) / 12f));
                        callback.onVoiceRms(norm);
                    }

                    @Override
                    public void onBufferReceived(byte[] buffer) {}

                    @Override
                    public void onEndOfSpeech() {}

                    @Override
                    public void onError(int error) {
                        if (micManager != null) {
                            micManager.onSpeechRecognitionFinished();
                        }
                        callback.onVoiceError(mapSpeechError(error));
                    }

                    @Override
                    public void onResults(Bundle results) {
                        if (micManager != null) {
                            micManager.onSpeechRecognitionFinished();
                        }
                        ArrayList<String> matches = results != null
                            ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        String text = (matches != null && !matches.isEmpty()) ? matches.get(0).trim() : "";
                        if (text.isEmpty()) {
                            callback.onVoiceError("No speech detected.");
                        } else {
                            callback.onVoiceTranscript(text, latestJpegFrame);
                        }
                    }

                    @Override
                    public void onPartialResults(Bundle partialResults) {}

                    @Override
                    public void onEvent(int eventType, Bundle params) {}
                });

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE,
                    (localeTag != null && !localeTag.trim().isEmpty()) ? localeTag.trim() : "en-IN"
                );
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
                speechRecognizer.startListening(intent);
            } catch (Throwable t) {
                if (micManager != null) {
                    micManager.onSpeechRecognitionFinished();
                }
                callback.onVoiceError("Mic start failed: " + safeMsg(t));
            }
        };

        if (micManager != null) {
            micManager.prepareForSpeechRecognition(startRecognizer);
        } else {
            mainHandler.post(startRecognizer);
        }
    }

    public void stopVoiceCommand() {
        releaseLocalSpeechRecognizer();
        if (micManager != null) {
            micManager.onSpeechRecognitionFinished();
        }
    }

    private void releaseLocalSpeechRecognizer() {
        SpeechRecognizer rec = speechRecognizer;
        speechRecognizer = null;
        if (rec != null) {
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

    private void handleImageAvailable(ImageReader reader) {
        Image image = null;
        Bitmap rawBitmap = null;
        Bitmap croppedBitmap = null;
        try {
            image = reader.acquireLatestImage();
            if (image == null) return;
            if (!streamingActive || paused) return;

            long now = System.currentTimeMillis();
            boolean forced = forceNextCapture;
            if (!forced && (now - lastSentAtMs) < FRAME_THROTTLE_MS) {
                return;
            }

            String fgPkg = readForegroundPackage();
            if (isPrivacyBlockedPackage(fgPkg)) {
                latestJpegFrame = null;
                if (!fgPkg.equals(lastBlockedPkg)) {
                    lastBlockedPkg = fgPkg;
                    FrameListener listener = frameListener;
                    if (listener != null) {
                        final String blocked = fgPkg;
                        mainHandler.post(() -> listener.onPrivacyShieldBlocked(blocked));
                    }
                }
                return;
            }
            lastBlockedPkg = "";

            Image.Plane[] planes = image.getPlanes();
            if (planes == null || planes.length == 0) return;
            ByteBuffer buffer = planes[0].getBuffer();
            if (buffer == null) return;

            int imgWidth = image.getWidth();
            int imgHeight = image.getHeight();
            int pixelStride = planes[0].getPixelStride();
            int rowStride = planes[0].getRowStride();
            int rowPadding = rowStride - pixelStride * imgWidth;
            int paddedWidth = imgWidth + Math.max(0, rowPadding / Math.max(1, pixelStride));

            rawBitmap = Bitmap.createBitmap(paddedWidth, imgHeight, Bitmap.Config.ARGB_8888);
            rawBitmap.copyPixelsFromBuffer(buffer);

            Bitmap targetBitmap = rawBitmap;
            if (paddedWidth != imgWidth) {
                croppedBitmap = Bitmap.createBitmap(rawBitmap, 0, 0, imgWidth, imgHeight);
                targetBitmap = croppedBitmap;
            }

            ByteArrayOutputStream out = new ByteArrayOutputStream(32 * 1024);
            boolean compressed = targetBitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out);
            if (!compressed) return;

            byte[] jpeg = out.toByteArray();
            if (jpeg.length == 0) return;

            latestJpegFrame = jpeg;
            lastSentAtMs = now;
            forceNextCapture = false;

            FrameListener listener = frameListener;
            if (listener != null) {
                final int fw = imgWidth;
                final int fh = imgHeight;
                final String pkgSnapshot = fgPkg;
                mainHandler.post(() -> listener.onFrameReady(jpeg, fw, fh, pkgSnapshot, now));
            }
        } catch (Throwable t) {
            Log.w(TAG, "Frame capture skipped: " + safeMsg(t));
        } finally {
            if (croppedBitmap != null && !croppedBitmap.isRecycled()) {
                croppedBitmap.recycle();
            }
            if (rawBitmap != null && !rawBitmap.isRecycled()) {
                rawBitmap.recycle();
            }
            if (image != null) {
                try {
                    image.close();
                } catch (Throwable ignored) {}
            }
        }
    }

    public void stopStreaming() {
        streamingActive = false;
        paused = false;
        forceNextCapture = false;
        latestJpegFrame = null;
        stopVoiceCommand();
        synchronized (stateLock) {
            cleanupProjectionLocked();
        }
    }

    private void cleanupProjectionLocked() {
        if (virtualDisplay != null) {
            try {
                virtualDisplay.release();
            } catch (Throwable ignored) {}
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try {
                imageReader.setOnImageAvailableListener(null, null);
                imageReader.close();
            } catch (Throwable ignored) {}
            imageReader = null;
        }
        if (mediaProjection != null) {
            try {
                mediaProjection.unregisterCallback(projectionCallback);
            } catch (Throwable ignored) {}
            try {
                mediaProjection.stop();
            } catch (Throwable ignored) {}
            mediaProjection = null;
        }
        if (captureThread != null) {
            try {
                captureThread.quitSafely();
            } catch (Throwable ignored) {}
            captureThread = null;
            captureHandler = null;
        }
    }

    private DisplayMetrics readRealDisplayMetrics() {
        DisplayMetrics dm = new DisplayMetrics();
        try {
            WindowManager wm = (WindowManager) appContext.getSystemService(Context.WINDOW_SERVICE);
            if (wm != null && wm.getDefaultDisplay() != null) {
                wm.getDefaultDisplay().getRealMetrics(dm);
                if (dm.widthPixels > 0 && dm.heightPixels > 0) {
                    return dm;
                }
            }
        } catch (Throwable ignored) {}
        return appContext.getResources().getDisplayMetrics();
    }

    static int[] compute720pSize(int rawWidth, int rawHeight) {
        int w = Math.max(320, rawWidth);
        int h = Math.max(320, rawHeight);
        boolean portrait = h >= w;
        float shortSide = portrait ? w : h;
        float longSide = portrait ? h : w;

        float scale = Math.min(1f, Math.min(TARGET_MAX_SHORT_SIDE / shortSide, TARGET_MAX_LONG_SIDE / longSide));
        int outW = Math.max(240, Math.round(w * scale) & ~1);
        int outH = Math.max(240, Math.round(h * scale) & ~1);
        return new int[] { outW, outH };
    }

    private static String readForegroundPackage() {
        JarvisAccessibilityService svc = JarvisAccessibilityService.getActiveInstance();
        if (svc == null) return "";
        try {
            return svc.getCurrentForegroundPackage();
        } catch (Throwable ignored) {
            return "";
        }
    }

    private void notifyError(String message) {
        FrameListener listener = frameListener;
        if (listener != null) {
            mainHandler.post(() -> listener.onError(message));
        }
    }

    private static String mapSpeechError(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "Audio recording error.";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Microphone permission required.";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "Network error during voice recognition.";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "Didn't catch that. Try again.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "Speech recognizer busy.";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "No speech heard.";
            default:
                return "Voice error (" + code + ").";
        }
    }

    private static String safeMsg(Throwable t) {
        return (t != null && t.getMessage() != null && !t.getMessage().isEmpty())
            ? t.getMessage()
            : (t != null ? t.getClass().getSimpleName() : "Unknown error");
    }
}

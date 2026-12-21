package com.jarvis.assistant;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Outline;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaMetadataRetriever;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.video.FileOutputOptions;
import androidx.camera.video.PendingRecording;
import androidx.camera.video.Quality;
import androidx.camera.video.QualitySelector;
import androidx.camera.video.Recorder;
import androidx.camera.video.Recording;
import androidx.camera.video.VideoCapture;
import androidx.camera.video.VideoRecordEvent;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import android.media.ExifInterface;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native CameraX activity for 1-tap Instant Photo (<=1080px JPEG) and
 * Circular Video Note (15s / 30s / 60s MP4 + JPEG keyframe), strictly releasing
 * ProcessCameraProvider.unbindAll() immediately on completion or teardown.
 */
public class CameraCaptureActivity extends AppCompatActivity {

    public static final String EXTRA_MODE = "mode";
    public static final String EXTRA_BASE64 = "base64Data";
    public static final String EXTRA_POSTER_BASE64 = "posterBase64";
    public static final String EXTRA_VIDEO_PATH = "videoPath";
    public static final String EXTRA_DURATION_SEC = "durationSec";
    public static final String EXTRA_MIME_TYPE = "mimeType";
    public static final String EXTRA_ERROR = "error";

    private static final int MAX_PHOTO_DIM = 1080;
    private static final int PHOTO_JPEG_QUALITY = 78;
    private static final int MAX_VIDEO_DURATION_SEC = 60;

    private String mode = "photo";
    private int lensFacing = CameraSelector.LENS_FACING_BACK;
    private int selectedDurationLimitSec = 30;
    private boolean isRecording = false;
    private long recordingStartMs = 0L;

    private PreviewView previewView;
    private FrameLayout previewHolder;
    private TextView statusText;
    private TextView errorText;
    private Button captureBtn;
    private Button modePhotoBtn;
    private Button modeVideoBtn;
    private Button flipBtn;

    private ProcessCameraProvider cameraProvider;
    private ImageCapture imageCapture;
    private VideoCapture<Recorder> videoCapture;
    private Recording activeRecording;
    private ExecutorService cameraExecutor;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable timerTick = new Runnable() {
        @Override
        public void run() {
            if (!isRecording) return;
            int elapsed = (int) Math.max(0L, (System.currentTimeMillis() - recordingStartMs) / 1000L);
            if (statusText != null) {
                statusText.setText(String.format(Locale.US, "REC %ds / %ds", elapsed, selectedDurationLimitSec));
            }
            if (elapsed >= selectedDurationLimitSec) {
                stopVideoRecording();
            } else {
                mainHandler.postDelayed(this, 250L);
            }
        }
    };

    private ActivityResultLauncher<String[]> permissionLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String extraMode = getIntent() != null ? getIntent().getStringExtra(EXTRA_MODE) : null;
        if ("video".equals(extraMode)) {
            mode = "video";
            lensFacing = CameraSelector.LENS_FACING_FRONT;
        } else {
            mode = "photo";
            lensFacing = CameraSelector.LENS_FACING_BACK;
        }

        cameraExecutor = Executors.newSingleThreadExecutor();

        permissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            results -> {
                Boolean camGranted = results.get(Manifest.permission.CAMERA);
                if (Boolean.TRUE.equals(camGranted)) {
                    if (errorText != null) errorText.setVisibility(View.GONE);
                    bindCameraUseCases();
                } else {
                    showPermissionError("Camera permission denied. Grant Camera access to capture photos or video notes.");
                }
            }
        );

        buildHudUi();
        requestCameraAndStart();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }

    private void buildHudUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#030712"));
        root.setPadding(dp(16), dp(24), dp(16), dp(20));

        // Top Header Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);

        TextView title = new TextView(this);
        title.setText("JARVIS Camera");
        title.setTextColor(Color.parseColor("#E2E8F0"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        topBar.addView(title, titleLp);

        modePhotoBtn = makePillButton("Photo", "photo".equals(mode));
        modePhotoBtn.setOnClickListener(v -> switchMode("photo"));
        topBar.addView(modePhotoBtn);

        modeVideoBtn = makePillButton("Video Note", "video".equals(mode));
        LinearLayout.LayoutParams mvLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        mvLp.leftMargin = dp(8);
        topBar.addView(modeVideoBtn, mvLp);
        modeVideoBtn.setOnClickListener(v -> switchMode("video"));

        Button closeBtn = makePillButton("Close", false);
        LinearLayout.LayoutParams closeLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        closeLp.leftMargin = dp(8);
        topBar.addView(closeBtn, closeLp);
        closeBtn.setOnClickListener(v -> {
            setResult(Activity.RESULT_CANCELED);
            finish();
        });

        root.addView(topBar);

        // Status label
        statusText = new TextView(this);
        statusText.setText("Ready");
        statusText.setTextColor(Color.parseColor("#38BDF8"));
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        statusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        stLp.topMargin = dp(10);
        root.addView(statusText, stLp);

        // Center Camera Preview Holder
        FrameLayout centerWrap = new FrameLayout(this);
        LinearLayout.LayoutParams cwLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1f
        );
        cwLp.topMargin = dp(12);
        cwLp.bottomMargin = dp(12);

        previewHolder = new FrameLayout(this);
        previewView = new PreviewView(this);
        previewView.setScaleType(PreviewView.ScaleType.FILL_CENTER);
        previewHolder.addView(previewView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        FrameLayout.LayoutParams phLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT,
            Gravity.CENTER
        );
        centerWrap.addView(previewHolder, phLp);

        errorText = new TextView(this);
        errorText.setTextColor(Color.parseColor("#FDA4AF"));
        errorText.setBackgroundColor(Color.parseColor("#D90F172A"));
        errorText.setPadding(dp(16), dp(14), dp(16), dp(14));
        errorText.setGravity(Gravity.CENTER);
        errorText.setVisibility(View.GONE);
        centerWrap.addView(errorText, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        ));

        root.addView(centerWrap, cwLp);

        // Bottom Controls
        LinearLayout bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.HORIZONTAL);
        bottomBar.setGravity(Gravity.CENTER);

        flipBtn = makePillButton("Flip", false);
        flipBtn.setOnClickListener(v -> {
            if (isRecording) return;
            lensFacing = (lensFacing == CameraSelector.LENS_FACING_BACK)
                ? CameraSelector.LENS_FACING_FRONT
                : CameraSelector.LENS_FACING_BACK;
            bindCameraUseCases();
        });
        bottomBar.addView(flipBtn);

        captureBtn = new Button(this);
        captureBtn.setText("video".equals(mode) ? "Record Note" : "Snap & Send");
        captureBtn.setAllCaps(false);
        captureBtn.setTextColor(Color.parseColor("#030712"));
        GradientDrawable capBg = new GradientDrawable();
        capBg.setColor(Color.parseColor("#22D3EE"));
        capBg.setCornerRadius(dp(24));
        captureBtn.setBackground(capBg);
        captureBtn.setPadding(dp(22), dp(12), dp(22), dp(12));
        LinearLayout.LayoutParams capLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        capLp.leftMargin = dp(16);
        captureBtn.setOnClickListener(v -> onPrimaryActionClicked());
        bottomBar.addView(captureBtn, capLp);

        root.addView(bottomBar);
        setContentView(root);
        applyPreviewShape();
    }

    private Button makePillButton(String label, boolean active) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        b.setTextColor(active ? Color.parseColor("#030712") : Color.parseColor("#E2E8F0"));
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(active ? Color.parseColor("#38BDF8") : Color.parseColor("#1E293B"));
        gd.setCornerRadius(dp(16));
        b.setBackground(gd);
        b.setPadding(dp(12), dp(6), dp(12), dp(6));
        return b;
    }

    private void updateModeButtons() {
        GradientDrawable photoBg = new GradientDrawable();
        photoBg.setCornerRadius(dp(16));
        photoBg.setColor("photo".equals(mode) ? Color.parseColor("#38BDF8") : Color.parseColor("#1E293B"));
        modePhotoBtn.setBackground(photoBg);
        modePhotoBtn.setTextColor("photo".equals(mode) ? Color.parseColor("#030712") : Color.parseColor("#E2E8F0"));

        GradientDrawable videoBg = new GradientDrawable();
        videoBg.setCornerRadius(dp(16));
        videoBg.setColor("video".equals(mode) ? Color.parseColor("#38BDF8") : Color.parseColor("#1E293B"));
        modeVideoBtn.setBackground(videoBg);
        modeVideoBtn.setTextColor("video".equals(mode) ? Color.parseColor("#030712") : Color.parseColor("#E2E8F0"));

        captureBtn.setText("video".equals(mode)
            ? (isRecording ? "Stop & Send" : "Record Note")
            : "Snap & Send");
    }

    private void applyPreviewShape() {
        if (previewHolder == null) return;
        if ("video".equals(mode)) {
            int circlePx = dp(260);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(circlePx, circlePx, Gravity.CENTER);
            previewHolder.setLayoutParams(lp);
            previewHolder.setClipToOutline(true);
            previewHolder.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setOval(0, 0, view.getWidth(), view.getHeight());
                }
            });
        } else {
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
                Gravity.CENTER
            );
            previewHolder.setLayoutParams(lp);
            previewHolder.setClipToOutline(true);
            previewHolder.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), dp(18));
                }
            });
        }
    }

    private void switchMode(String nextMode) {
        if (isRecording || mode.equals(nextMode)) return;
        mode = nextMode;
        lensFacing = "video".equals(mode) ? CameraSelector.LENS_FACING_FRONT : CameraSelector.LENS_FACING_BACK;
        applyPreviewShape();
        updateModeButtons();
        requestCameraAndStart();
    }

    private void requestCameraAndStart() {
        boolean hasCam = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            == PackageManager.PERMISSION_GRANTED;
        if (!hasCam) {
            if ("video".equals(mode)) {
                permissionLauncher.launch(new String[] { Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO });
            } else {
                permissionLauncher.launch(new String[] { Manifest.permission.CAMERA });
            }
            return;
        }
        bindCameraUseCases();
    }

    private void showPermissionError(String message) {
        if (errorText != null) {
            errorText.setText(message);
            errorText.setVisibility(View.VISIBLE);
        }
        if (statusText != null) {
            statusText.setText("Camera permission needed");
        }
    }

    private void bindCameraUseCases() {
        if (isDestroyed() || isFinishing()) return;
        ListenableFuture<ProcessCameraProvider> providerFuture = ProcessCameraProvider.getInstance(this);
        providerFuture.addListener(() -> {
            if (isDestroyed() || isFinishing()) return;
            try {
                cameraProvider = providerFuture.get();
                cameraProvider.unbindAll();

                CameraSelector selector = new CameraSelector.Builder()
                    .requireLensFacing(lensFacing)
                    .build();

                Preview preview = new Preview.Builder().build();
                preview.setSurfaceProvider(previewView.getSurfaceProvider());

                if ("photo".equals(mode)) {
                    imageCapture = new ImageCapture.Builder()
                        .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                        .build();
                    videoCapture = null;
                    cameraProvider.bindToLifecycle(this, selector, preview, imageCapture);
                    statusText.setText("Ready for Instant Photo");
                } else {
                    Recorder recorder = new Recorder.Builder()
                        .setQualitySelector(QualitySelector.from(Quality.SD))
                        .build();
                    videoCapture = VideoCapture.withOutput(recorder);
                    imageCapture = null;
                    cameraProvider.bindToLifecycle(this, selector, preview, videoCapture);
                    statusText.setText("Ready for Circular Video Note (max 60s)");
                }
            } catch (Throwable t) {
                showPermissionError("Camera initialization failed: " + (t.getMessage() != null ? t.getMessage() : "unavailable"));
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private void onPrimaryActionClicked() {
        if ("photo".equals(mode)) {
            captureInstantPhoto();
        } else {
            if (isRecording) {
                stopVideoRecording();
            } else {
                startVideoRecording();
            }
        }
    }

    private void captureInstantPhoto() {
        if (imageCapture == null || cameraExecutor == null || cameraExecutor.isShutdown()) return;
        captureBtn.setEnabled(false);
        statusText.setText("Capturing...");
        File outFile = new File(getCacheDir(), "jarvis_cam_" + System.currentTimeMillis() + ".jpg");
        ImageCapture.OutputFileOptions opts = new ImageCapture.OutputFileOptions.Builder(outFile).build();
        imageCapture.takePicture(opts, cameraExecutor, new ImageCapture.OnImageSavedCallback() {
            @Override
            public void onImageSaved(@NonNull ImageCapture.OutputFileResults outputFileResults) {
                String b64 = compressAndEncodeJpeg(outFile);
                try { outFile.delete(); } catch (Exception ignored) {}
                mainHandler.post(() -> {
                    releaseCameraProvider();
                    if (b64 == null || b64.isEmpty()) {
                        Intent err = new Intent();
                        err.putExtra(EXTRA_MODE, "photo");
                        err.putExtra(EXTRA_ERROR, "Failed to encode captured photo.");
                        setResult(Activity.RESULT_OK, err);
                    } else {
                        Intent ok = new Intent();
                        ok.putExtra(EXTRA_MODE, "photo");
                        ok.putExtra(EXTRA_BASE64, b64);
                        ok.putExtra(EXTRA_MIME_TYPE, "image/jpeg");
                        setResult(Activity.RESULT_OK, ok);
                    }
                    finish();
                });
            }

            @Override
            public void onError(@NonNull ImageCaptureException exception) {
                mainHandler.post(() -> {
                    captureBtn.setEnabled(true);
                    statusText.setText("Capture failed");
                    showPermissionError("Photo capture failed: " + exception.getMessage());
                });
            }
        });
    }

    private String compressAndEncodeJpeg(File file) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            int sampleSize = 1;
            while (maxDim / sampleSize > MAX_PHOTO_DIM * 2) {
                sampleSize *= 2;
            }
            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = sampleSize;
            Bitmap raw = BitmapFactory.decodeFile(file.getAbsolutePath(), decodeOpts);
            if (raw == null) return null;

            Bitmap rotated = applyExifRotation(raw, file.getAbsolutePath());
            if (rotated != raw) raw.recycle();

            int w = rotated.getWidth();
            int h = rotated.getHeight();
            int longest = Math.max(w, h);
            Bitmap scaled = rotated;
            if (longest > MAX_PHOTO_DIM) {
                float scale = (float) MAX_PHOTO_DIM / (float) longest;
                scaled = Bitmap.createScaledBitmap(
                    rotated,
                    Math.max(1, Math.round(w * scale)),
                    Math.max(1, Math.round(h * scale)),
                    true
                );
                rotated.recycle();
            }

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG, PHOTO_JPEG_QUALITY, baos);
            scaled.recycle();
            return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable t) {
            return null;
        }
    }

    private Bitmap applyExifRotation(Bitmap bmp, String path) {
        try {
            ExifInterface exif = new ExifInterface(path);
            int orientation = exif.getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            );
            int degrees = 0;
            if (orientation == ExifInterface.ORIENTATION_ROTATE_90) degrees = 90;
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) degrees = 180;
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) degrees = 270;
            if (degrees == 0) return bmp;
            Matrix m = new Matrix();
            m.postRotate(degrees);
            return Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        } catch (Exception ignored) {
            return bmp;
        }
    }

    private void startVideoRecording() {
        if (videoCapture == null || isRecording) return;
        File outFile = new File(getCacheDir(), "jarvis_vnote_" + System.currentTimeMillis() + ".mp4");
        FileOutputOptions fileOpts = new FileOutputOptions.Builder(outFile).build();
        boolean hasAudio = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;

        PendingRecording pending = videoCapture.getOutput().prepareRecording(this, fileOpts);
        if (hasAudio) {
            try {
                pending = pending.withAudioEnabled();
            } catch (SecurityException ignored) {
                // Record video cleanly without audio if revoked
            }
        }

        isRecording = true;
        recordingStartMs = System.currentTimeMillis();
        updateModeButtons();
        mainHandler.post(timerTick);

        activeRecording = pending.start(ContextCompat.getMainExecutor(this), event -> {
            if (event instanceof VideoRecordEvent.Finalize) {
                VideoRecordEvent.Finalize fin = (VideoRecordEvent.Finalize) event;
                isRecording = false;
                mainHandler.removeCallbacks(timerTick);
                int durationSec = Math.max(1, Math.min(MAX_VIDEO_DURATION_SEC,
                    (int) Math.round((System.currentTimeMillis() - recordingStartMs) / 1000.0)));
                releaseCameraProvider();

                if (fin.hasError()) {
                    try { outFile.delete(); } catch (Exception ignored) {}
                    if (!isDestroyed() && !isFinishing()) {
                        Intent err = new Intent();
                        err.putExtra(EXTRA_MODE, "video");
                        err.putExtra(EXTRA_ERROR, "Video note capture failed.");
                        setResult(Activity.RESULT_OK, err);
                        finish();
                    }
                    return;
                }

                ExecutorService exec = cameraExecutor;
                if (exec == null || exec.isShutdown()) return;
                exec.execute(() -> {
                    String posterB64 = extractPosterJpegBase64(outFile.getAbsolutePath());
                    mainHandler.post(() -> {
                        if (isDestroyed() || isFinishing()) return;
                        Intent ok = new Intent();
                        ok.putExtra(EXTRA_MODE, "video");
                        ok.putExtra(EXTRA_VIDEO_PATH, outFile.getAbsolutePath());
                        ok.putExtra(EXTRA_DURATION_SEC, durationSec);
                        ok.putExtra(EXTRA_MIME_TYPE, "video/mp4");
                        if (posterB64 != null) ok.putExtra(EXTRA_POSTER_BASE64, posterB64);
                        setResult(Activity.RESULT_OK, ok);
                        finish();
                    });
                });
            }
        });
    }

    private void stopVideoRecording() {
        if (activeRecording != null) {
            try {
                activeRecording.stop();
            } catch (Exception ignored) {}
            activeRecording = null;
        }
    }

    private String extractPosterJpegBase64(String filePath) {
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
            target.compress(Bitmap.CompressFormat.JPEG, 76, baos);
            target.recycle();
            return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return null;
        } finally {
            try { retriever.release(); } catch (Exception ignored) {}
        }
    }

    private void releaseCameraProvider() {
        if (cameraProvider != null) {
            try {
                cameraProvider.unbindAll();
            } catch (Exception ignored) {}
        }
    }

    @Override
    protected void onDestroy() {
        isRecording = false;
        mainHandler.removeCallbacksAndMessages(null);
        stopVideoRecording();
        releaseCameraProvider();
        if (cameraExecutor != null) {
            cameraExecutor.shutdownNow();
            cameraExecutor = null;
        }
        super.onDestroy();
    }
}

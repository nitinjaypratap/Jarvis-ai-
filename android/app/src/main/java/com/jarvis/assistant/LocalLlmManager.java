package com.jarvis.assistant;

import android.app.ActivityManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.system.Os;
import android.util.Log;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mediapipe.tasks.genai.llminference.LlmInference;
import com.google.mediapipe.tasks.genai.llminference.LlmInferenceSession;
import java.io.File;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/**
 * On-device MediaPipe Tasks GenAI (LiteRT LLM Inference) manager tuned for 6GB RAM / Adreno Android devices.
 * Strictly forces CPU execution (LlmInference.Backend.CPU) to bypass broken OpenCL vendor symbols (clSetPerfHintQCOM),
 * streams SAF file descriptors without copying 1.3GB into internal storage, and handles OOM/format errors cleanly.
 */
public final class LocalLlmManager {

    private static final String TAG = "JarvisLocalLlm";
    private static final String PREFS_NAME = "jarvis_local_llm_prefs";
    private static final String KEY_MODEL_URI = "model_uri";
    private static final String KEY_MODEL_NAME = "model_name";
    private static final String KEY_MODEL_SIZE = "model_size";
    private static final String LEGACY_MODELS_DIR = "llm_models";
    private static final String FD_LINKS_DIR = "llm_fd_links";

    private static final int LOW_RAM_MAX_TOKENS = 512;
    private static final int DEFAULT_TOP_K = 40;
    private static final float DEFAULT_TEMPERATURE = 0.7f;

    public static final String ERR_LOW_RAM_MSG =
        "⚠️ Low RAM Error: Close background apps to free 1.5 GB RAM, then tap retry.";
    public static final String ERR_INVALID_MODEL_MSG =
        "⚠️ Invalid Model: Please select 'gemma-2b-it-cpu-int4.bin' (CPU model only).";

    public interface StatusListener {
        void onStatusChanged(JSONObject statusJson);
    }

    public interface GenerationListener {
        void onDelta(String requestId, String deltaText);
        void onDone(String requestId, String fullText, long latencyMs, String modelName);
        void onError(String requestId, String errorCode, String errorMessage);
    }

    private static volatile LocalLlmManager instance;

    private final Context appContext;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Object modelLock = new Object();

    private volatile LlmInference llmInference;
    private volatile ParcelFileDescriptor activeModelPfd;
    private volatile String status = "unloaded"; // unloaded | loading | ready | error
    private volatile String modelUri = "";
    private volatile String modelName = "";
    private volatile String resolvedModelPath = "";
    private volatile long modelSizeBytes = 0L;
    private volatile String activeBackend = "cpu";
    private volatile String lastErrorCode = "";
    private volatile String lastErrorMessage = "";

    private final AtomicBoolean isGenerating = new AtomicBoolean(false);
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private final AtomicReference<LlmInferenceSession> activeSessionRef = new AtomicReference<>(null);
    private volatile StatusListener statusListener;

    private LocalLlmManager(Context context) {
        this.appContext = context.getApplicationContext();
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        this.modelUri = prefs.getString(KEY_MODEL_URI, "");
        this.modelName = prefs.getString(KEY_MODEL_NAME, "");
        this.modelSizeBytes = prefs.getLong(KEY_MODEL_SIZE, 0L);
        cleanupLegacyCopiedFiles();
    }

    public static LocalLlmManager getInstance(Context context) {
        if (instance == null) {
            synchronized (LocalLlmManager.class) {
                if (instance == null) {
                    instance = new LocalLlmManager(context);
                }
            }
        }
        return instance;
    }

    public void setStatusListener(StatusListener listener) {
        this.statusListener = listener;
    }

    public JSONObject getStatusJson() {
        JSONObject json = new JSONObject();
        try {
            long[] ramStats = readRamStatsMb();
            json.put("status", status);
            json.put("ready", "ready".equals(status) && llmInference != null);
            json.put("modelUri", modelUri != null ? modelUri : "");
            json.put("modelName", modelName != null ? modelName : "");
            json.put("modelPath", resolvedModelPath != null ? resolvedModelPath : "");
            json.put("modelSizeBytes", modelSizeBytes);
            json.put("backend", "cpu");
            json.put("generating", isGenerating.get());
            json.put("errorCode", lastErrorCode != null ? lastErrorCode : "");
            json.put("errorMessage", lastErrorMessage != null ? lastErrorMessage : "");
            if (ramStats[0] >= 0) json.put("availableRamMb", ramStats[0]);
            if (ramStats[1] >= 0) json.put("totalRamMb", ramStats[1]);
        } catch (Exception ignored) {
            // Return partial JSON
        }
        return json;
    }

    public void loadModel(String uriOrPath, String displayNameHint) {
        executor.execute(() -> loadModelInternal(uriOrPath, displayNameHint));
    }

    public void unloadModel(boolean clearSelection) {
        executor.execute(() -> {
            cancelRequested.set(true);
            synchronized (modelLock) {
                closeInferenceLocked();
                cleanupDirectory(new File(appContext.getFilesDir(), LEGACY_MODELS_DIR));
                cleanupDirectory(new File(appContext.getFilesDir(), FD_LINKS_DIR));
                if (clearSelection) {
                    modelUri = "";
                    modelName = "";
                    resolvedModelPath = "";
                    modelSizeBytes = 0L;
                    persistModelMeta("", "", 0L);
                }
                status = "unloaded";
                lastErrorCode = "";
                lastErrorMessage = "";
                activeBackend = "cpu";
            }
            System.gc();
            emitStatus();
        });
    }

    public void cancelGeneration() {
        cancelRequested.set(true);
        LlmInferenceSession session = activeSessionRef.get();
        if (session != null) {
            try {
                session.cancelGenerateResponseAsync();
            } catch (Throwable ignored) {
                // Ignore cancel errors
            }
        }
    }

    public void generateResponse(String requestId, String prompt, GenerationListener listener) {
        if (prompt == null || prompt.trim().isEmpty()) {
            if (listener != null) {
                listener.onError(requestId, "INVALID_PROMPT", "Prompt cannot be empty.");
            }
            return;
        }
        executor.execute(() -> {
            LlmInference engine;
            synchronized (modelLock) {
                engine = llmInference;
            }
            if (engine == null || !"ready".equals(status)) {
                if (listener != null) {
                    listener.onError(
                        requestId,
                        "NO_MODEL",
                        "Local on-device CPU model is not loaded."
                    );
                }
                return;
            }

            isGenerating.set(true);
            cancelRequested.set(false);
            final long startedAtMs = System.currentTimeMillis();
            final StringBuilder accumulated = new StringBuilder();
            LlmInferenceSession session = null;

            try {
                LlmInferenceSession.LlmInferenceSessionOptions sessionOptions =
                    LlmInferenceSession.LlmInferenceSessionOptions.builder()
                        .setTopK(DEFAULT_TOP_K)
                        .setTemperature(DEFAULT_TEMPERATURE)
                        .build();

                session = LlmInferenceSession.createFromOptions(engine, sessionOptions);
                activeSessionRef.set(session);
                session.addQueryChunk(prompt);

                ListenableFuture<String> future = session.generateResponseAsync((partialResult, done) -> {
                    if (cancelRequested.get()) return;
                    if (partialResult != null && !partialResult.isEmpty()) {
                        synchronized (accumulated) {
                            accumulated.append(partialResult);
                        }
                        if (listener != null) {
                            listener.onDelta(requestId, partialResult);
                        }
                    }
                });

                String fullFutureResult = future.get();
                if (!cancelRequested.get() && listener != null) {
                    String finalText;
                    synchronized (accumulated) {
                        finalText = accumulated.length() > 0
                            ? accumulated.toString()
                            : (fullFutureResult != null ? fullFutureResult : "");
                    }
                    long latencyMs = Math.max(1L, System.currentTimeMillis() - startedAtMs);
                    listener.onDone(requestId, finalText, latencyMs, modelName);
                }
            } catch (OutOfMemoryError oom) {
                Log.e(TAG, "OOM during CPU on-device generation", oom);
                handleFatalInferenceError(requestId, "OOM", ERR_LOW_RAM_MSG, true, listener);
            } catch (Throwable t) {
                Log.e(TAG, "Local CPU inference failure", t);
                String msg = t.getMessage() != null ? t.getMessage() : "Local inference failed.";
                boolean isOom = msg.toLowerCase(Locale.US).contains("out of memory") ||
                    msg.toLowerCase(Locale.US).contains("bad_alloc");
                handleFatalInferenceError(
                    requestId,
                    isOom ? "OOM" : "INFERENCE_FAILED",
                    isOom ? ERR_LOW_RAM_MSG : msg,
                    isOom,
                    listener
                );
            } finally {
                activeSessionRef.set(null);
                isGenerating.set(false);
                if (session != null) {
                    try {
                        session.close();
                    } catch (Throwable ignored) {
                        // Ignore session close errors
                    }
                }
            }
        });
    }

    private void loadModelInternal(String uriOrPath, String displayNameHint) {
        if (uriOrPath == null || uriOrPath.trim().isEmpty()) {
            markError("NO_FILE", ERR_INVALID_MODEL_MSG);
            return;
        }

        String trimmedUri = uriOrPath.trim();
        String detectedName = sanitizeFileName(
            displayNameHint != null && !displayNameHint.trim().isEmpty()
                ? displayNameHint
                : resolveNameFromUriOrPath(trimmedUri)
        );
        if (detectedName.isEmpty()) {
            detectedName = "model.bin";
        }

        synchronized (modelLock) {
            closeInferenceLocked();
            cleanupLegacyCopiedFiles();
            cleanupDirectory(new File(appContext.getFilesDir(), FD_LINKS_DIR));
            modelUri = trimmedUri;
            modelName = detectedName;
            status = "loading";
            lastErrorCode = "";
            lastErrorMessage = "";
        }
        emitStatus();

        // Validate CPU model format strictly (reject non-.bin/.task or GPU OpenCL variants)
        String nameLower = detectedName.toLowerCase(Locale.US);
        boolean validExtension = nameLower.endsWith(".bin") || nameLower.endsWith(".task");
        boolean isGpuVariant = nameLower.contains("-gpu-") || nameLower.contains("_gpu_") || nameLower.contains("gpu-int");
        if (!validExtension || isGpuVariant) {
            markError("INVALID_MODEL", ERR_INVALID_MODEL_MSG);
            return;
        }

        ParcelFileDescriptor openedPfd = null;
        try {
            long resolvedSize = 0L;
            String modelPathForEngine;

            if (!trimmedUri.startsWith("content://") && !trimmedUri.startsWith("file://")) {
                File direct = new File(trimmedUri);
                if (!direct.exists() || !direct.isFile() || !direct.canRead()) {
                    markError("INVALID_MODEL", ERR_INVALID_MODEL_MSG);
                    return;
                }
                resolvedSize = direct.length();
                modelPathForEngine = direct.getAbsolutePath();
            } else {
                Uri uri = Uri.parse(trimmedUri);
                if ("file".equalsIgnoreCase(uri.getScheme()) && uri.getPath() != null) {
                    File direct = new File(uri.getPath());
                    if (!direct.exists() || !direct.isFile() || !direct.canRead()) {
                        markError("INVALID_MODEL", ERR_INVALID_MODEL_MSG);
                        return;
                    }
                    resolvedSize = direct.length();
                    modelPathForEngine = direct.getAbsolutePath();
                } else {
                    // Stream directly via Android SAF ParcelFileDescriptor (zero 1.3GB storage duplication)
                    ContentResolver resolver = appContext.getContentResolver();
                    openedPfd = resolver.openFileDescriptor(uri, "r");
                    if (openedPfd == null || openedPfd.getFd() < 0) {
                        markError("INVALID_MODEL", ERR_INVALID_MODEL_MSG);
                        return;
                    }
                    long statSize = openedPfd.getStatSize();
                    resolvedSize = statSize > 0 ? statSize : queryFileSize(resolver, uri);
                    modelPathForEngine = createZeroCopyFdPath(openedPfd.getFd(), detectedName);
                }
            }

            if (resolvedSize <= 0) {
                closeQuietly(openedPfd);
                markError("INVALID_MODEL", ERR_INVALID_MODEL_MSG);
                return;
            }

            // Purge transient Java heap garbage before MediaPipe allocates native tensor buffers
            System.gc();

            // STRICT CPU INFERENCE BACKEND (NO GPU / NO OPENCL)
            LlmInference.LlmInferenceOptions inferenceOptions =
                LlmInference.LlmInferenceOptions.builder()
                    .setModelPath(modelPathForEngine)
                    .setMaxTokens(LOW_RAM_MAX_TOKENS)
                    .setPreferredBackend(LlmInference.Backend.CPU)
                    .build();

            LlmInference createdEngine = LlmInference.createFromOptions(appContext, inferenceOptions);

            // Validate session initialization up front so CPU engine readiness is guaranteed
            LlmInferenceSession.LlmInferenceSessionOptions warmupOptions =
                LlmInferenceSession.LlmInferenceSessionOptions.builder()
                    .setTopK(DEFAULT_TOP_K)
                    .setTemperature(DEFAULT_TEMPERATURE)
                    .build();
            LlmInferenceSession warmupSession = LlmInferenceSession.createFromOptions(createdEngine, warmupOptions);
            try {
                // Warm check succeeded on CPU backend
            } finally {
                try {
                    warmupSession.close();
                } catch (Throwable ignored) {
                    // Ignore close error
                }
            }

            synchronized (modelLock) {
                llmInference = createdEngine;
                activeModelPfd = openedPfd;
                modelUri = trimmedUri;
                modelName = detectedName;
                resolvedModelPath = modelPathForEngine;
                modelSizeBytes = resolvedSize;
                activeBackend = "cpu";
                status = "ready";
                lastErrorCode = "";
                lastErrorMessage = "";
                persistModelMeta(modelUri, modelName, modelSizeBytes);
            }
            emitStatus();
        } catch (OutOfMemoryError oom) {
            Log.e(TAG, "OutOfMemoryError while initializing CPU LLM", oom);
            closeQuietly(openedPfd);
            synchronized (modelLock) {
                closeInferenceLocked();
            }
            System.gc();
            markError("OOM", ERR_LOW_RAM_MSG);
        } catch (Throwable t) {
            Log.e(TAG, "Failed to initialize MediaPipe CPU LlmInference", t);
            closeQuietly(openedPfd);
            synchronized (modelLock) {
                closeInferenceLocked();
            }
            String errText = t.getMessage() != null ? t.getMessage() : "";
            String lowerErr = errText.toLowerCase(Locale.US);
            if (lowerErr.contains("out of memory") || lowerErr.contains("bad_alloc") || lowerErr.contains("mmap")) {
                System.gc();
                markError("OOM", ERR_LOW_RAM_MSG);
            } else if (
                lowerErr.contains("opencl") ||
                lowerErr.contains("clsetperfhintqcom") ||
                lowerErr.contains("invalid") ||
                lowerErr.contains("zip") ||
                lowerErr.contains("flatbuffer") ||
                lowerErr.contains("model")
            ) {
                markError("INVALID_MODEL", ERR_INVALID_MODEL_MSG);
            } else {
                markError("LOAD_FAILED", errText.isEmpty() ? ERR_INVALID_MODEL_MSG : errText);
            }
        }
    }

    /**
     * Maps the SAF file descriptor to a zero-byte symlink preserving the .bin/.task extension,
     * falling back directly to /proc/self/fd/<fd> if symlinks are disallowed.
     */
    private String createZeroCopyFdPath(int fd, String fileName) {
        String procFdPath = "/proc/self/fd/" + fd;
        try {
            File linksDir = new File(appContext.getFilesDir(), FD_LINKS_DIR);
            if (!linksDir.exists() && !linksDir.mkdirs()) {
                return procFdPath;
            }
            File linkFile = new File(linksDir, fileName);
            if (linkFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                linkFile.delete();
            }
            Os.symlink(procFdPath, linkFile.getAbsolutePath());
            return linkFile.getAbsolutePath();
        } catch (Throwable ignored) {
            return procFdPath;
        }
    }

    private void handleFatalInferenceError(
        String requestId,
        String code,
        String message,
        boolean unloadModelOnError,
        GenerationListener listener
    ) {
        if (unloadModelOnError) {
            synchronized (modelLock) {
                closeInferenceLocked();
                status = "error";
                lastErrorCode = code;
                lastErrorMessage = message;
            }
            System.gc();
            emitStatus();
        }
        if (listener != null) {
            listener.onError(requestId, code, message);
        }
    }

    private String resolveNameFromUriOrPath(String uriOrPath) {
        if (uriOrPath.startsWith("content://")) {
            return queryDisplayName(appContext.getContentResolver(), Uri.parse(uriOrPath));
        }
        return uriOrPath;
    }

    private static String queryDisplayName(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String val = cursor.getString(idx);
                    if (val != null) return val.trim();
                }
            }
        } catch (Exception ignored) {
            // Fallback below
        }
        String last = uri.getLastPathSegment();
        return last != null ? last : "";
    }

    private static long queryFileSize(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.SIZE }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (idx >= 0 && !cursor.isNull(idx)) {
                    return cursor.getLong(idx);
                }
            }
        } catch (Exception ignored) {
            // Ignore size lookup failure
        }
        return 0L;
    }

    private static String sanitizeFileName(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        int slash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
        String base = slash >= 0 ? trimmed.substring(slash + 1) : trimmed;
        return base.replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    private void cleanupLegacyCopiedFiles() {
        cleanupDirectory(new File(appContext.getFilesDir(), LEGACY_MODELS_DIR));
    }

    private static void cleanupDirectory(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private void closeInferenceLocked() {
        if (llmInference != null) {
            try {
                llmInference.close();
            } catch (Throwable e) {
                Log.w(TAG, "Error closing LlmInference", e);
            } finally {
                llmInference = null;
            }
        }
        closeQuietly(activeModelPfd);
        activeModelPfd = null;
    }

    private static void closeQuietly(ParcelFileDescriptor pfd) {
        if (pfd != null) {
            try {
                pfd.close();
            } catch (Throwable ignored) {
                // Ignore FD close errors
            }
        }
    }

    private void markError(String code, String message) {
        synchronized (modelLock) {
            status = "error";
            lastErrorCode = code;
            lastErrorMessage = message;
        }
        emitStatus();
    }

    private void emitStatus() {
        StatusListener listener = statusListener;
        if (listener != null) {
            listener.onStatusChanged(getStatusJson());
        }
    }

    private void persistModelMeta(String uri, String name, long size) {
        appContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_MODEL_URI, uri)
            .putString(KEY_MODEL_NAME, name)
            .putLong(KEY_MODEL_SIZE, size)
            .apply();
    }

    private long[] readRamStatsMb() {
        try {
            ActivityManager am = (ActivityManager) appContext.getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return new long[] { -1L, -1L };
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            long availMb = Math.round(mi.availMem / (1024.0 * 1024.0));
            long totalMb = Math.round(mi.totalMem / (1024.0 * 1024.0));
            return new long[] { availMb, totalMb };
        } catch (Exception ignored) {
            return new long[] { -1L, -1L };
        }
    }
}

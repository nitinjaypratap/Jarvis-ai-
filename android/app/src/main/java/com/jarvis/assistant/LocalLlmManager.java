package com.jarvis.assistant;

import android.app.ActivityManager;
import android.content.Context;
import android.util.Log;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mediapipe.tasks.genai.llminference.LlmInference;
import com.google.mediapipe.tasks.genai.llminference.LlmInferenceSession;
import java.io.File;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/**
 * On-device MediaPipe Tasks GenAI (LiteRT LLM Inference) manager tuned for 6GB RAM / Adreno Android devices.
 *
 * Key production guarantees:
 * 1. Never passes content:// URIs or /proc/self/fd symlinks to C++ (eliminates scoped_file_posix.cc fd = -1 crash).
 * 2. Streams SAF files into app-private POSIX storage (filesDir/models/) via ModelLoaderHelper with > 1.8 GB free-space validation.
 * 3. Persists the absolute sandbox path in SettingsRepository across restarts to avoid redundant copies.
 * 4. Forces LlmInference.Backend.CPU (no OpenCL/GPU delegate), maxTokens = 512, topK = 40, temperature = 0.7.
 * 5. Reports copy progress and structured error diagnostics (filename, size MB, exception trace) to the UI.
 */
public final class LocalLlmManager {

    private static final String TAG = "JarvisLocalLlm";

    private static final int LOW_RAM_MAX_TOKENS = 512;
    private static final int DEFAULT_TOP_K = 40;
    private static final float DEFAULT_TEMPERATURE = 0.7f;

    public static final String ERR_LOW_RAM_MSG =
        "⚠️ Low RAM Error: Close background apps to free 1.5 GB RAM, then tap retry.";
    public static final String ERR_INVALID_MODEL_MSG =
        "⚠️ Invalid Model: Please select 'gemma-2b-it-cpu-int4.bin' (or .task / .litertlm CPU model only).";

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
    private final SettingsRepository settingsRepo;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Object modelLock = new Object();

    private volatile LlmInference llmInference;
    private volatile String status = "unloaded"; // unloaded | loading | ready | error
    private volatile String phase = "unloaded";  // unloaded | copying | initializing | ready | error
    private volatile int copyProgress = 0;
    private volatile long copiedBytes = 0L;
    private volatile long totalBytes = 0L;

    private volatile String modelUri = "";
    private volatile String modelName = "";
    private volatile String resolvedModelPath = "";
    private volatile long modelSizeBytes = 0L;
    private volatile String lastErrorCode = "";
    private volatile String lastErrorMessage = "";
    private volatile String lastDiagnostics = "";

    private final AtomicBoolean isGenerating = new AtomicBoolean(false);
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private final AtomicReference<LlmInferenceSession> activeSessionRef = new AtomicReference<>(null);
    private volatile StatusListener statusListener;

    private LocalLlmManager(Context context) {
        this.appContext = context.getApplicationContext();
        this.settingsRepo = SettingsRepository.getInstance(this.appContext);
        ModelLoaderHelper.cleanupLegacyArtifacts(this.appContext);

        // Restore persisted private sandbox file metadata across app restarts
        String savedPath = settingsRepo.getSavedLocalModelPath();
        String savedName = settingsRepo.getSavedLocalModelName();
        long savedSize = settingsRepo.getSavedLocalModelSizeBytes();
        String savedSourceUri = settingsRepo.getSavedLocalModelSourceUri();
        if (!savedPath.isEmpty()) {
            File f = new File(savedPath);
            if (f.exists() && f.isFile() && f.canRead() && f.length() > 0) {
                this.resolvedModelPath = f.getAbsolutePath();
                this.modelName = !savedName.isEmpty() ? savedName : f.getName();
                this.modelSizeBytes = f.length() > 0 ? f.length() : savedSize;
                this.modelUri = !savedSourceUri.isEmpty() ? savedSourceUri : f.getAbsolutePath();
            } else {
                settingsRepo.clearLocalModelMeta();
            }
        }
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
            json.put("phase", phase);
            json.put("ready", "ready".equals(status) && llmInference != null);
            json.put("copyProgress", copyProgress);
            json.put("copiedBytes", copiedBytes);
            json.put("totalBytes", totalBytes);
            json.put("modelUri", modelUri != null ? modelUri : "");
            json.put("modelName", modelName != null ? modelName : "");
            json.put("modelPath", resolvedModelPath != null ? resolvedModelPath : "");
            json.put("modelSizeBytes", modelSizeBytes);
            json.put("backend", "cpu");
            json.put("generating", isGenerating.get());
            json.put("errorCode", lastErrorCode != null ? lastErrorCode : "");
            json.put("errorMessage", lastErrorMessage != null ? lastErrorMessage : "");
            json.put("diagnostics", lastDiagnostics != null ? lastDiagnostics : "");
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
                closeSessionAndInferenceLocked();
                if (clearSelection) {
                    ModelLoaderHelper.clearCopiedModels(appContext);
                    settingsRepo.clearLocalModelMeta();
                    modelUri = "";
                    modelName = "";
                    resolvedModelPath = "";
                    modelSizeBytes = 0L;
                }
                status = "unloaded";
                phase = "unloaded";
                copyProgress = 0;
                copiedBytes = 0L;
                totalBytes = 0L;
                lastErrorCode = "";
                lastErrorMessage = "";
                lastDiagnostics = "";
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
                        "Local on-device CPU model is not loaded. Pick a .bin/.task/.litertlm file in Offline Mode."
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
                handleFatalInferenceError(requestId, "OOM", ERR_LOW_RAM_MSG, formatDiagnostics(modelName, modelSizeBytes, resolvedModelPath, oom), true, listener);
            } catch (Throwable t) {
                Log.e(TAG, "Local CPU inference failure", t);
                String msg = t.getMessage() != null ? t.getMessage() : "Local inference failed.";
                boolean isOom = msg.toLowerCase(Locale.US).contains("out of memory") ||
                    msg.toLowerCase(Locale.US).contains("bad_alloc");
                handleFatalInferenceError(
                    requestId,
                    isOom ? "OOM" : "INFERENCE_FAILED",
                    isOom ? ERR_LOW_RAM_MSG : msg,
                    formatDiagnostics(modelName, modelSizeBytes, resolvedModelPath, t),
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
        String sourceToUse = (uriOrPath != null && !uriOrPath.trim().isEmpty())
            ? uriOrPath.trim()
            : settingsRepo.getSavedLocalModelPath();

        if (sourceToUse.isEmpty()) {
            markError("NO_FILE", ERR_INVALID_MODEL_MSG, "No model URI or saved sandbox path provided.");
            return;
        }

        // Release any active inference session & engine BEFORE reloading to stay inside 6GB RAM budget
        synchronized (modelLock) {
            closeSessionAndInferenceLocked();
            modelUri = sourceToUse;
            if (displayNameHint != null && !displayNameHint.trim().isEmpty()) {
                modelName = displayNameHint.trim();
            } else if (modelName.isEmpty()) {
                modelName = ModelLoaderHelper.TARGET_MODEL_FILENAME;
            }
            status = "loading";
            phase = "copying";
            copyProgress = 0;
            copiedBytes = 0L;
            totalBytes = 0L;
            lastErrorCode = "";
            lastErrorMessage = "";
            lastDiagnostics = "";
        }
        emitStatus();

        // Validate extension & reject GPU/OpenCL-only bundles up front when filename is known
        String nameToValidate = (displayNameHint != null && !displayNameHint.trim().isEmpty())
            ? displayNameHint.trim()
            : (!sourceToUse.startsWith("content://") ? new File(sourceToUse).getName() : modelName);

        if (!nameToValidate.isEmpty() && (sourceToUse.startsWith("file://") || !sourceToUse.startsWith("content://"))) {
            if (!ModelLoaderHelper.isSupportedModelExtension(nameToValidate) || ModelLoaderHelper.isGpuOnlyModelName(nameToValidate)) {
                markError(
                    "INVALID_MODEL",
                    ERR_INVALID_MODEL_MSG,
                    "File: " + nameToValidate + " | Rejected: requires CPU .bin, .task, or .litertlm model."
                );
                return;
            }
        } else if (displayNameHint != null && !displayNameHint.trim().isEmpty()) {
            if (!ModelLoaderHelper.isSupportedModelExtension(displayNameHint) || ModelLoaderHelper.isGpuOnlyModelName(displayNameHint)) {
                markError(
                    "INVALID_MODEL",
                    ERR_INVALID_MODEL_MSG,
                    "File: " + displayNameHint + " | Rejected: requires CPU .bin, .task, or .litertlm model."
                );
                return;
            }
        }

        File localModelFile = null;
        try {
            // Stream-copy SAF URI into private app sandbox (or reuse existing persisted file)
            ModelLoaderHelper.CopyResult copyResult = ModelLoaderHelper.ensureModelInPrivateSandbox(
                appContext,
                sourceToUse,
                displayNameHint,
                (percent, doneBytes, expectedBytes) -> {
                    synchronized (modelLock) {
                        phase = "copying";
                        copyProgress = percent;
                        copiedBytes = doneBytes;
                        totalBytes = expectedBytes;
                    }
                    emitStatus();
                }
            );

            localModelFile = copyResult.file;
            if (!ModelLoaderHelper.isSupportedModelExtension(copyResult.displayName)
                || ModelLoaderHelper.isGpuOnlyModelName(copyResult.displayName)) {
                markError(
                    "INVALID_MODEL",
                    ERR_INVALID_MODEL_MSG,
                    "File: " + copyResult.displayName + " (" + formatMb(copyResult.sizeBytes) + ") | GPU-only or unsupported format."
                );
                return;
            }

            if (!localModelFile.exists() || !localModelFile.isFile() || !localModelFile.canRead() || localModelFile.length() <= 0) {
                markError(
                    "FILE_UNREADABLE",
                    "Could not open copied model file from private storage.",
                    "Path: " + localModelFile.getAbsolutePath() + " | Exists=" + localModelFile.exists() + " | Len=" + localModelFile.length()
                );
                return;
            }

            synchronized (modelLock) {
                modelName = copyResult.displayName;
                resolvedModelPath = localModelFile.getAbsolutePath();
                modelSizeBytes = copyResult.sizeBytes;
                phase = "initializing";
                copyProgress = 100;
                copiedBytes = copyResult.sizeBytes;
                totalBytes = copyResult.sizeBytes;
            }
            emitStatus();

            // Purge transient Java heap garbage before MediaPipe allocates native CPU tensor buffers
            System.gc();

            // STRICT CPU INFERENCE BACKEND (NO GPU / NO OPENCL)
            LlmInference.LlmInferenceOptions inferenceOptions =
                LlmInference.LlmInferenceOptions.builder()
                    .setModelPath(localModelFile.getAbsolutePath())
                    .setMaxTokens(LOW_RAM_MAX_TOKENS)
                    .setPreferredBackend(LlmInference.Backend.CPU)
                    .build();

            LlmInference createdEngine = LlmInference.createFromOptions(appContext, inferenceOptions);

            // Warm session verification so readiness is confirmed before surfacing green chip
            LlmInferenceSession.LlmInferenceSessionOptions warmupOptions =
                LlmInferenceSession.LlmInferenceSessionOptions.builder()
                    .setTopK(DEFAULT_TOP_K)
                    .setTemperature(DEFAULT_TEMPERATURE)
                    .build();
            LlmInferenceSession warmupSession = LlmInferenceSession.createFromOptions(createdEngine, warmupOptions);
            try {
                // CPU session initialized cleanly
            } finally {
                try {
                    warmupSession.close();
                } catch (Throwable ignored) {
                    // Ignore close errors
                }
            }

            synchronized (modelLock) {
                llmInference = createdEngine;
                modelUri = sourceToUse;
                modelName = copyResult.displayName;
                resolvedModelPath = localModelFile.getAbsolutePath();
                modelSizeBytes = copyResult.sizeBytes;
                status = "ready";
                phase = "ready";
                lastErrorCode = "";
                lastErrorMessage = "";
                lastDiagnostics = "";
                settingsRepo.saveLocalModelMeta(
                    localModelFile.getAbsolutePath(),
                    copyResult.displayName,
                    copyResult.sizeBytes,
                    sourceToUse
                );
            }
            emitStatus();
        } catch (OutOfMemoryError oom) {
            Log.e(TAG, "OutOfMemoryError while initializing CPU LLM", oom);
            synchronized (modelLock) {
                closeSessionAndInferenceLocked();
            }
            System.gc();
            String diag = formatDiagnostics(
                modelName,
                localModelFile != null ? localModelFile.length() : modelSizeBytes,
                localModelFile != null ? localModelFile.getAbsolutePath() : resolvedModelPath,
                oom
            );
            markError("OOM", ERR_LOW_RAM_MSG, diag);
        } catch (Throwable t) {
            Log.e(TAG, "Failed to initialize MediaPipe CPU LlmInference", t);
            synchronized (modelLock) {
                closeSessionAndInferenceLocked();
            }
            String errText = t.getMessage() != null ? t.getMessage().trim() : "";
            String lowerErr = errText.toLowerCase(Locale.US);
            long sizeForDiag = localModelFile != null ? localModelFile.length() : modelSizeBytes;
            String pathForDiag = localModelFile != null ? localModelFile.getAbsolutePath() : resolvedModelPath;
            String diag = formatDiagnostics(modelName, sizeForDiag, pathForDiag, t);

            if (lowerErr.contains("insufficient storage")) {
                markError("LOW_STORAGE", errText, diag);
            } else if (lowerErr.contains("out of memory") || lowerErr.contains("bad_alloc") || lowerErr.contains("mmap")) {
                System.gc();
                markError("OOM", ERR_LOW_RAM_MSG, diag);
            } else if (
                lowerErr.contains("opencl") ||
                lowerErr.contains("clsetperfhintqcom") ||
                lowerErr.contains("flatbuffer") ||
                lowerErr.contains("zip")
            ) {
                markError("INVALID_MODEL", ERR_INVALID_MODEL_MSG, diag);
            } else {
                markError("LOAD_FAILED", errText.isEmpty() ? ERR_INVALID_MODEL_MSG : errText, diag);
            }
        }
    }

    private void handleFatalInferenceError(
        String requestId,
        String code,
        String message,
        String diagnostics,
        boolean unloadModelOnError,
        GenerationListener listener
    ) {
        if (unloadModelOnError) {
            synchronized (modelLock) {
                closeSessionAndInferenceLocked();
                status = "error";
                phase = "error";
                lastErrorCode = code;
                lastErrorMessage = message;
                lastDiagnostics = diagnostics;
            }
            System.gc();
            emitStatus();
        }
        if (listener != null) {
            listener.onError(requestId, code, message);
        }
    }

    private void closeSessionAndInferenceLocked() {
        LlmInferenceSession session = activeSessionRef.getAndSet(null);
        if (session != null) {
            try {
                session.close();
            } catch (Throwable ignored) {
                // Ignore session close errors
            }
        }
        if (llmInference != null) {
            try {
                llmInference.close();
            } catch (Throwable e) {
                Log.w(TAG, "Error closing LlmInference", e);
            } finally {
                llmInference = null;
            }
        }
    }

    private void markError(String code, String message, String diagnostics) {
        synchronized (modelLock) {
            status = "error";
            phase = "error";
            lastErrorCode = code;
            lastErrorMessage = message;
            lastDiagnostics = diagnostics != null ? diagnostics : "";
        }
        emitStatus();
    }

    private void emitStatus() {
        StatusListener listener = statusListener;
        if (listener != null) {
            listener.onStatusChanged(getStatusJson());
        }
    }

    private static String formatMb(long bytes) {
        if (bytes <= 0L) return "0 MB";
        return String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0));
    }

    private static String formatDiagnostics(String fileName, long sizeBytes, String path, Throwable t) {
        StringBuilder sb = new StringBuilder();
        sb.append("File: ").append(fileName != null && !fileName.isEmpty() ? fileName : "(unknown)");
        sb.append(" | Size: ").append(formatMb(sizeBytes));
        if (path != null && !path.isEmpty()) {
            sb.append("\nPath: ").append(path);
        }
        if (t != null) {
            sb.append("\nException: ").append(t.getClass().getSimpleName());
            if (t.getMessage() != null && !t.getMessage().trim().isEmpty()) {
                sb.append(" — ").append(t.getMessage().trim());
            }
            StringWriter sw = new StringWriter();
            PrintWriter pw = new PrintWriter(sw);
            t.printStackTrace(pw);
            String fullTrace = sw.toString();
            String[] lines = fullTrace.split("\\r?\\n");
            int limit = Math.min(lines.length, 6);
            sb.append("\nTrace:");
            for (int i = 0; i < limit; i++) {
                sb.append("\n  ").append(lines[i]);
            }
        }
        return sb.toString();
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

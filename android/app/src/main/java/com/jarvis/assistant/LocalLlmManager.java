package com.jarvis.assistant;

import android.app.ActivityManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.StatFs;
import android.provider.OpenableColumns;
import android.util.Log;
import com.google.mediapipe.tasks.genai.llminference.LlmInference;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/**
 * On-device MediaPipe Tasks GenAI (LiteRT LLM Inference) manager tuned for 6GB RAM Android devices.
 * Runs model loading, SAF URI streaming, inference, and unloading strictly off the main UI thread.
 */
public final class LocalLlmManager {

    private static final String TAG = "JarvisLocalLlm";
    private static final String PREFS_NAME = "jarvis_local_llm_prefs";
    private static final String KEY_MODEL_URI = "model_uri";
    private static final String KEY_MODEL_NAME = "model_name";
    private static final String KEY_MODEL_PATH = "model_path";
    private static final String KEY_MODEL_SIZE = "model_size";
    private static final String MODELS_DIR_NAME = "llm_models";

    private static final int DEFAULT_MAX_TOKENS = 1024;
    private static final int DEFAULT_TOP_K = 40;
    private static final float DEFAULT_TEMPERATURE = 0.7f;
    private static final int DEFAULT_RANDOM_SEED = 42;
    private static final int COPY_BUFFER_BYTES = 64 * 1024;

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
    private final AtomicReference<String> activeRequestId = new AtomicReference<>("");
    private final AtomicReference<GenerationListener> activeGenerationListener = new AtomicReference<>(null);
    private final StringBuilder activeBuffer = new StringBuilder();
    private volatile long activeStartedAtMs = 0L;
    private volatile StatusListener statusListener;

    private LocalLlmManager(Context context) {
        this.appContext = context.getApplicationContext();
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        this.modelUri = prefs.getString(KEY_MODEL_URI, "");
        this.modelName = prefs.getString(KEY_MODEL_NAME, "");
        this.resolvedModelPath = prefs.getString(KEY_MODEL_PATH, "");
        this.modelSizeBytes = prefs.getLong(KEY_MODEL_SIZE, 0L);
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
            json.put("status", status);
            json.put("ready", "ready".equals(status) && llmInference != null);
            json.put("modelUri", modelUri != null ? modelUri : "");
            json.put("modelName", modelName != null ? modelName : "");
            json.put("modelPath", resolvedModelPath != null ? resolvedModelPath : "");
            json.put("modelSizeBytes", modelSizeBytes);
            json.put("backend", activeBackend);
            json.put("generating", isGenerating.get());
            json.put("errorCode", lastErrorCode != null ? lastErrorCode : "");
            json.put("errorMessage", lastErrorMessage != null ? lastErrorMessage : "");
        } catch (Exception ignored) {
            // Return partial JSON
        }
        return json;
    }

    public void loadModel(String uriOrPath, String displayNameHint) {
        executor.execute(() -> loadModelInternal(uriOrPath, displayNameHint));
    }

    public void unloadModel(boolean deleteCachedCopy) {
        executor.execute(() -> {
            cancelRequested.set(true);
            synchronized (modelLock) {
                closeInferenceLocked();
                if (deleteCachedCopy) {
                    cleanupCachedModelsDir();
                    modelUri = "";
                    modelName = "";
                    resolvedModelPath = "";
                    modelSizeBytes = 0L;
                    persistModelMeta("", "", "", 0L);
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
                        "Local on-device model is not loaded."
                    );
                }
                return;
            }

            isGenerating.set(true);
            cancelRequested.set(false);
            activeRequestId.set(requestId != null ? requestId : "");
            activeGenerationListener.set(listener);
            synchronized (activeBuffer) {
                activeBuffer.setLength(0);
            }
            activeStartedAtMs = System.currentTimeMillis();

            try {
                engine.generateResponseAsync(prompt);
            } catch (OutOfMemoryError oom) {
                Log.e(TAG, "OOM during on-device generation", oom);
                handleFatalInferenceError(
                    requestId,
                    "OOM",
                    "Device ran low on RAM during local inference.",
                    true
                );
            } catch (Throwable t) {
                Log.e(TAG, "Local inference failure", t);
                handleFatalInferenceError(
                    requestId,
                    "INFERENCE_FAILED",
                    t.getMessage() != null ? t.getMessage() : "Local inference failed.",
                    false
                );
            }
        });
    }

    private void loadModelInternal(String uriOrPath, String displayNameHint) {
        if (uriOrPath == null || uriOrPath.trim().isEmpty()) {
            markError("NO_FILE", "No model file path or URI provided.");
            return;
        }

        synchronized (modelLock) {
            closeInferenceLocked();
            status = "loading";
            lastErrorCode = "";
            lastErrorMessage = "";
            if (displayNameHint != null && !displayNameHint.trim().isEmpty()) {
                modelName = displayNameHint.trim();
            }
            modelUri = uriOrPath.trim();
        }
        emitStatus();

        try {
            File localModelFile = resolveModelToLocalFile(uriOrPath.trim(), displayNameHint);
            if (localModelFile == null || !localModelFile.exists() || localModelFile.length() <= 0) {
                markError("MODEL_NOT_FOUND", "Selected model file could not be read or is empty.");
                return;
            }

            String fileNameLower = localModelFile.getName().toLowerCase(Locale.US);
            if (!fileNameLower.endsWith(".bin") && !fileNameLower.endsWith(".task")) {
                markError("UNSUPPORTED_FORMAT", "Select a MediaPipe .bin or .task quantized LLM file.");
                return;
            }

            long availRamMb = getAvailableRamMb();
            if (availRamMb > 0 && availRamMb < 650) {
                Log.w(TAG, "Low available RAM before model load: " + availRamMb + " MB");
            }

            LlmInference created = null;
            String chosenBackend = "cpu";
            Throwable lastInitError = null;

            // Attempt GPU delegate first if supported by runtime/model, then fall back cleanly to CPU.
            boolean triedGpu = false;
            if (supportsPreferredBackendMethod()) {
                triedGpu = true;
                try {
                    created = createInferenceEngine(localModelFile.getAbsolutePath(), "GPU");
                    chosenBackend = "gpu";
                } catch (OutOfMemoryError oom) {
                    throw oom;
                } catch (Throwable gpuErr) {
                    Log.w(TAG, "GPU delegate initialization failed, falling back to CPU", gpuErr);
                    lastInitError = gpuErr;
                    created = null;
                }
            }

            if (created == null) {
                try {
                    created = createInferenceEngine(
                        localModelFile.getAbsolutePath(),
                        triedGpu ? "CPU" : null
                    );
                    chosenBackend = "cpu";
                } catch (Throwable cpuErr) {
                    if (lastInitError != null && cpuErr == null) {
                        throw lastInitError;
                    }
                    throw cpuErr;
                }
            }

            synchronized (modelLock) {
                llmInference = created;
                modelUri = uriOrPath.trim();
                modelName = localModelFile.getName();
                resolvedModelPath = localModelFile.getAbsolutePath();
                modelSizeBytes = localModelFile.length();
                activeBackend = chosenBackend;
                status = "ready";
                lastErrorCode = "";
                lastErrorMessage = "";
                persistModelMeta(modelUri, modelName, resolvedModelPath, modelSizeBytes);
            }
            emitStatus();
        } catch (OutOfMemoryError oom) {
            Log.e(TAG, "OutOfMemoryError while loading model", oom);
            synchronized (modelLock) {
                closeInferenceLocked();
            }
            System.gc();
            markError(
                "OOM",
                "Not enough free RAM to load this model. Close background apps or use a 4-bit INT4 Gemma-2B model."
            );
        } catch (UnsatisfiedLinkError ule) {
            Log.e(TAG, "Native MediaPipe library unavailable for ABI", ule);
            markError(
                "ABI_UNSUPPORTED",
                "MediaPipe native runtime requires an arm64-v8a Android device."
            );
        } catch (Throwable t) {
            Log.e(TAG, "Failed to initialize MediaPipe LlmInference", t);
            markError(
                "LOAD_FAILED",
                t.getMessage() != null ? t.getMessage() : "Unable to load MediaPipe model."
            );
        }
    }

    private LlmInference createInferenceEngine(String absolutePath, String backendName) {
        LlmInference.LlmInferenceOptions.Builder builder = LlmInference.LlmInferenceOptions.builder()
            .setModelPath(absolutePath)
            .setMaxTokens(DEFAULT_MAX_TOKENS)
            .setTopK(DEFAULT_TOP_K)
            .setTemperature(DEFAULT_TEMPERATURE)
            .setRandomSeed(DEFAULT_RANDOM_SEED)
            .setResultListener((partialResult, done) -> handlePartialResult(partialResult, done));

        if (backendName != null) {
            applyPreferredBackendReflective(builder, backendName);
        }

        return LlmInference.createFromOptions(appContext, builder.build());
    }

    private void handlePartialResult(String partialResult, boolean done) {
        GenerationListener listener = activeGenerationListener.get();
        String requestId = activeRequestId.get();
        if (cancelRequested.get()) {
            if (done) {
                isGenerating.set(false);
                activeGenerationListener.set(null);
            }
            return;
        }
        if (partialResult != null && !partialResult.isEmpty()) {
            synchronized (activeBuffer) {
                activeBuffer.append(partialResult);
            }
            if (listener != null) {
                listener.onDelta(requestId, partialResult);
            }
        }
        if (done) {
            String fullText;
            synchronized (activeBuffer) {
                fullText = activeBuffer.toString();
                activeBuffer.setLength(0);
            }
            long latencyMs = Math.max(1L, System.currentTimeMillis() - activeStartedAtMs);
            isGenerating.set(false);
            activeGenerationListener.set(null);
            if (listener != null) {
                listener.onDone(requestId, fullText, latencyMs, modelName);
            }
        }
    }

    private void handleFatalInferenceError(
        String requestId,
        String code,
        String message,
        boolean unloadModelOnError
    ) {
        isGenerating.set(false);
        GenerationListener listener = activeGenerationListener.getAndSet(null);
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

    private File resolveModelToLocalFile(String uriOrPath, String displayNameHint) throws Exception {
        if (!uriOrPath.startsWith("content://") && !uriOrPath.startsWith("file://")) {
            File direct = new File(uriOrPath);
            if (direct.exists() && direct.isFile() && direct.canRead()) {
                return direct;
            }
        }

        Uri uri = Uri.parse(uriOrPath);
        if ("file".equalsIgnoreCase(uri.getScheme()) && uri.getPath() != null) {
            File fileDirect = new File(uri.getPath());
            if (fileDirect.exists() && fileDirect.isFile() && fileDirect.canRead()) {
                return fileDirect;
            }
        }

        ContentResolver resolver = appContext.getContentResolver();
        String fileName = sanitizeFileName(
            displayNameHint != null && !displayNameHint.trim().isEmpty()
                ? displayNameHint
                : queryDisplayName(resolver, uri)
        );
        if (fileName.isEmpty()) {
            fileName = "jarvis-local-model.bin";
        }

        File modelsDir = new File(appContext.getFilesDir(), MODELS_DIR_NAME);
        if (!modelsDir.exists() && !modelsDir.mkdirs()) {
            throw new IllegalStateException("Unable to create local models directory.");
        }

        //Reuse existing cached file if same name & matching non-zero size
        long expectedSize = queryFileSize(resolver, uri);
        File targetFile = new File(modelsDir, fileName);
        if (
            targetFile.exists() &&
            targetFile.length() > 0 &&
            (expectedSize <= 0 || targetFile.length() == expectedSize)
        ) {
            return targetFile;
        }

        // Clear older cached models so 6GB RAM / tight storage devices don't bloat
        for (File existing : safeListFiles(modelsDir)) {
            if (!existing.equals(targetFile)) {
                //noinspection ResultOfMethodCallIgnored
                existing.delete();
            }
        }

        if (expectedSize > 0) {
            StatFs stat = new StatFs(modelsDir.getAbsolutePath());
            long availableBytes = stat.getAvailableBlocksLong() * stat.getBlockSizeLong();
            if (availableBytes < expectedSize + (64L * 1024L * 1024L)) {
                throw new IllegalStateException("Insufficient internal storage to stage model file.");
            }
        }

        File tempFile = new File(modelsDir, fileName + ".tmp");
        try (
            InputStream in = resolver.openInputStream(uri);
            FileOutputStream out = new FileOutputStream(tempFile, false)
        ) {
            if (in == null) {
                throw new IllegalStateException("Could not open selected model stream.");
            }
            byte[] buffer = new byte[COPY_BUFFER_BYTES];
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
            out.getFD().sync();
        } catch (Exception copyEx) {
            if (tempFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
            }
            throw copyEx;
        }

        if (targetFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            targetFile.delete();
        }
        if (!tempFile.renameTo(targetFile)) {
            throw new IllegalStateException("Failed to finalize staged model file.");
        }
        return targetFile;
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
        return -1L;
    }

    private static String sanitizeFileName(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        int slash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
        String base = slash >= 0 ? trimmed.substring(slash + 1) : trimmed;
        return base.replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    private static File[] safeListFiles(File dir) {
        File[] files = dir.listFiles();
        return files != null ? files : new File[0];
    }

    private void cleanupCachedModelsDir() {
        File modelsDir = new File(appContext.getFilesDir(), MODELS_DIR_NAME);
        if (!modelsDir.exists()) return;
        for (File file : safeListFiles(modelsDir)) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private void closeInferenceLocked() {
        if (llmInference != null) {
            try {
                llmInference.close();
            } catch (Exception e) {
                Log.w(TAG, "Error closing LlmInference", e);
            } finally {
                llmInference = null;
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

    private void persistModelMeta(String uri, String name, String path, long size) {
        appContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_MODEL_URI, uri)
            .putString(KEY_MODEL_NAME, name)
            .putString(KEY_MODEL_PATH, path)
            .putLong(KEY_MODEL_SIZE, size)
            .apply();
    }

    private long getAvailableRamMb() {
        try {
            ActivityManager am = (ActivityManager) appContext.getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return -1L;
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return Math.round(mi.availMem / (1024.0 * 1024.0));
        } catch (Exception ignored) {
            return -1L;
        }
    }

    private static boolean supportsPreferredBackendMethod() {
        try {
            Class<?> backendEnum = Class.forName(
                "com.google.mediapipe.tasks.genai.llminference.LlmInference$Backend"
            );
            LlmInference.LlmInferenceOptions.Builder.class.getMethod("setPreferredBackend", backendEnum);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @SuppressWarnings({ "unchecked", "rawtypes" })
    private static void applyPreferredBackendReflective(
        LlmInference.LlmInferenceOptions.Builder builder,
        String backendName
    ) {
        try {
            Class<?> backendEnum = Class.forName(
                "com.google.mediapipe.tasks.genai.llminference.LlmInference$Backend"
            );
            Object enumValue = Enum.valueOf((Class<Enum>) backendEnum, backendName);
            Method setter = LlmInference.LlmInferenceOptions.Builder.class.getMethod(
                "setPreferredBackend",
                backendEnum
            );
            setter.invoke(builder, enumValue);
        } catch (Throwable ignored) {
            // Method absent on tasks-genai 0.10.14; proceed with default backend
        }
    }
}

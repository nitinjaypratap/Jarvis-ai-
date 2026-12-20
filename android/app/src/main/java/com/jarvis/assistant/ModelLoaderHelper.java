package com.jarvis.assistant;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.StatFs;
import android.provider.OpenableColumns;
import android.util.Log;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * Safely copies user-selected SAF content:// model files (.bin, .task, .litertlm)
 * into the app's private POSIX sandbox (filesDir/models/gemma-2b-it-cpu-int4.bin).
 * Eliminates MediaPipe scoped_file_posix.cc fd = -1 symlink crashes permanently.
 */
public final class ModelLoaderHelper {

    private static final String TAG = "JarvisModelLoader";
    public static final String MODELS_DIR_NAME = "models";
    public static final String TARGET_MODEL_FILENAME = "gemma-2b-it-cpu-int4.bin";
    public static final String LEGACY_LINKS_DIR = "llm_fd_links";
    public static final String LEGACY_MODELS_DIR = "llm_models";
    public static final long MIN_FREE_SPACE_BYTES = 1800L * 1024L * 1024L; // ~1.8 GB
    private static final int COPY_BUFFER_BYTES = 256 * 1024; // 256 KB streaming buffer

    public interface CopyProgressListener {
        void onProgress(int percent, long copiedBytes, long totalBytes);
    }

    public static final class CopyResult {
        public final File file;
        public final String displayName;
        public final long sizeBytes;
        public final boolean reusedExisting;

        public CopyResult(File file, String displayName, long sizeBytes, boolean reusedExisting) {
            this.file = file;
            this.displayName = displayName;
            this.sizeBytes = sizeBytes;
            this.reusedExisting = reusedExisting;
        }
    }

    private ModelLoaderHelper() {}

    public static boolean isSupportedModelExtension(String fileName) {
        if (fileName == null) return false;
        String lower = fileName.trim().toLowerCase(Locale.US);
        return lower.endsWith(".bin") || lower.endsWith(".task") || lower.endsWith(".litertlm");
    }

    public static boolean isGpuOnlyModelName(String fileName) {
        if (fileName == null) return false;
        String lower = fileName.trim().toLowerCase(Locale.US);
        return lower.contains("-gpu-") || lower.contains("_gpu_") || lower.contains("gpu-int");
    }

    public static File getModelsDirectory(Context context) {
        return new File(context.getFilesDir(), MODELS_DIR_NAME);
    }

    public static File getTargetModelFile(Context context, String displayName) {
        File dir = getModelsDirectory(context);
        // Preserve extension if user selects .task or .litertlm; default .bin to canonical filename
        String lower = displayName != null ? displayName.trim().toLowerCase(Locale.US) : "";
        String fileName = TARGET_MODEL_FILENAME;
        if (lower.endsWith(".task")) {
            fileName = "gemma-2b-it-cpu-int4.task";
        } else if (lower.endsWith(".litertlm")) {
            fileName = "gemma-2b-it-cpu-int4.litertlm";
        }
        return new File(dir, fileName);
    }

    public static long getAvailableStorageBytes(Context context) {
        try {
            File target = context.getFilesDir();
            if (!target.exists()) {
                //noinspection ResultOfMethodCallIgnored
                target.mkdirs();
            }
            StatFs statFs = new StatFs(target.getAbsolutePath());
            return statFs.getAvailableBlocksLong() * statFs.getBlockSizeLong();
        } catch (Exception e) {
            Log.w(TAG, "Failed to query free storage via StatFs", e);
            return Long.MAX_VALUE;
        }
    }

    public static void cleanupLegacyArtifacts(Context context) {
        deleteDirectoryContents(new File(context.getFilesDir(), LEGACY_LINKS_DIR));
        deleteDirectoryContents(new File(context.getFilesDir(), LEGACY_MODELS_DIR));
    }

    public static void clearCopiedModels(Context context) {
        deleteDirectoryContents(getModelsDirectory(context));
        cleanupLegacyArtifacts(context);
    }

    /**
     * Resolves an already-copied sandbox file or streams the SAF content:// URI into
     * context.filesDir/models/ using an atomic .part temp file rename.
     */
    public static CopyResult ensureModelInPrivateSandbox(
        Context context,
        String uriOrPath,
        String displayNameHint,
        CopyProgressListener progressListener
    ) throws IOException {
        cleanupLegacyArtifacts(context);

        if (uriOrPath == null || uriOrPath.trim().isEmpty()) {
            throw new IOException("No model file URI or path provided.");
        }
        String trimmed = uriOrPath.trim();

        // 1. Direct local file path (e.g., already copied sandbox file across app restarts)
        if (!trimmed.startsWith("content://") && !trimmed.startsWith("file://")) {
            File direct = new File(trimmed);
            if (direct.exists() && direct.isFile() && direct.canRead() && direct.length() > 0) {
                String name = (displayNameHint != null && !displayNameHint.trim().isEmpty())
                    ? displayNameHint.trim()
                    : direct.getName();
                return new CopyResult(direct, name, direct.length(), true);
            }
            throw new IOException("Persisted model file missing or unreadable: " + trimmed);
        }

        Uri uri = Uri.parse(trimmed);
        if ("file".equalsIgnoreCase(uri.getScheme()) && uri.getPath() != null) {
            File direct = new File(uri.getPath());
            if (direct.exists() && direct.isFile() && direct.canRead() && direct.length() > 0) {
                String name = (displayNameHint != null && !displayNameHint.trim().isEmpty())
                    ? displayNameHint.trim()
                    : direct.getName();
                return new CopyResult(direct, name, direct.length(), true);
            }
            throw new IOException("File URI not readable: " + uri.getPath());
        }

        // 2. content:// URI — check if previously copied file matches persisted metadata
        ContentResolver resolver = context.getContentResolver();
        String displayName = (displayNameHint != null && !displayNameHint.trim().isEmpty())
            ? displayNameHint.trim()
            : queryDisplayName(resolver, uri);
        if (displayName.isEmpty()) displayName = TARGET_MODEL_FILENAME;

        long sourceSize = queryFileSize(resolver, uri);
        SettingsRepository repo = SettingsRepository.getInstance(context);
        String savedPath = repo.getSavedLocalModelPath();
        String savedSourceUri = repo.getSavedLocalModelSourceUri();
        if (!savedPath.isEmpty() && trimmed.equals(savedSourceUri)) {
            File existing = new File(savedPath);
            if (existing.exists() && existing.isFile() && existing.canRead() && existing.length() > 0) {
                if (sourceSize <= 0 || existing.length() == sourceSize) {
                    return new CopyResult(existing, displayName, existing.length(), true);
                }
            }
        }

        // 3. Validate free internal storage (> 1.8 GB) before copying
        long freeBytes = getAvailableStorageBytes(context);
        long requiredBytes = Math.max(MIN_FREE_SPACE_BYTES, sourceSize + (256L * 1024L * 1024L));
        if (freeBytes < requiredBytes) {
            double freeGb = freeBytes / (1024.0 * 1024.0 * 1024.0);
            double needGb = requiredBytes / (1024.0 * 1024.0 * 1024.0);
            throw new IOException(
                String.format(
                    Locale.US,
                    "Insufficient storage space: %.2f GB free, need at least %.2f GB in internal storage to copy %s.",
                    freeGb,
                    needGb,
                    displayName
                )
            );
        }

        File modelsDir = getModelsDirectory(context);
        if (!modelsDir.exists() && !modelsDir.mkdirs()) {
            throw new IOException("Could not create private models directory: " + modelsDir.getAbsolutePath());
        }

        // Remove any older copied files to avoid wasting internal storage
        File targetFile = getTargetModelFile(context, displayName);
        File tempFile = new File(modelsDir, targetFile.getName() + ".part");
        if (tempFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            tempFile.delete();
        }

        long totalCopied = 0L;
        int lastPercent = -1;
        byte[] buffer = new byte[COPY_BUFFER_BYTES];

        try (
            InputStream rawIn = resolver.openInputStream(uri);
            BufferedInputStream in = rawIn != null ? new BufferedInputStream(rawIn, COPY_BUFFER_BYTES) : null;
            OutputStream out = new BufferedOutputStream(new FileOutputStream(tempFile), COPY_BUFFER_BYTES)
        ) {
            if (in == null) {
                throw new IOException("ContentResolver returned null InputStream for URI: " + uri);
            }
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
                totalCopied += read;
                if (progressListener != null) {
                    int percent = sourceSize > 0
                        ? (int) Math.min(99L, (totalCopied * 100L) / sourceSize)
                        : 0;
                    if (percent != lastPercent || totalCopied % (16L * 1024L * 1024L) < COPY_BUFFER_BYTES) {
                        lastPercent = percent;
                        progressListener.onProgress(percent, totalCopied, sourceSize);
                    }
                }
            }
            out.flush();
        } catch (IOException ioe) {
            if (tempFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
            }
            throw ioe;
        }

        if (totalCopied <= 0L) {
            if (tempFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
            }
            throw new IOException("Copied model file is empty (0 bytes): " + displayName);
        }

        if (targetFile.exists() && !targetFile.delete()) {
            Log.w(TAG, "Failed to delete previous model file before rename: " + targetFile.getAbsolutePath());
        }
        if (!tempFile.renameTo(targetFile)) {
            throw new IOException("Failed to finalize model copy into: " + targetFile.getAbsolutePath());
        }

        if (progressListener != null) {
            progressListener.onProgress(100, totalCopied, totalCopied);
        }

        repo.saveLocalModelMeta(targetFile.getAbsolutePath(), displayName, totalCopied, trimmed);
        return new CopyResult(targetFile, displayName, totalCopied, false);
    }

    public static String queryDisplayName(ContentResolver resolver, Uri uri) {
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
        return last != null ? last : TARGET_MODEL_FILENAME;
    }

    public static long queryFileSize(ContentResolver resolver, Uri uri) {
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

    private static void deleteDirectoryContents(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f.isDirectory()) {
                deleteDirectoryContents(f);
            }
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }
}

package com.jarvis.assistant;

import android.Manifest;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.LruCache;
import android.util.Size;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * JARVIS — Phase 03.6
 * Real Android Gallery helper using MediaStore, ContentResolver, and Android Photo Picker.
 *
 * Security & Privacy Rules:
 * - Supports Android 14+ partial access (READ_MEDIA_VISUAL_USER_SELECTED),
 *   Android 13+ granular media permissions (READ_MEDIA_IMAGES / READ_MEDIA_VIDEO),
 *   and API <= 32 READ_EXTERNAL_STORAGE.
 * - Never requests MANAGE_EXTERNAL_STORAGE.
 * - Streams thumbnails via bounded LRU memory cache; never loads all originals into memory.
 * - Never logs image bytes, base64 payloads, or sensitive EXIF data.
 * - Validates content:// URIs strictly and reports expired/revoked URIs honestly.
 */
public final class GalleryBridgeHelper {

    private static final int MAX_THUMB_CACHE_KB = 8 * 1024; // 8 MB bounded thumbnail cache
    private static final int DEFAULT_PAGE_LIMIT = 120;
    private static final int MAX_PAGE_LIMIT = 300;
    private static final int MAX_IMAGE_EDGE_LIMIT = 1600;
    private static final int MIN_IMAGE_EDGE_LIMIT = 256;

    private static final LruCache<String, String> THUMBNAIL_CACHE =
        new LruCache<String, String>(MAX_THUMB_CACHE_KB) {
            @Override
            protected int sizeOf(String key, String value) {
                return Math.max(1, value.length() / 1024);
            }
        };

    private GalleryBridgeHelper() {
        // Utility class
    }

    public static String[] getRequiredMediaPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            return new String[] {
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
            };
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return new String[] {
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO
            };
        }
        return new String[] { Manifest.permission.READ_EXTERNAL_STORAGE };
    }

    public static JSONObject getPermissionStatusJson(Context context) {
        JSONObject out = new JSONObject();
        try {
            boolean hasImages = false;
            boolean hasVideos = false;
            boolean hasSelectedVisual = false;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                hasImages = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.READ_MEDIA_IMAGES
                ) == PackageManager.PERMISSION_GRANTED;
                hasVideos = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.READ_MEDIA_VIDEO
                ) == PackageManager.PERMISSION_GRANTED;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    hasSelectedVisual = ContextCompat.checkSelfPermission(
                        context,
                        Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
                    ) == PackageManager.PERMISSION_GRANTED;
                }
            } else {
                boolean legacy = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.READ_EXTERNAL_STORAGE
                ) == PackageManager.PERMISSION_GRANTED;
                hasImages = legacy;
                hasVideos = legacy;
            }

            String state;
            if (hasImages && hasVideos) {
                state = "full";
            } else if (hasSelectedVisual) {
                state = "partial";
            } else if (hasImages) {
                state = "images_only";
            } else if (hasVideos) {
                state = "videos_only";
            } else {
                state = "denied";
            }

            out.put("ok", true);
            out.put("state", state);
            out.put("hasImages", hasImages);
            out.put("hasVideos", hasVideos);
            out.put("hasPartialAccess", hasSelectedVisual && !(hasImages && hasVideos));
            out.put("sdkInt", Build.VERSION.SDK_INT);
            out.put("photoPickerAvailable", true);
        } catch (Throwable t) {
            try {
                out.put("ok", false);
                out.put("state", "denied");
                out.put("error", "Unable to inspect gallery permission status.");
            } catch (Exception ignored) {}
        }
        return out;
    }

    public static Intent buildPhotoPickerIntent(int maxItems, String mediaFilter) {
        int clampedMax = Math.max(1, Math.min(50, maxItems));
        String filter = mediaFilter != null ? mediaFilter.trim().toLowerCase() : "all";

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Intent intent = new Intent(MediaStore.ACTION_PICK_IMAGES);
            if ("photos".equals(filter) || "images".equals(filter)) {
                intent.setType("image/*");
            } else if ("videos".equals(filter)) {
                intent.setType("video/*");
            }
            if (clampedMax > 1) {
                intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, clampedMax);
            }
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            return intent;
        }

        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        if ("photos".equals(filter) || "images".equals(filter)) {
            intent.setType("image/*");
        } else if ("videos".equals(filter)) {
            intent.setType("video/*");
        } else {
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "video/*" });
        }
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, clampedMax > 1);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        return intent;
    }

    public static JSONObject extractPickedMediaJson(Context context, Intent data) {
        JSONObject out = new JSONObject();
        JSONArray items = new JSONArray();
        if (context == null || data == null) {
            try {
                out.put("ok", false);
                out.put("cancelled", true);
                out.put("items", items);
            } catch (Exception ignored) {}
            return out;
        }

        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                ClipData.Item item = clip.getItemAt(i);
                if (item != null && item.getUri() != null) {
                    uris.add(item.getUri());
                }
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }

        ContentResolver resolver = context.getContentResolver();
        int takeFlags = data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
        for (Uri uri : uris) {
            if (takeFlags != 0) {
                try {
                    resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception ignored) {
                    // System Photo Picker grants temporary read access automatically
                }
            }
            JSONObject meta = readUriMetadata(resolver, uri);
            if (meta != null) {
                items.put(meta);
            }
        }

        try {
            out.put("ok", items.length() > 0);
            out.put("cancelled", items.length() == 0);
            out.put("source", "android_photo_picker");
            out.put("items", items);
        } catch (Exception ignored) {}
        return out;
    }

    private static JSONObject readUriMetadata(ContentResolver resolver, Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme())) return null;
        try {
            String mimeType = resolver.getType(uri);
            if (mimeType == null) mimeType = "image/jpeg";
            boolean isVideo = mimeType.startsWith("video/");
            String displayName = uri.getLastPathSegment() != null ? uri.getLastPathSegment() : "Media";
            long sizeBytes = 0L;

            try (Cursor cursor = resolver.query(
                uri,
                new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE },
                null,
                null,
                null
            )) {
                if (cursor != null && cursor.moveToFirst()) {
                    int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    int sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
                    if (nameIdx >= 0 && cursor.getString(nameIdx) != null) {
                        displayName = cursor.getString(nameIdx).trim();
                    }
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        sizeBytes = cursor.getLong(sizeIdx);
                    }
                }
            } catch (Exception ignored) {}

            long now = System.currentTimeMillis();
            JSONObject obj = new JSONObject();
            obj.put("id", "picker-" + Math.abs(uri.toString().hashCode()));
            obj.put("contentUri", uri.toString());
            obj.put("displayName", displayName);
            obj.put("title", stripExtension(displayName));
            obj.put("mimeType", mimeType);
            obj.put("kind", isVideo ? "video" : "photo");
            obj.put("bucketName", "Selected");
            obj.put("relativePath", "");
            obj.put("sizeBytes", sizeBytes);
            obj.put("width", 0);
            obj.put("height", 0);
            obj.put("durationMs", 0);
            obj.put("dateModifiedMs", now);
            obj.put("dateTakenMs", now);
            obj.put("source", "android_photo_picker");
            return obj;
        } catch (Throwable ignored) {
            return null;
        }
    }

    public static JSONObject queryMediaStoreJson(Context context, String optionsJson) {
        JSONObject out = new JSONObject();
        JSONArray itemsArray = new JSONArray();
        try {
            JSONObject perm = getPermissionStatusJson(context);
            String permState = perm.optString("state", "denied");
            boolean canReadImages = perm.optBoolean("hasImages", false) || perm.optBoolean("hasPartialAccess", false);
            boolean canReadVideos = perm.optBoolean("hasVideos", false) || perm.optBoolean("hasPartialAccess", false);

            if (!canReadImages && !canReadVideos) {
                out.put("ok", false);
                out.put("code", "permission_denied");
                out.put("permissionState", permState);
                out.put("message", "Media permission is required to browse the device gallery.");
                out.put("items", itemsArray);
                return out;
            }

            String kindFilter = "all";
            String bucketFilter = "";
            int limit = DEFAULT_PAGE_LIMIT;
            int offset = 0;

            if (optionsJson != null && !optionsJson.trim().isEmpty()) {
                JSONObject opts = new JSONObject(optionsJson);
                kindFilter = opts.optString("kind", "all").trim().toLowerCase();
                bucketFilter = opts.optString("bucket", "").trim();
                limit = Math.max(1, Math.min(MAX_PAGE_LIMIT, opts.optInt("limit", DEFAULT_PAGE_LIMIT)));
                offset = Math.max(0, opts.optInt("offset", 0));
            }

            List<JSONObject> gathered = new ArrayList<>();
            ContentResolver resolver = context.getContentResolver();
            int perQueryLimit = Math.min(MAX_PAGE_LIMIT + offset, 400);

            if (canReadImages && ("all".equals(kindFilter) || "photo".equals(kindFilter) || "photos".equals(kindFilter))) {
                queryCollection(
                    resolver,
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    false,
                    bucketFilter,
                    perQueryLimit,
                    gathered
                );
            }
            if (canReadVideos && ("all".equals(kindFilter) || "video".equals(kindFilter) || "videos".equals(kindFilter))) {
                queryCollection(
                    resolver,
                    MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                    true,
                    bucketFilter,
                    perQueryLimit,
                    gathered
                );
            }

            Collections.sort(gathered, new Comparator<JSONObject>() {
                @Override
                public int compare(JSONObject a, JSONObject b) {
                    long tA = a.optLong("dateModifiedMs", 0L);
                    long tB = b.optLong("dateModifiedMs", 0L);
                    return Long.compare(tB, tA);
                }
            });

            int totalAccessible = gathered.size();
            int end = Math.min(totalAccessible, offset + limit);
            for (int i = offset; i < end; i++) {
                itemsArray.put(gathered.get(i));
            }

            out.put("ok", true);
            out.put("permissionState", permState);
            out.put("source", "android_mediastore");
            out.put("totalCount", totalAccessible);
            out.put("hasMore", end < totalAccessible);
            out.put("items", itemsArray);
        } catch (SecurityException se) {
            try {
                out.put("ok", false);
                out.put("code", "permission_denied");
                out.put("message", "Access to device media was denied by Android.");
                out.put("items", itemsArray);
            } catch (Exception ignored) {}
        } catch (Throwable t) {
            try {
                out.put("ok", false);
                out.put("code", "query_error");
                out.put("message", "Unable to read Android MediaStore.");
                out.put("items", itemsArray);
            } catch (Exception ignored) {}
        }
        return out;
    }

    private static void queryCollection(
        ContentResolver resolver,
        Uri collectionUri,
        boolean isVideo,
        String bucketFilter,
        int maxRows,
        List<JSONObject> target
    ) {
        List<String> cols = new ArrayList<>();
        cols.add(MediaStore.MediaColumns._ID);
        cols.add(MediaStore.MediaColumns.DISPLAY_NAME);
        cols.add(MediaStore.MediaColumns.MIME_TYPE);
        cols.add(MediaStore.MediaColumns.SIZE);
        cols.add(MediaStore.MediaColumns.WIDTH);
        cols.add(MediaStore.MediaColumns.HEIGHT);
        cols.add(MediaStore.MediaColumns.DATE_MODIFIED);
        cols.add(MediaStore.MediaColumns.DATE_TAKEN);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            cols.add(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
            cols.add(MediaStore.MediaColumns.RELATIVE_PATH);
        }
        if (isVideo) {
            cols.add(MediaStore.Video.VideoColumns.DURATION);
        }

        String selection = null;
        String[] selectionArgs = null;
        if (bucketFilter != null && !bucketFilter.isEmpty() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            selection = MediaStore.MediaColumns.BUCKET_DISPLAY_NAME + " = ?";
            selectionArgs = new String[] { bucketFilter };
        }

        String sortOrder = MediaStore.MediaColumns.DATE_MODIFIED + " DESC";
        try (Cursor cursor = resolver.query(
            collectionUri,
            cols.toArray(new String[0]),
            selection,
            selectionArgs,
            sortOrder
        )) {
            if (cursor == null) return;
            int idIdx = cursor.getColumnIndex(MediaStore.MediaColumns._ID);
            int nameIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
            int mimeIdx = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
            int sizeIdx = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE);
            int wIdx = cursor.getColumnIndex(MediaStore.MediaColumns.WIDTH);
            int hIdx = cursor.getColumnIndex(MediaStore.MediaColumns.HEIGHT);
            int modIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED);
            int takenIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_TAKEN);
            int bucketIdx = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? cursor.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME)
                : -1;
            int relIdx = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? cursor.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH)
                : -1;
            int durIdx = isVideo ? cursor.getColumnIndex(MediaStore.Video.VideoColumns.DURATION) : -1;

            int count = 0;
            while (cursor.moveToNext() && count < maxRows) {
                long id = idIdx >= 0 ? cursor.getLong(idIdx) : -1L;
                if (id <= 0) continue;
                Uri itemUri = ContentUris.withAppendedId(collectionUri, id);
                String name = nameIdx >= 0 && cursor.getString(nameIdx) != null
                    ? cursor.getString(nameIdx).trim()
                    : (isVideo ? "video_" + id : "photo_" + id);
                String mime = mimeIdx >= 0 && cursor.getString(mimeIdx) != null
                    ? cursor.getString(mimeIdx).trim()
                    : (isVideo ? "video/mp4" : "image/jpeg");
                long size = sizeIdx >= 0 ? cursor.getLong(sizeIdx) : 0L;
                int width = wIdx >= 0 ? cursor.getInt(wIdx) : 0;
                int height = hIdx >= 0 ? cursor.getInt(hIdx) : 0;
                long modSec = modIdx >= 0 ? cursor.getLong(modIdx) : 0L;
                long modMs = modSec > 10_000_000_000L ? modSec : modSec * 1000L;
                long takenMs = takenIdx >= 0 ? cursor.getLong(takenIdx) : 0L;
                String bucket = bucketIdx >= 0 && cursor.getString(bucketIdx) != null
                    ? cursor.getString(bucketIdx).trim()
                    : "";
                String relPath = relIdx >= 0 && cursor.getString(relIdx) != null
                    ? cursor.getString(relIdx).trim()
                    : "";
                long durationMs = durIdx >= 0 ? cursor.getLong(durIdx) : 0L;

                JSONObject obj = new JSONObject();
                obj.put("id", (isVideo ? "ms-vid-" : "ms-img-") + id);
                obj.put("contentUri", itemUri.toString());
                obj.put("displayName", name);
                obj.put("title", stripExtension(name));
                obj.put("mimeType", mime);
                obj.put("kind", isVideo ? "video" : "photo");
                obj.put("bucketName", bucket);
                obj.put("relativePath", relPath);
                obj.put("sizeBytes", size);
                obj.put("width", width);
                obj.put("height", height);
                obj.put("durationMs", Math.max(0L, durationMs));
                obj.put("dateModifiedMs", modMs);
                obj.put("dateTakenMs", takenMs > 0L ? takenMs : modMs);
                obj.put("source", "android_mediastore");
                target.add(obj);
                count++;
            }
        } catch (SecurityException se) {
            throw se;
        } catch (Throwable ignored) {
            // Skip unreadable collection rows gracefully
        }
    }

    public static JSONObject loadThumbnailJson(Context context, String uriString, int maxSizePx) {
        JSONObject out = new JSONObject();
        try {
            if (uriString == null || !uriString.startsWith("content://")) {
                out.put("ok", false);
                out.put("code", "invalid_uri");
                out.put("message", "Only content:// media URIs are supported.");
                return out;
            }
            int size = Math.max(96, Math.min(512, maxSizePx));
            String cacheKey = uriString + "::" + size;
            String cached = THUMBNAIL_CACHE.get(cacheKey);
            if (cached != null) {
                out.put("ok", true);
                out.put("contentUri", uriString);
                out.put("dataUrl", cached);
                out.put("cached", true);
                return out;
            }

            Uri uri = Uri.parse(uriString);
            Bitmap bmp = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                Bundle ignored = null;
                bmp = context.getContentResolver().loadThumbnail(uri, new Size(size, size), null);
            } else {
                bmp = decodeDownsampledBitmap(context.getContentResolver(), uri, size);
            }

            if (bmp == null) {
                out.put("ok", false);
                out.put("code", "expired_uri");
                out.put("message", "Thumbnail unavailable or media permission expired.");
                return out;
            }

            String dataUrl = bitmapToJpegDataUrl(bmp, 76);
            bmp.recycle();
            if (dataUrl == null) {
                out.put("ok", false);
                out.put("code", "encode_error");
                out.put("message", "Unable to encode thumbnail.");
                return out;
            }
            THUMBNAIL_CACHE.put(cacheKey, dataUrl);
            out.put("ok", true);
            out.put("contentUri", uriString);
            out.put("dataUrl", dataUrl);
            out.put("cached", false);
        } catch (SecurityException se) {
            try {
                out.put("ok", false);
                out.put("code", "expired_uri");
                out.put("message", "Permission for this media item expired.");
            } catch (Exception ignored) {}
        } catch (Throwable t) {
            try {
                out.put("ok", false);
                out.put("code", "expired_uri");
                out.put("message", "Unable to read thumbnail for this item.");
            } catch (Exception ignored) {}
        }
        return out;
    }

    public static JSONObject readImageDataUrlJson(Context context, String uriString, int maxEdgePx) {
        JSONObject out = new JSONObject();
        try {
            if (uriString == null || !uriString.startsWith("content://")) {
                out.put("ok", false);
                out.put("code", "invalid_uri");
                out.put("message", "Only content:// media URIs can be analyzed.");
                return out;
            }
            int maxEdge = Math.max(MIN_IMAGE_EDGE_LIMIT, Math.min(MAX_IMAGE_EDGE_LIMIT, maxEdgePx));
            Uri uri = Uri.parse(uriString);
            Bitmap bmp = decodeDownsampledBitmap(context.getContentResolver(), uri, maxEdge);
            if (bmp == null) {
                out.put("ok", false);
                out.put("code", "expired_uri");
                out.put("message", "Image could not be opened — permission may have expired.");
                return out;
            }
            Bitmap scaled = scaleDownIfNeeded(bmp, maxEdge);
            String dataUrl = bitmapToJpegDataUrl(scaled, 82);
            int width = scaled.getWidth();
            int height = scaled.getHeight();
            if (scaled != bmp) scaled.recycle();
            bmp.recycle();

            if (dataUrl == null) {
                out.put("ok", false);
                out.put("code", "encode_error");
                out.put("message", "Failed to prepare image for vision analysis.");
                return out;
            }
            out.put("ok", true);
            out.put("contentUri", uriString);
            out.put("dataUrl", dataUrl);
            out.put("width", width);
            out.put("height", height);
            out.put("mimeType", "image/jpeg");
        } catch (SecurityException se) {
            try {
                out.put("ok", false);
                out.put("code", "expired_uri");
                out.put("message", "Permission to read this image expired. Pick it again.");
            } catch (Exception ignored) {}
        } catch (Throwable t) {
            try {
                out.put("ok", false);
                out.put("code", "read_error");
                out.put("message", "Unable to read image bytes from Android storage.");
            } catch (Exception ignored) {}
        }
        return out;
    }

    private static Bitmap decodeDownsampledBitmap(ContentResolver resolver, Uri uri, int maxEdge) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream is = resolver.openInputStream(uri)) {
                if (is == null) return null;
                BitmapFactory.decodeStream(is, null, bounds);
            }
            int sample = 1;
            int longest = Math.max(bounds.outWidth, bounds.outHeight);
            while (longest / sample > maxEdge * 2) {
                sample *= 2;
            }
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            opts.inPreferredConfig = Bitmap.Config.RGB_565;
            try (InputStream is = resolver.openInputStream(uri)) {
                if (is == null) return null;
                return BitmapFactory.decodeStream(is, null, opts);
            }
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static Bitmap scaleDownIfNeeded(Bitmap src, int maxEdge) {
        int w = src.getWidth();
        int h = src.getHeight();
        int longest = Math.max(w, h);
        if (longest <= maxEdge || longest <= 0) return src;
        float scale = (float) maxEdge / (float) longest;
        int tw = Math.max(1, Math.round(w * scale));
        int th = Math.max(1, Math.round(h * scale));
        return Bitmap.createScaledBitmap(src, tw, th, true);
    }

    private static String bitmapToJpegDataUrl(Bitmap bmp, int quality) {
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, quality, baos);
            byte[] bytes = baos.toByteArray();
            if (bytes.length == 0) return null;
            String encoded = Base64.encodeToString(bytes, Base64.NO_WRAP);
            return "data:image/jpeg;base64," + encoded;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static String stripExtension(String name) {
        if (name == null) return "Media";
        int dot = name.lastIndexOf('.');
        if (dot > 0) return name.substring(0, dot);
        return name;
    }

    public static void clearThumbnailCache() {
        THUMBNAIL_CACHE.evictAll();
    }
}

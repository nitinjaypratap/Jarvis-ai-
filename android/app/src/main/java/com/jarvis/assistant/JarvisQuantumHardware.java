package com.jarvis.assistant;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Rect;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.util.Size;
import android.util.SizeF;
import androidx.core.content.ContextCompat;
import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Config;
import com.google.ar.core.Session;
import com.google.ar.core.exceptions.UnavailableApkTooOldException;
import com.google.ar.core.exceptions.UnavailableArcoreNotInstalledException;
import com.google.ar.core.exceptions.UnavailableDeviceNotCompatibleException;
import com.google.ar.core.exceptions.UnavailableSdkTooOldException;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Native Android hardware capability, Camera2 intrinsics, ARCore capability probe,
 * and lifecycle-safe IMU sensor streaming helper for JARVIS QUANTUM (Phase 03).
 *
 * Exposed through the existing MainActivity JarvisNative @JavascriptInterface bridge
 * and CustomEvent('jarvis-quantum-sensor', ...) event delivery mechanism so the app
 * maintains a single unified bridge architecture.
 *
 * Scope guarantees:
 * - Does NOT start a persistent ARCore camera session or resume any AR Session.
 * - Does NOT take ownership of the existing WebView getUserMedia camera pipeline.
 * - Does NOT fabricate camera intrinsics, FOV, distortion coefficients, or sensor data.
 * - Enforces sampling interval >= 10ms (<= 100 Hz), staying below Android 12+ 200 Hz
 *   HIGH_SAMPLING_RATE_SENSORS requirement and protecting WebView from event flooding.
 * - Clearly distinguishes accelerometer (includes gravity) from linearAcceleration,
 *   and gyroscope (angular velocity rad/s) from rotationVector (fused orientation).
 */
public final class JarvisQuantumHardware {

    public interface SensorEventDispatcher {
        void onSensorEvent(JSONObject payload);
    }

    public interface StatusEventDispatcher {
        void onStatusEvent(JSONObject payload);
    }

    private static final int MIN_INTERVAL_MS = 10;
    private static final int MAX_INTERVAL_MS = 1000;
    private static final int DEFAULT_INTERVAL_MS = 50;
    private static final int ARCORE_MAX_RETRIES = 4;
    private static final long ARCORE_RETRY_DELAY_MS = 250L;
    private static final String COORDINATE_SYSTEM = "android_device_frame:+X_right,+Y_up,+Z_out_of_screen";

    private final Context appContext;
    private final SensorEventDispatcher eventDispatcher;
    private final StatusEventDispatcher statusDispatcher;
    private final Object sensorLock = new Object();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private SensorManager sensorManager;
    private HandlerThread sensorThread;
    private Handler sensorHandler;
    private boolean streaming = false;
    private boolean resumeIntended = false;
    private volatile boolean released = false;
    private String lastStreamOptionsJson = null;
    private int activeIntervalMs = DEFAULT_INTERVAL_MS;
    private int activeSamplingPeriodUs = DEFAULT_INTERVAL_MS * 1000;
    private int arCoreRetryCount = 0;
    private Runnable arCoreRetryRunnable = null;
    private final Map<String, SensorEventListener> activeListeners = new HashMap<>();
    private final Map<String, Long> lastDispatchNs = new HashMap<>();

    public JarvisQuantumHardware(Context context, SensorEventDispatcher eventDispatcher) {
        this(context, eventDispatcher, null);
    }

    public JarvisQuantumHardware(
        Context context,
        SensorEventDispatcher eventDispatcher,
        StatusEventDispatcher statusDispatcher
    ) {
        this.appContext = context.getApplicationContext();
        this.eventDispatcher = eventDispatcher;
        this.statusDispatcher = statusDispatcher;
        try {
            Object svc = appContext.getSystemService(Context.SENSOR_SERVICE);
            if (svc instanceof SensorManager) {
                this.sensorManager = (SensorManager) svc;
            }
        } catch (Throwable ignored) {
            this.sensorManager = null;
        }
    }

    // =====================================================================
    // A. HARDWARE, CAMERA2, ARCORE & DEPTH CAPABILITY PROBE
    // =====================================================================

    public String getCapabilitiesJson() {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("platform", "android");
            out.put("androidSdk", Build.VERSION.SDK_INT);
            out.put("deviceManufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : JSONObject.NULL);
            out.put("deviceModel", Build.MODEL != null ? Build.MODEL : JSONObject.NULL);

            // Camera2 summary
            populateCamera2Summary(out);

            // ARCore availability & installation status (without starting a camera stream)
            ArCoreApk.Availability arAvailability = probeArCoreAndDepth(out);
            out.put("arCoreRawAvailability", arAvailability != null ? arAvailability.name() : "UNKNOWN_ERROR");

            // Motion sensors summary
            out.put("availableSensors", buildAvailableSensorsObject());

            // Supported sampling constraints (kept <= 100 Hz so HIGH_SAMPLING_RATE_SENSORS is not needed)
            JSONObject sampling = new JSONObject();
            sampling.put("minIntervalMs", MIN_INTERVAL_MS);
            sampling.put("maxIntervalMs", MAX_INTERVAL_MS);
            sampling.put("defaultIntervalMs", DEFAULT_INTERVAL_MS);
            sampling.put("highSamplingRatePermissionRequired", false);
            JSONArray delays = new JSONArray();
            delays.put("SENSOR_DELAY_NORMAL");
            delays.put("SENSOR_DELAY_UI");
            delays.put("SENSOR_DELAY_GAME");
            sampling.put("supportedDelays", delays);
            out.put("samplingOptions", sampling);
        } catch (JSONException e) {
            return errorJson("Failed to serialize Quantum hardware capabilities: " + e.getMessage());
        }
        return out.toString();
    }

    private void populateCamera2Summary(JSONObject out) throws JSONException {
        JSONArray cameraIds = new JSONArray();
        String primaryBackId = null;
        String hardwareLevel = "unavailable";
        String camera2Status = "unavailable";

        try {
            Object svc = appContext.getSystemService(Context.CAMERA_SERVICE);
            if (!(svc instanceof CameraManager)) {
                out.put("camera2Status", "unsupported");
                out.put("availableCameraIds", cameraIds);
                out.put("primaryBackCameraId", JSONObject.NULL);
                out.put("cameraHardwareLevel", "unavailable");
                return;
            }
            CameraManager cm = (CameraManager) svc;
            String[] ids = cm.getCameraIdList();
            if (ids == null || ids.length == 0) {
                camera2Status = "unsupported";
            } else {
                camera2Status = "supported";
                for (String id : ids) {
                    cameraIds.put(id);
                    if (primaryBackId == null) {
                        try {
                            CameraCharacteristics chars = cm.getCameraCharacteristics(id);
                            Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                            if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                                primaryBackId = id;
                                hardwareLevel = mapHardwareLevel(
                                    chars.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL)
                                );
                            }
                        } catch (Exception ignored) {
                            // Continue inspecting other camera IDs
                        }
                    }
                }
                if (primaryBackId == null) {
                    primaryBackId = ids[0];
                    try {
                        CameraCharacteristics chars = cm.getCameraCharacteristics(primaryBackId);
                        hardwareLevel = mapHardwareLevel(
                            chars.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL)
                        );
                    } catch (Exception ignored) {
                        // Keep unavailable
                    }
                }
            }
        } catch (SecurityException e) {
            camera2Status = "permission_denied";
            out.put("camera2Error", "Camera permission denied.");
        } catch (CameraAccessException e) {
            camera2Status = "unavailable";
            out.put("camera2Error", "Camera2 access exception: " + e.getMessage());
        } catch (Throwable t) {
            camera2Status = "error";
            out.put("camera2Error", "Camera2 query failed: " + t.getMessage());
        }

        out.put("camera2Status", camera2Status);
        out.put("availableCameraIds", cameraIds);
        out.put("primaryBackCameraId", primaryBackId != null ? primaryBackId : JSONObject.NULL);
        out.put("cameraHardwareLevel", hardwareLevel);
    }

    private ArCoreApk.Availability probeArCoreAndDepth(JSONObject out) throws JSONException {
        ArCoreApk.Availability availability;
        try {
            availability = ArCoreApk.getInstance().checkAvailability(appContext);
        } catch (Throwable t) {
            out.put("arCoreAvailability", "error");
            out.put("arCoreInstallStatus", "error");
            out.put("arCoreError", "ARCore availability probe failed: " + t.getMessage());
            out.put("depthApiStatus", "unavailable");
            out.put("rawDepthApiStatus", "unavailable");
            out.put("depthApiActive", false);
            return null;
        }

        String arStatus;
        String installStatus;
        switch (availability) {
            case SUPPORTED_INSTALLED:
                arStatus = "supported";
                installStatus = "installed";
                break;
            case SUPPORTED_APK_TOO_OLD:
                arStatus = "requires_installation";
                installStatus = "update_required";
                break;
            case SUPPORTED_NOT_INSTALLED:
                arStatus = "requires_installation";
                installStatus = "not_installed";
                break;
            case UNSUPPORTED_DEVICE_NOT_CAPABLE:
                arStatus = "unsupported";
                installStatus = "unsupported";
                break;
            case UNKNOWN_CHECKING:
            case UNKNOWN_TIMED_OUT:
                arStatus = "unavailable";
                installStatus = "unknown";
                break;
            case UNKNOWN_ERROR:
            default:
                arStatus = "error";
                installStatus = "error";
                break;
        }

        out.put("arCoreAvailability", arStatus);
        out.put("arCoreInstallStatus", installStatus);
        // Never claim Depth API is active merely because ARCore is installed or supported.
        out.put("depthApiActive", false);

        if (availability == ArCoreApk.Availability.SUPPORTED_NOT_INSTALLED
            || availability == ArCoreApk.Availability.SUPPORTED_APK_TOO_OLD) {
            out.put("depthApiStatus", "requires_installation");
            out.put("rawDepthApiStatus", "requires_installation");
            return availability;
        }

        if (availability == ArCoreApk.Availability.UNKNOWN_CHECKING) {
            scheduleArCoreAvailabilityRetry();
        } else {
            cancelArCoreAvailabilityRetry();
            arCoreRetryCount = 0;
        }

        if (availability != ArCoreApk.Availability.SUPPORTED_INSTALLED) {
            String mapped = "unsupported".equals(arStatus) ? "unsupported" : "unavailable";
            out.put("depthApiStatus", mapped);
            out.put("rawDepthApiStatus", mapped);
            return availability;
        }

        // ARCore is installed; check CAMERA permission before instantiating a lightweight Session.
        boolean hasCameraPermission = ContextCompat.checkSelfPermission(
            appContext,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED;

        if (!hasCameraPermission) {
            out.put("depthApiStatus", "permission_denied");
            out.put("rawDepthApiStatus", "permission_denied");
            out.put("depthApiNote", "Grant CAMERA permission to probe ARCore Depth API support.");
            return availability;
        }

        // Instantiate a lightweight ARCore Session solely to query device Depth API support,
        // without calling resume() or opening the camera, then immediately close it.
        Session probeSession = null;
        try {
            probeSession = new Session(appContext);
            boolean autoDepth = probeSession.isDepthModeSupported(Config.DepthMode.AUTOMATIC);
            boolean rawDepth = probeSession.isDepthModeSupported(Config.DepthMode.RAW_DEPTH_ONLY);
            out.put("depthApiStatus", autoDepth ? "supported" : "unsupported");
            out.put("rawDepthApiStatus", rawDepth ? "supported" : "unsupported");
            out.put(
                "depthApiNote",
                autoDepth
                    ? "Device supports ARCore Depth API (AUTOMATIC). No AR session is currently active."
                    : "Device does not support ARCore Depth API (AUTOMATIC)."
            );
        } catch (UnavailableArcoreNotInstalledException | UnavailableApkTooOldException e) {
            out.put("depthApiStatus", "requires_installation");
            out.put("rawDepthApiStatus", "requires_installation");
        } catch (UnavailableDeviceNotCompatibleException | UnavailableSdkTooOldException e) {
            out.put("depthApiStatus", "unsupported");
            out.put("rawDepthApiStatus", "unsupported");
        } catch (SecurityException e) {
            out.put("depthApiStatus", "permission_denied");
            out.put("rawDepthApiStatus", "permission_denied");
        } catch (Throwable t) {
            out.put("depthApiStatus", "error");
            out.put("rawDepthApiStatus", "error");
            out.put("depthApiNote", "Depth API probe failed: " + t.getMessage());
        } finally {
            if (probeSession != null) {
                try {
                    probeSession.close();
                } catch (Throwable ignored) {
                    // Best-effort native cleanup
                }
            }
        }
        return availability;
    }

    // =====================================================================
    // B. CAMERA2 INTRINSICS & CHARACTERISTICS
    // =====================================================================

    public String getCameraIntrinsicsJson(String cameraIdOverride) {
        JSONObject out = new JSONObject();
        try {
            Object svc = appContext.getSystemService(Context.CAMERA_SERVICE);
            if (!(svc instanceof CameraManager)) {
                out.put("ok", false);
                out.put("status", "unsupported");
                out.put("error", "Camera2 CameraManager service is unavailable.");
                return out.toString();
            }

            CameraManager cm = (CameraManager) svc;
            String[] ids = cm.getCameraIdList();
            if (ids == null || ids.length == 0) {
                out.put("ok", false);
                out.put("status", "unsupported");
                out.put("error", "No Camera2 cameras reported on this device.");
                return out.toString();
            }

            String targetId = resolveTargetCameraId(cm, ids, cameraIdOverride);
            if (targetId == null) {
                out.put("ok", false);
                out.put("status", "unavailable");
                out.put("error", "Requested camera ID was not found.");
                return out.toString();
            }

            CameraCharacteristics chars = cm.getCameraCharacteristics(targetId);
            out.put("ok", true);
            out.put("status", "supported");
            out.put("cameraId", targetId);

            Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
            out.put("lensFacing", mapLensFacing(facing));

            Integer sensorOrientation = chars.get(CameraCharacteristics.SENSOR_ORIENTATION);
            out.put("sensorOrientationDeg", sensorOrientation != null ? sensorOrientation : JSONObject.NULL);

            out.put(
                "hardwareLevel",
                mapHardwareLevel(chars.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL))
            );

            // Focal lengths (mm)
            float[] focalLengths = chars.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
            JSONArray focalArr = floatArrayToJson(focalLengths);
            out.put("availableFocalLengthsMm", focalArr != null ? focalArr : new JSONArray());
            out.put(
                "focalLengthMm",
                (focalLengths != null && focalLengths.length > 0 && Float.isFinite(focalLengths[0]))
                    ? (double) focalLengths[0]
                    : JSONObject.NULL
            );

            // Apertures
            float[] apertures = chars.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES);
            JSONArray apertureArr = floatArrayToJson(apertures);
            out.put("availableApertures", apertureArr != null ? apertureArr : JSONObject.NULL);

            // Max digital zoom
            Float maxZoom = chars.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM);
            out.put(
                "maxDigitalZoom",
                (maxZoom != null && Float.isFinite(maxZoom)) ? (double) maxZoom : JSONObject.NULL
            );

            // Android 11+ zoom ratio range (optical + digital)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.util.Range<Float> zoomRange = chars.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
                if (zoomRange != null) {
                    JSONObject zr = new JSONObject();
                    zr.put("min", zoomRange.getLower());
                    zr.put("max", zoomRange.getUpper());
                    out.put("zoomRatioRange", zr);
                } else {
                    out.put("zoomRatioRange", JSONObject.NULL);
                }
            } else {
                out.put("zoomRatioRange", JSONObject.NULL);
            }

            // Sensor active array dimensions (pixels)
            Rect activeArray = chars.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE);
            if (activeArray != null) {
                JSONObject rect = new JSONObject();
                rect.put("left", activeArray.left);
                rect.put("top", activeArray.top);
                rect.put("right", activeArray.right);
                rect.put("bottom", activeArray.bottom);
                rect.put("width", activeArray.width());
                rect.put("height", activeArray.height());
                out.put("activeArraySize", rect);
            } else {
                out.put("activeArraySize", JSONObject.NULL);
            }

            // Sensor pixel array dimensions
            Size pixelArray = chars.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE);
            if (pixelArray != null) {
                JSONObject sz = new JSONObject();
                sz.put("width", pixelArray.getWidth());
                sz.put("height", pixelArray.getHeight());
                out.put("pixelArraySize", sz);
            } else {
                out.put("pixelArraySize", JSONObject.NULL);
            }

            // Physical sensor size (mm)
            SizeF physicalSize = chars.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
            if (physicalSize != null) {
                JSONObject phys = new JSONObject();
                phys.put("widthMm", physicalSize.getWidth());
                phys.put("heightMm", physicalSize.getHeight());
                out.put("physicalSizeMm", phys);
            } else {
                out.put("physicalSizeMm", JSONObject.NULL);
            }

            // Intrinsic calibration [fx, fy, cx, cy, s] — NEVER fabricated if absent
            float[] intrinsics = chars.get(CameraCharacteristics.LENS_INTRINSIC_CALIBRATION);
            if (intrinsics != null && intrinsics.length >= 5 && allFinite(intrinsics, 5)) {
                double fx = intrinsics[0];
                double fy = intrinsics[1];
                double cx = intrinsics[2];
                double cy = intrinsics[3];
                double s = intrinsics[4];

                out.put("intrinsicCalibrationStatus", "supported");
                out.put("intrinsicCalibration", floatArrayToJson(intrinsics));

                JSONArray matrix = new JSONArray();
                matrix.put(new JSONArray().put(fx).put(s).put(cx));
                matrix.put(new JSONArray().put(0.0).put(fy).put(cy));
                matrix.put(new JSONArray().put(0.0).put(0.0).put(1.0));
                out.put("intrinsicCalibrationMatrix", matrix);
            } else {
                out.put("intrinsicCalibrationStatus", "unavailable");
                out.put("intrinsicCalibration", JSONObject.NULL);
                out.put("intrinsicCalibrationMatrix", JSONObject.NULL);
            }

            // Lens distortion coefficients — NEVER fabricated if absent
            float[] distortion = null;
            String distortionSource = "unavailable";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                float[] modern = chars.get(CameraCharacteristics.LENS_DISTORTION);
                if (modern != null && modern.length > 0 && allFinite(modern, modern.length)) {
                    distortion = modern;
                    distortionSource = "LENS_DISTORTION";
                }
            }
            if (distortion == null) {
                @SuppressWarnings("deprecation")
                float[] legacy = chars.get(CameraCharacteristics.LENS_RADIAL_DISTORTION);
                if (legacy != null && legacy.length > 0 && allFinite(legacy, legacy.length)) {
                    distortion = legacy;
                    distortionSource = "LENS_RADIAL_DISTORTION";
                }
            }
            out.put("lensDistortionStatus", distortion != null ? "supported" : "unavailable");
            out.put("lensDistortionSource", distortionSource);
            out.put("lensDistortion", distortion != null ? floatArrayToJson(distortion) : JSONObject.NULL);

            out.put(
                "coordinateSystemNote",
                "Values are reported in raw Camera2 sensor active-array coordinates (pixels for intrinsics/arrays, mm for focal length and physical sensor size). Raw sensor intrinsics do NOT automatically match a cropped, rotated, zoomed, or resized WebView preview."
            );
        } catch (SecurityException e) {
            return errorJsonWithStatus("permission_denied", "Camera permission denied while querying Camera2 characteristics.");
        } catch (CameraAccessException e) {
            return errorJsonWithStatus("unavailable", "Camera2 access exception: " + e.getMessage());
        } catch (IllegalArgumentException e) {
            return errorJsonWithStatus("unavailable", "Invalid camera ID: " + e.getMessage());
        } catch (Throwable t) {
            return errorJsonWithStatus("error", "Camera2 intrinsics query failed: " + t.getMessage());
        }

        return out.toString();
    }

    private String resolveTargetCameraId(CameraManager cm, String[] ids, String override) {
        if (override != null && !override.trim().isEmpty()) {
            String trimmed = override.trim();
            for (String id : ids) {
                if (trimmed.equals(id)) return id;
            }
            return null;
        }
        for (String id : ids) {
            try {
                CameraCharacteristics chars = cm.getCameraCharacteristics(id);
                Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                    return id;
                }
            } catch (Exception ignored) {
                // Skip
            }
        }
        return ids[0];
    }

    // =====================================================================
    // C. SENSOR DISCOVERY & LIFECYCLE-SAFE STREAMING
    // =====================================================================

    public String getAvailableSensorsJson() {
        try {
            JSONObject out = new JSONObject();
            out.put("ok", true);
            out.put("status", sensorManager != null ? "supported" : "unavailable");
            out.put("coordinateSystem", COORDINATE_SYSTEM);
            out.put("sensors", buildAvailableSensorsObject());
            out.put("streaming", isStreaming());
            return out.toString();
        } catch (JSONException e) {
            return errorJson("Failed to serialize sensor metadata: " + e.getMessage());
        }
    }

    private JSONObject buildAvailableSensorsObject() throws JSONException {
        JSONObject sensors = new JSONObject();
        sensors.put("gyroscope", describeSensor(Sensor.TYPE_GYROSCOPE, "rad/s", false, "Angular velocity around device X, Y, Z axes (distinct from rotationVector)."));
        sensors.put("rotationVector", describeSensor(Sensor.TYPE_ROTATION_VECTOR, "unitless_quaternion", false, "Fused device orientation vector [x*sin(theta/2), y*sin(theta/2), z*sin(theta/2), cos(theta/2)?, headingAccuracyRad?]."));
        sensors.put("accelerometer", describeSensor(Sensor.TYPE_ACCELEROMETER, "m/s^2", true, "Raw acceleration INCLUDING gravity (~9.81 m/s^2 at rest)."));
        sensors.put("linearAcceleration", describeSensor(Sensor.TYPE_LINEAR_ACCELERATION, "m/s^2", false, "Gravity-removed linear acceleration (if exposed by device sensor fusion)."));
        return sensors;
    }

    private JSONObject describeSensor(int type, String units, boolean includesGravity, String note) throws JSONException {
        JSONObject obj = new JSONObject();
        Sensor s = sensorManager != null ? sensorManager.getDefaultSensor(type) : null;
        if (s == null) {
            obj.put("available", false);
            obj.put("status", sensorManager == null ? "unavailable" : "unsupported");
            obj.put("units", units);
            obj.put("includesGravity", includesGravity);
            obj.put("note", note);
            return obj;
        }
        obj.put("available", true);
        obj.put("status", "supported");
        obj.put("name", s.getName());
        obj.put("vendor", s.getVendor());
        obj.put("resolution", s.getResolution());
        obj.put("maximumRange", s.getMaximumRange());
        obj.put("minDelayUs", s.getMinDelay());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            obj.put("maxDelayUs", s.getMaxDelay());
        }
        obj.put("powerMa", s.getPower());
        obj.put("units", units);
        obj.put("includesGravity", includesGravity);
        obj.put("note", note);
        return obj;
    }

    public String startSensorStreamJson(String optionsJson) {
        if (sensorManager == null) {
            return errorJsonWithStatus("unavailable", "Android SensorManager is unavailable on this device.");
        }

        int requestedIntervalMs = DEFAULT_INTERVAL_MS;
        String[] requestedSensors = new String[] {
            "gyroscope",
            "rotationVector",
            "accelerometer",
            "linearAcceleration",
        };

        if (optionsJson != null && !optionsJson.trim().isEmpty()) {
            try {
                JSONObject opts = new JSONObject(optionsJson);
                if (opts.has("intervalMs")) {
                    requestedIntervalMs = opts.optInt("intervalMs", DEFAULT_INTERVAL_MS);
                }
                JSONArray arr = opts.optJSONArray("sensors");
                if (arr != null && arr.length() > 0) {
                    String[] parsed = new String[arr.length()];
                    for (int i = 0; i < arr.length(); i++) {
                        parsed[i] = arr.optString(i, "");
                    }
                    requestedSensors = parsed;
                }
            } catch (JSONException e) {
                return errorJsonWithStatus("error", "Invalid sensor stream options JSON.");
            }
        }

        // Clamp strictly to [10ms, 1000ms] (<= 100 Hz) to avoid HIGH_SAMPLING_RATE_SENSORS and WebView flooding.
        int clampedIntervalMs = Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, requestedIntervalMs));
        int samplingPeriodUs = clampedIntervalMs * 1000;

        synchronized (sensorLock) {
            // Stop any existing listeners first so duplicates can never be registered.
            stopSensorStreamLocked();

            sensorThread = new HandlerThread("JarvisQuantumSensors");
            sensorThread.start();
            sensorHandler = new Handler(sensorThread.getLooper());

            JSONArray registered = new JSONArray();
            JSONArray unavailable = new JSONArray();

            for (String key : requestedSensors) {
                if (key == null || key.isEmpty() || activeListeners.containsKey(key)) {
                    continue;
                }
                int androidType = mapSensorType(key);
                if (androidType == -1) {
                    unavailable.put(key);
                    continue;
                }
                Sensor sensor = sensorManager.getDefaultSensor(androidType);
                if (sensor == null) {
                    unavailable.put(key);
                    continue;
                }

                final String sensorKey = key;
                final String units = sensorUnitsForKey(key);
                final boolean includesGravity = "accelerometer".equals(key);

                SensorEventListener listener = new SensorEventListener() {
                    @Override
                    public void onSensorChanged(SensorEvent event) {
                        if (event == null || event.values == null) return;
                        long tsNs = event.timestamp;
                        long minSpacingNs = clampedIntervalMs * 1_000_000L;
                        synchronized (sensorLock) {
                            if (!streaming) return;
                            Long prev = lastDispatchNs.get(sensorKey);
                            if (prev != null && tsNs >= prev && (tsNs - prev) < minSpacingNs) {
                                return;
                            }
                            lastDispatchNs.put(sensorKey, tsNs);
                        }

                        JSONObject payload = new JSONObject();
                        try {
                            payload.put("sensor", sensorKey);
                            payload.put("timestampNs", tsNs);
                            payload.put("timestampNsExact", Long.toString(tsNs));
                            JSONArray vals = new JSONArray();
                            for (float v : event.values) {
                                vals.put(Float.isFinite(v) ? (double) v : JSONObject.NULL);
                            }
                            payload.put("values", vals);
                            payload.put("accuracy", event.accuracy);
                            payload.put("accuracyLabel", mapSensorAccuracy(event.accuracy));
                            payload.put("units", units);
                            payload.put("includesGravity", includesGravity);
                            payload.put("coordinateSystem", COORDINATE_SYSTEM);
                            payload.put("actualIntervalMs", clampedIntervalMs);
                            payload.put("samplingPeriodUs", samplingPeriodUs);
                            if (eventDispatcher != null) {
                                eventDispatcher.onSensorEvent(payload);
                            }
                        } catch (JSONException ignored) {
                            // Drop malformed frame safely
                        }
                    }

                    @Override
                    public void onAccuracyChanged(Sensor s, int accuracy) {
                        // Accuracy is carried on every emitted sensor reading payload.
                    }
                };

                boolean ok = sensorManager.registerListener(listener, sensor, samplingPeriodUs, sensorHandler);
                if (ok) {
                    activeListeners.put(sensorKey, listener);
                    registered.put(sensorKey);
                } else {
                    unavailable.put(sensorKey);
                }
            }

            if (registered.length() == 0) {
                stopSensorStreamLocked();
                return errorJsonWithStatus("unsupported", "None of the requested motion sensors are available.");
            }

            streaming = true;
            resumeIntended = true;
            lastStreamOptionsJson = optionsJson;
            activeIntervalMs = clampedIntervalMs;
            activeSamplingPeriodUs = samplingPeriodUs;

            JSONObject out = new JSONObject();
            try {
                out.put("ok", true);
                out.put("streaming", true);
                out.put("registeredSensors", registered);
                out.put("unavailableSensors", unavailable);
                out.put("actualIntervalMs", activeIntervalMs);
                out.put("samplingPeriodUs", activeSamplingPeriodUs);
                out.put("coordinateSystem", COORDINATE_SYSTEM);
            } catch (JSONException e) {
                return errorJson("Failed to serialize sensor stream status.");
            }
            return out.toString();
        }
    }

    public String stopSensorStreamJson() {
        synchronized (sensorLock) {
            resumeIntended = false;
            lastStreamOptionsJson = null;
            stopSensorStreamLocked();
        }
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("streaming", false);
        } catch (JSONException ignored) {
            return "{\"ok\":true,\"streaming\":false}";
        }
        return out.toString();
    }

    public void stopSensorStream() {
        synchronized (sensorLock) {
            resumeIntended = false;
            lastStreamOptionsJson = null;
            stopSensorStreamLocked();
        }
    }

    /**
     * Stops active sensor listeners during Activity.onPause() while preserving
     * intent to resume ONLY if a stream was genuinely active beforehand.
     *
     * @return true if an active stream was paused (so caller can notify JS).
     */
    public boolean pauseForLifecycle() {
        synchronized (sensorLock) {
            if (!streaming) {
                return false;
            }
            resumeIntended = true;
            stopSensorStreamLocked();
            return true;
        }
    }

    /**
     * Restarts sensor streaming on Activity.onResume() ONLY if a stream was active
     * before pause and has not been explicitly stopped or released.
     *
     * @return true if streaming successfully resumed (so caller can notify JS).
     */
    public boolean resumeAfterLifecycle() {
        String optsToRestore;
        synchronized (sensorLock) {
            if (released || !resumeIntended || streaming) {
                return false;
            }
            optsToRestore = lastStreamOptionsJson;
        }
        String resultJson = startSensorStreamJson(optsToRestore);
        try {
            JSONObject obj = new JSONObject(resultJson);
            return obj.optBoolean("streaming", false);
        } catch (JSONException ignored) {
            return false;
        }
    }

    public void release() {
        released = true;
        cancelArCoreAvailabilityRetry();
        stopSensorStream();
    }

    private void scheduleArCoreAvailabilityRetry() {
        if (released || statusDispatcher == null) return;
        synchronized (sensorLock) {
            if (arCoreRetryRunnable != null || arCoreRetryCount >= ARCORE_MAX_RETRIES) {
                return;
            }
            arCoreRetryCount += 1;
            final int attempt = arCoreRetryCount;
            arCoreRetryRunnable = () -> {
                synchronized (sensorLock) {
                    arCoreRetryRunnable = null;
                }
                if (released) return;
                ArCoreApk.Availability next;
                try {
                    next = ArCoreApk.getInstance().checkAvailability(appContext);
                } catch (Throwable ignored) {
                    return;
                }
                if (next == ArCoreApk.Availability.UNKNOWN_CHECKING) {
                    if (attempt < ARCORE_MAX_RETRIES) {
                        scheduleArCoreAvailabilityRetry();
                    }
                    return;
                }
                arCoreRetryCount = 0;
                try {
                    JSONObject caps = new JSONObject(getCapabilitiesJson());
                    caps.put("depthApiActive", false);
                    statusDispatcher.onStatusEvent(caps);
                } catch (JSONException ignored) {
                    // Best-effort status notification
                }
            };
            mainHandler.postDelayed(arCoreRetryRunnable, ARCORE_RETRY_DELAY_MS);
        }
    }

    private void cancelArCoreAvailabilityRetry() {
        synchronized (sensorLock) {
            if (arCoreRetryRunnable != null) {
                mainHandler.removeCallbacks(arCoreRetryRunnable);
                arCoreRetryRunnable = null;
            }
        }
    }

    public boolean isStreaming() {
        synchronized (sensorLock) {
            return streaming;
        }
    }

    private void stopSensorStreamLocked() {
        streaming = false;
        if (sensorManager != null) {
            for (SensorEventListener listener : activeListeners.values()) {
                try {
                    sensorManager.unregisterListener(listener);
                } catch (Throwable ignored) {
                    // Best-effort unregister
                }
            }
        }
        activeListeners.clear();
        lastDispatchNs.clear();
        if (sensorThread != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2) {
                    sensorThread.quitSafely();
                } else {
                    sensorThread.quit();
                }
            } catch (Throwable ignored) {
                // Best-effort stop
            }
            sensorThread = null;
        }
        sensorHandler = null;
    }

    // =====================================================================
    // MAPPING & JSON HELPERS
    // =====================================================================

    private static int mapSensorType(String key) {
        switch (key) {
            case "gyroscope":
                return Sensor.TYPE_GYROSCOPE;
            case "rotationVector":
                return Sensor.TYPE_ROTATION_VECTOR;
            case "accelerometer":
                return Sensor.TYPE_ACCELEROMETER;
            case "linearAcceleration":
                return Sensor.TYPE_LINEAR_ACCELERATION;
            default:
                return -1;
        }
    }

    private static String sensorUnitsForKey(String key) {
        switch (key) {
            case "gyroscope":
                return "rad/s";
            case "rotationVector":
                return "unitless_quaternion";
            case "accelerometer":
            case "linearAcceleration":
                return "m/s^2";
            default:
                return "unknown";
        }
    }

    private static String mapSensorAccuracy(int accuracy) {
        switch (accuracy) {
            case SensorManager.SENSOR_STATUS_UNRELIABLE:
                return "unreliable";
            case SensorManager.SENSOR_STATUS_ACCURACY_LOW:
                return "low";
            case SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM:
                return "medium";
            case SensorManager.SENSOR_STATUS_ACCURACY_HIGH:
                return "high";
            default:
                return "unknown";
        }
    }

    private static String mapLensFacing(Integer facing) {
        if (facing == null) return "unknown";
        if (facing == CameraCharacteristics.LENS_FACING_BACK) return "back";
        if (facing == CameraCharacteristics.LENS_FACING_FRONT) return "front";
        if (facing == CameraCharacteristics.LENS_FACING_EXTERNAL) return "external";
        return "unknown";
    }

    private static String mapHardwareLevel(Integer level) {
        if (level == null) return "unavailable";
        if (level == CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_LEGACY) return "legacy";
        if (level == CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_LIMITED) return "limited";
        if (level == CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_FULL) return "full";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
            && level == CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_3) {
            return "level_3";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            && level == CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_EXTERNAL) {
            return "external";
        }
        return "unavailable";
    }

    private static boolean allFinite(float[] arr, int count) {
        for (int i = 0; i < count; i++) {
            if (!Float.isFinite(arr[i])) return false;
        }
        return true;
    }

    private static JSONArray floatArrayToJson(float[] arr) throws JSONException {
        if (arr == null) return null;
        JSONArray out = new JSONArray();
        for (float v : arr) {
            out.put(Float.isFinite(v) ? (double) v : JSONObject.NULL);
        }
        return out;
    }

    private static String errorJson(String message) {
        return errorJsonWithStatus("error", message);
    }

    private static String errorJsonWithStatus(String status, String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            out.put("status", status);
            out.put("error", message != null ? message : "Unknown native hardware error");
        } catch (JSONException ignored) {
            return "{\"ok\":false,\"status\":\"error\",\"error\":\"Serialization failed\"}";
        }
        return out.toString();
    }
}

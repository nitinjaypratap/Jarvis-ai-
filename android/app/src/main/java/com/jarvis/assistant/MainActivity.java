package com.jarvis.assistant;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.provider.ContactsContract;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.telecom.TelecomManager;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;
    private ActivityResultLauncher<Intent> speechLauncher;
    private ActivityResultLauncher<Intent> contactPickerLauncher;
    private ActivityResultLauncher<Intent> modelPickerLauncher;
    private ActivityResultLauncher<Intent> mediaProjectionLauncher;
    private ActivityResultLauncher<Intent> screenClipProjectionLauncher;
    private ActivityResultLauncher<Intent> cameraCaptureLauncher;
    private ActivityResultLauncher<Intent> photoPickerLauncher;
    private ActivityResultLauncher<String[]> mediaPermissionsLauncher;
    private final java.util.concurrent.ExecutorService galleryExecutor =
        java.util.concurrent.Executors.newFixedThreadPool(3);
    private int pendingClipMaxSec = 60;
    private ActivityResultLauncher<String> recordAudioPermissionLauncher;
    private ActivityResultLauncher<String> contactsPermissionLauncher;
    private ActivityResultLauncher<String> callPhonePermissionLauncher;
    private ActivityResultLauncher<String> notificationsPermissionLauncher;
    private SpeechRecognizer draftSpeechRecognizer;
    private String activeSpeechMode = "message";
    private boolean pendingContactPickerAfterPermission = false;
    private boolean pendingMicPermissionOnly = false;
    private String pendingCallNumberAfterPermission = null;
    private volatile boolean arenaActive = false;
    private OnBackPressedCallback arenaBackCallback;

    private MediaPlayer alarmPlayer;
    private final Handler alarmHandler = new Handler(Looper.getMainLooper());
    private final Runnable stopAlarmRunnable = this::stopAlarmInternal;
    private SettingsRepository settingsRepository;
    private GeminiService geminiService;
    private JarvisQuantumHardware quantumHardware;
    private final MicrophoneStateManager micManager = new MicrophoneStateManager();
    private final ScreenCoachState.Listener screenCoachListener = snapshot -> {
        JSONObject payload = buildScreenCoachPayload(snapshot);
        dispatchLocalLlmEvent("jarvis-screen-coach-event", payload);
    };

    private static final Map<String, String[]> KNOWN_APP_PACKAGES = new HashMap<>();

    static {
        KNOWN_APP_PACKAGES.put("whatsapp", new String[] { "com.whatsapp", "com.whatsapp.w4b" });
        KNOWN_APP_PACKAGES.put("free fire", new String[] { "com.dts.freefireth", "com.dts.freefiremax" });
        KNOWN_APP_PACKAGES.put("freefire", new String[] { "com.dts.freefireth", "com.dts.freefiremax" });
        KNOWN_APP_PACKAGES.put("free fire max", new String[] { "com.dts.freefiremax", "com.dts.freefireth" });
        KNOWN_APP_PACKAGES.put("bgmi", new String[] { "com.pubg.imobile" });
        KNOWN_APP_PACKAGES.put("pubg", new String[] { "com.pubg.imobile", "com.tencent.ig" });
        KNOWN_APP_PACKAGES.put("instagram", new String[] { "com.instagram.android" });
        KNOWN_APP_PACKAGES.put("youtube", new String[] { "com.google.android.youtube" });
        KNOWN_APP_PACKAGES.put("gmail", new String[] { "com.google.android.gm" });
        KNOWN_APP_PACKAGES.put("telegram", new String[] { "org.telegram.messenger", "org.telegram.messenger.web" });
        KNOWN_APP_PACKAGES.put("chrome", new String[] { "com.android.chrome" });
        KNOWN_APP_PACKAGES.put("google", new String[] { "com.google.android.googlequicksearchbox" });
        KNOWN_APP_PACKAGES.put("maps", new String[] { "com.google.android.apps.maps" });
        KNOWN_APP_PACKAGES.put("play store", new String[] { "com.android.vending" });
        KNOWN_APP_PACKAGES.put("facebook", new String[] { "com.facebook.katana", "com.facebook.lite" });
        KNOWN_APP_PACKAGES.put("snapchat", new String[] { "com.snapchat.android" });
        KNOWN_APP_PACKAGES.put("spotify", new String[] { "com.spotify.music" });
        KNOWN_APP_PACKAGES.put("phonepe", new String[] { "com.phonepe.app" });
        KNOWN_APP_PACKAGES.put("paytm", new String[] { "net.one97.paytm" });
        KNOWN_APP_PACKAGES.put("gpay", new String[] { "com.google.android.apps.nbu.paisa.user" });
        KNOWN_APP_PACKAGES.put("google pay", new String[] { "com.google.android.apps.nbu.paisa.user" });
        KNOWN_APP_PACKAGES.put("flipkart", new String[] { "com.flipkart.android" });
        KNOWN_APP_PACKAGES.put("amazon", new String[] { "in.amazon.mShop.android.shopping", "com.amazon.mShop.android.shopping" });
        KNOWN_APP_PACKAGES.put("github", new String[] { "com.github.android" });
        KNOWN_APP_PACKAGES.put("outlook", new String[] { "com.microsoft.office.outlook" });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        speechLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                micManager.onSpeechRecognitionFinished();
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                    if (matches != null && !matches.isEmpty() && matches.get(0) != null && !matches.get(0).trim().isEmpty()) {
                        dispatchSpeechEvent(matches.get(0).trim(), null);
                    } else {
                        dispatchSpeechEvent(null, "no-speech");
                    }
                } else {
                    dispatchSpeechEvent(null, "aborted");
                }
            }
        );

        contactPickerLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null && result.getData().getData() != null) {
                    Uri contactUri = result.getData().getData();
                    JSONObject profile = resolveContactProfileFromUri(contactUri);
                    if (profile != null && !profile.optString("phone").isEmpty()) {
                        dispatchContactPickedEvent(profile, null);
                    } else {
                        dispatchContactPickedEvent(null, "no-number");
                    }
                } else {
                    dispatchContactPickedEvent(null, "cancelled");
                }
            }
        );

        modelPickerLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null && result.getData().getData() != null) {
                    Uri modelUri = result.getData().getData();
                    try {
                        final int takeFlags = result.getData().getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
                        if (takeFlags != 0) {
                            getContentResolver().takePersistableUriPermission(modelUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        }
                    } catch (Exception ignored) {
                        // Non-persistable providers still work via immediate streaming copy in LocalLlmManager
                    }
                    String pickedName = resolveUriDisplayName(modelUri);
                    long pickedSize = resolveUriFileSize(modelUri);
                    dispatchLocalLlmPickedEvent(modelUri.toString(), pickedName, pickedSize, null);
                    LocalLlmManager.getInstance(this).loadModel(modelUri.toString(), pickedName);
                } else {
                    dispatchLocalLlmPickedEvent(null, null, 0L, "cancelled");
                }
            }
        );

        recordAudioPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                if (pendingMicPermissionOnly) {
                    pendingMicPermissionOnly = false;
                    dispatchLocalLlmEvent(
                        "jarvis-screen-coach-event",
                        buildScreenCoachPayload(ScreenCoachState.getInstance().getSnapshot())
                    );
                    return;
                }
                if (Boolean.TRUE.equals(granted)) {
                    startSpeechRecognizerInternal(activeSpeechMode);
                } else {
                    dispatchModeSpeechEvent(activeSpeechMode, null, true, "permission-denied");
                }
            }
        );

        contactsPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                if (Boolean.TRUE.equals(granted)) {
                    if (pendingContactPickerAfterPermission) {
                        pendingContactPickerAfterPermission = false;
                        launchContactPickerInternal();
                    } else {
                        dispatchContactsPermissionEvent(true);
                    }
                } else {
                    pendingContactPickerAfterPermission = false;
                    dispatchContactsPermissionEvent(false);
                }
            }
        );

        callPhonePermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                String number = pendingCallNumberAfterPermission;
                pendingCallNumberAfterPermission = null;
                if (number == null || number.isEmpty()) return;
                Uri telUri = Uri.parse("tel:" + number);
                try {
                    if (Boolean.TRUE.equals(granted)) {
                        Intent callIntent = new Intent(Intent.ACTION_CALL, telUri);
                        callIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(callIntent);
                    } else {
                        Intent dialIntent = new Intent(Intent.ACTION_DIAL, telUri);
                        dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(dialIntent);
                    }
                } catch (Exception ignored) {
                    // Ignore activity launch failure
                }
            }
        );

        notificationsPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                dispatchLocalLlmEvent(
                    "jarvis-screen-coach-event",
                    buildScreenCoachPayload(ScreenCoachState.getInstance().getSnapshot())
                );
            }
        );

        mediaProjectionLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    try {
                        Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                        svcIntent.setAction(ScreenCoachService.ACTION_START);
                        svcIntent.putExtra(ScreenCoachService.EXTRA_RESULT_CODE, result.getResultCode());
                        svcIntent.putExtra(ScreenCoachService.EXTRA_RESULT_DATA, result.getData());
                        ContextCompat.startForegroundService(MainActivity.this, svcIntent);
                    } catch (Throwable t) {
                        ScreenCoachState.getInstance().setLastError(
                            "Could not start Screen Coach service: " + (t.getMessage() != null ? t.getMessage() : "unknown")
                        );
                    }
                } else {
                    ScreenCoachState.getInstance().setLastError("Screen capture permission denied.");
                }
            }
        );

        screenClipProjectionLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    try {
                        Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                        svcIntent.setAction(ScreenCoachService.ACTION_START_CLIP);
                        svcIntent.putExtra(ScreenCoachService.EXTRA_RESULT_CODE, result.getResultCode());
                        svcIntent.putExtra(ScreenCoachService.EXTRA_RESULT_DATA, result.getData());
                        svcIntent.putExtra(ScreenCoachService.EXTRA_CLIP_MAX_SEC, pendingClipMaxSec);
                        ContextCompat.startForegroundService(MainActivity.this, svcIntent);
                    } catch (Throwable t) {
                        JSONObject errPayload = new JSONObject();
                        try {
                            errPayload.put("error", "Could not start Screen Clip: " + t.getMessage());
                        } catch (Exception ignored) {}
                        dispatchLocalLlmEvent("jarvis-screen-clip-captured", errPayload);
                    }
                } else {
                    JSONObject errPayload = new JSONObject();
                    try {
                        errPayload.put("error", "Screen capture permission denied.");
                    } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-screen-clip-captured", errPayload);
                }
            }
        );

        cameraCaptureLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                    return;
                }
                Intent data = result.getData();
                JSONObject payload = new JSONObject();
                try {
                    String mode = data.getStringExtra(CameraCaptureActivity.EXTRA_MODE);
                    payload.put("mode", mode != null ? mode : "photo");
                    String err = data.getStringExtra(CameraCaptureActivity.EXTRA_ERROR);
                    if (err != null && !err.isEmpty()) {
                        payload.put("error", err);
                    }
                    String b64 = data.getStringExtra(CameraCaptureActivity.EXTRA_BASE64);
                    if (b64 != null && !b64.isEmpty()) {
                        payload.put("base64Data", b64);
                    }
                    String poster = data.getStringExtra(CameraCaptureActivity.EXTRA_POSTER_BASE64);
                    if (poster != null && !poster.isEmpty()) {
                        payload.put("posterBase64", poster);
                    }
                    String videoPath = data.getStringExtra(CameraCaptureActivity.EXTRA_VIDEO_PATH);
                    if (videoPath != null && !videoPath.isEmpty()) {
                        payload.put("videoUri", "https://localhost/_capacitor_file_" + videoPath);
                    }
                    String mime = data.getStringExtra(CameraCaptureActivity.EXTRA_MIME_TYPE);
                    if (mime != null) payload.put("mimeType", mime);
                    int dur = data.getIntExtra(CameraCaptureActivity.EXTRA_DURATION_SEC, 0);
                    if (dur > 0) payload.put("durationSec", dur);
                } catch (Exception ignored) {}
                dispatchLocalLlmEvent("jarvis-camera-captured", payload);
            }
        );

        photoPickerLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                    JSONObject cancelled = new JSONObject();
                    try {
                        cancelled.put("ok", false);
                        cancelled.put("cancelled", true);
                        cancelled.put("items", new JSONArray());
                    } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-gallery-picked", cancelled);
                    return;
                }
                final Intent pickedData = result.getData();
                galleryExecutor.execute(() -> {
                    JSONObject payload = GalleryBridgeHelper.extractPickedMediaJson(MainActivity.this, pickedData);
                    dispatchLocalLlmEvent("jarvis-gallery-picked", payload);
                });
            }
        );

        mediaPermissionsLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            ignored -> {
                JSONObject status = GalleryBridgeHelper.getPermissionStatusJson(MainActivity.this);
                dispatchLocalLlmEvent("jarvis-gallery-permission", status);
            }
        );

        super.onCreate(savedInstanceState);

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.WHITE);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(
            getWindow(),
            getWindow().getDecorView()
        );
        controller.setAppearanceLightStatusBars(true);
        controller.setAppearanceLightNavigationBars(true);

        settingsRepository = SettingsRepository.getInstance(this);
        geminiService = new GeminiService(this);
        quantumHardware = new JarvisQuantumHardware(
            this,
            payload -> dispatchLocalLlmEvent("jarvis-quantum-sensor", payload),
            capsPayload -> dispatchLocalLlmEvent("jarvis-quantum-capabilities", capsPayload)
        );
        micManager.registerWebMicReleaser(() -> dispatchSimpleEvent("jarvis-release-web-mic"));
        ScreenCoachService.attachMicManager(micManager);
        LiveScreenAgentService.attachMicManager(micManager);
        ScreenCoachService.setScreenClipListener((videoPath, posterBase64, durationSec, error) -> {
            JSONObject payload = new JSONObject();
            try {
                if (error != null && !error.isEmpty()) {
                    payload.put("error", error);
                }
                if (videoPath != null && !videoPath.isEmpty()) {
                    payload.put("videoUri", "https://localhost/_capacitor_file_" + videoPath);
                }
                if (posterBase64 != null && !posterBase64.isEmpty()) {
                    payload.put("posterBase64", posterBase64);
                }
                payload.put("durationSec", durationSec);
                payload.put("mimeType", "video/mp4");
            } catch (Exception ignored) {}
            dispatchLocalLlmEvent("jarvis-screen-clip-captured", payload);
        });
        ScreenCoachState.getInstance().setOverlayDurationSec(settingsRepository.getScreenCoachOverlayDurationSec());
        ScreenCoachState.getInstance().setPrivacyPaused(settingsRepository.isScreenCoachPrivacyPaused());
        ScreenCoachState.getInstance().setControlMode(settingsRepository.getScreenCoachControlMode());
        ScreenCoachState.getInstance().addListener(screenCoachListener);

        textToSpeech = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int res = textToSpeech.setLanguage(new Locale("en", "IN"));
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    textToSpeech.setLanguage(Locale.US);
                }
                textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        micManager.onTtsStarted();
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        micManager.onTtsFinished();
                    }

                    @Override
                    public void onError(String utteranceId) {
                        micManager.onTtsFinished();
                    }
                });
                ttsReady = true;
            }
        });

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.getSettings().setUseWideViewPort(false);
            webView.getSettings().setLoadWithOverviewMode(false);
            webView.addJavascriptInterface(new JarvisNativeBridge(), "JarvisNative");
        }

        JarvisNotificationListenerService.setCallback(notificationJson -> {
            if (getBridge() == null || getBridge().getWebView() == null || notificationJson == null) return;
            final String script = "window.dispatchEvent(new CustomEvent('jarvis-whatsapp-notification', { detail: " + notificationJson.toString() + " }));";
            runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
        });

        JarvisNotificationListenerService.setCallCallback(callJson -> {
            if (getBridge() == null || getBridge().getWebView() == null || callJson == null) return;
            final String script = "window.dispatchEvent(new CustomEvent('jarvis-incoming-call', { detail: " + callJson.toString() + " }));";
            runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
        });

        JarvisAccessibilityService.setWhatsAppSendListener(resultJson -> {
            if (getBridge() == null || getBridge().getWebView() == null || resultJson == null) return;
            final String script = "window.dispatchEvent(new CustomEvent('jarvis-whatsapp-send-result', { detail: " + resultJson.toString() + " }));";
            runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
        });

        JarvisAccessibilityService.setWhatsAppNavListener(navJson -> {
            if (getBridge() == null || getBridge().getWebView() == null || navJson == null) return;
            final String script = "window.dispatchEvent(new CustomEvent('jarvis-whatsapp-nav-result', { detail: " + navJson.toString() + " }));";
            runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
        });

        JarvisAlarmScheduler.setGreetingDueListener(eventJson -> {
            if (getBridge() == null || getBridge().getWebView() == null || eventJson == null) return;
            final String script = "window.dispatchEvent(new CustomEvent('jarvis-friend-mode-greeting-due', { detail: " + eventJson.toString() + " }));";
            runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
        });

        LocalLlmManager.getInstance(this).setStatusListener(this::dispatchLocalLlmStatusEvent);

        arenaBackCallback = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() {
                if (arenaActive) {
                    arenaActive = false;
                    setEnabled(false);
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('jarvis-android-back'));",
                            null
                        );
                    }
                }
            }
        };
        getOnBackPressedDispatcher().addCallback(this, arenaBackCallback);
    }

    private String resolveUriDisplayName(Uri uri) {
        if (uri == null) return "";
        try (Cursor cursor = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null) return name.trim();
                }
            }
        } catch (Exception ignored) {
            // Fallback to URI last segment
        }
        String segment = uri.getLastPathSegment();
        return segment != null ? segment : "model.bin";
    }

    private long resolveUriFileSize(Uri uri) {
        if (uri == null) return 0L;
        try (Cursor cursor = getContentResolver().query(uri, new String[] { OpenableColumns.SIZE }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (idx >= 0 && !cursor.isNull(idx)) {
                    return cursor.getLong(idx);
                }
            }
        } catch (Exception ignored) {
            // Ignore size query error
        }
        return 0L;
    }

    private void dispatchLocalLlmPickedEvent(String uri, String name, long sizeBytes, String error) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        JSONObject payload = new JSONObject();
        try {
            payload.put("uri", uri != null ? uri : "");
            payload.put("name", name != null ? name : "");
            payload.put("sizeBytes", sizeBytes);
            if (error != null) payload.put("error", error);
        } catch (Exception ignored) {}
        final String script = "window.dispatchEvent(new CustomEvent('jarvis-local-llm-picked', { detail: " + payload.toString() + " }));";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
    }

    private void dispatchLocalLlmStatusEvent(JSONObject statusJson) {
        if (getBridge() == null || getBridge().getWebView() == null || statusJson == null) return;
        final String script = "window.dispatchEvent(new CustomEvent('jarvis-local-llm-status', { detail: " + statusJson.toString() + " }));";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
    }

    private void dispatchLocalLlmEvent(String eventName, JSONObject payload) {
        if (eventName == null || payload == null) return;
        final String script = "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: " + payload.toString() + " }));";
        runOnUiThread(() -> {
            Bridge bridge = getBridge();
            WebView webView = bridge != null ? bridge.getWebView() : null;
            if (webView != null) {
                webView.evaluateJavascript(script, null);
            }
        });
    }

    private void dispatchSimpleEvent(String eventName) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String script = "window.dispatchEvent(new CustomEvent('" + eventName + "'));";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
    }

    private void dispatchSpeechEvent(String text, String error) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String jsText = text != null ? JSONObject.quote(text) : "null";
        final String jsError = error != null ? JSONObject.quote(error) : "null";
        final String script = "window.dispatchEvent(new CustomEvent('jarvis-native-speech', { detail: { text: " + jsText + ", error: " + jsError + " } }));";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
    }

    private void dispatchModeSpeechEvent(String mode, String text, boolean isFinal, String error) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String eventName = "contact".equals(mode) ? "jarvis-contact-speech" : "jarvis-draft-speech";
        final String jsText = text != null ? JSONObject.quote(text) : "null";
        final String jsError = error != null ? JSONObject.quote(error) : "null";
        final String script = "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: { text: " + jsText + ", isFinal: " + isFinal + ", error: " + jsError + " } }));";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
    }

    private void dispatchContactPickedEvent(JSONObject profileJson, String error) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        JSONObject payload = profileJson != null ? profileJson : new JSONObject();
        try {
            if (error != null) {
                payload.put("error", error);
            }
        } catch (Exception ignored) {
            // Ignore JSON error
        }
        final String script = "window.dispatchEvent(new CustomEvent('jarvis-contact-picked', { detail: " + payload.toString() + " }));";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
    }

    private void dispatchContactsPermissionEvent(boolean granted) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String script = "window.dispatchEvent(new CustomEvent('jarvis-contacts-permission', { detail: { granted: " + granted + " } }));";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
    }

    private void launchContactPickerInternal() {
        runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                contactPickerLauncher.launch(intent);
            } catch (Exception e) {
                dispatchContactPickedEvent(null, "not-available");
            }
        });
    }

    private String resolvePhoneLabel(int type, String customLabel) {
        try {
            CharSequence label = ContactsContract.CommonDataKinds.Phone.getTypeLabel(getResources(), type, customLabel);
            if (label != null) {
                String clean = label.toString().trim();
                if (!clean.isEmpty()) return clean;
            }
        } catch (Exception ignored) {
            // Fallback below
        }
        return "Mobile";
    }

    private String lookupPrimaryEmail(String contactId) {
        if (contactId == null || contactId.isEmpty()) return "";
        try (Cursor emailCursor = getContentResolver().query(
            ContactsContract.CommonDataKinds.Email.CONTENT_URI,
            new String[] { ContactsContract.CommonDataKinds.Email.ADDRESS },
            ContactsContract.CommonDataKinds.Email.CONTACT_ID + " = ?",
            new String[] { contactId },
            null
        )) {
            if (emailCursor != null && emailCursor.moveToFirst()) {
                int idx = emailCursor.getColumnIndex(ContactsContract.CommonDataKinds.Email.ADDRESS);
                if (idx >= 0) {
                    String addr = emailCursor.getString(idx);
                    return addr != null ? addr.trim() : "";
                }
            }
        } catch (Exception ignored) {
            // Ignore email query issues
        }
        return "";
    }

    private JSONArray lookupAllPhonesForContact(String contactId, String fallbackNumber, String fallbackLabel) {
        JSONArray phonesArr = new JSONArray();
        Set<String> seenNumbers = new LinkedHashSet<>();
        if (fallbackNumber != null && !fallbackNumber.isEmpty()) {
            try {
                JSONObject first = new JSONObject();
                first.put("number", fallbackNumber);
                first.put("label", (fallbackLabel != null && !fallbackLabel.isEmpty()) ? fallbackLabel : "Mobile");
                phonesArr.put(first);
                seenNumbers.add(fallbackNumber);
            } catch (Exception ignored) {
                // Ignore
            }
        }
        if (contactId == null || contactId.isEmpty()) return phonesArr;
        try (Cursor phoneCursor = getContentResolver().query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            new String[] {
                ContactsContract.CommonDataKinds.Phone.NUMBER,
                ContactsContract.CommonDataKinds.Phone.TYPE,
                ContactsContract.CommonDataKinds.Phone.LABEL
            },
            ContactsContract.CommonDataKinds.Phone.CONTACT_ID + " = ?",
            new String[] { contactId },
            null
        )) {
            if (phoneCursor != null) {
                int numIdx = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                int typeIdx = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE);
                int labelIdx = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL);
                while (phoneCursor.moveToNext()) {
                    String raw = numIdx >= 0 ? phoneCursor.getString(numIdx) : "";
                    String formatted = normalizePhoneInternational(raw);
                    if (formatted.isEmpty() || seenNumbers.contains(formatted)) continue;
                    seenNumbers.add(formatted);
                    int type = typeIdx >= 0 ? phoneCursor.getInt(typeIdx) : ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE;
                    String customLabel = labelIdx >= 0 ? phoneCursor.getString(labelIdx) : null;
                    JSONObject entry = new JSONObject();
                    entry.put("number", formatted);
                    entry.put("label", resolvePhoneLabel(type, customLabel));
                    phonesArr.put(entry);
                }
            }
        } catch (Exception ignored) {
            // Return gathered phones
        }
        return phonesArr;
    }

    private JSONObject resolveContactProfileFromUri(Uri contactUri) {
        if (contactUri == null) return null;
        try (Cursor cursor = getContentResolver().query(contactUri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int contactIdIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID);
                int fallbackIdIdx = cursor.getColumnIndex(ContactsContract.Contacts._ID);
                int typeIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE);
                int labelIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL);
                int photoIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI);

                String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                String contactId = contactIdIdx >= 0
                    ? cursor.getString(contactIdIdx)
                    : (fallbackIdIdx >= 0 ? cursor.getString(fallbackIdIdx) : "");
                String primaryLabel = typeIdx >= 0
                    ? resolvePhoneLabel(cursor.getInt(typeIdx), labelIdx >= 0 ? cursor.getString(labelIdx) : null)
                    : "Mobile";
                String photoUri = photoIdx >= 0 ? cursor.getString(photoIdx) : "";

                String formatted = numIdx >= 0 ? normalizePhoneInternational(cursor.getString(numIdx)) : "";
                JSONArray phonesArr = lookupAllPhonesForContact(contactId, formatted, primaryLabel);
                if (formatted.isEmpty() && phonesArr.length() > 0) {
                    JSONObject first = phonesArr.optJSONObject(0);
                    if (first != null) {
                        formatted = first.optString("number");
                        primaryLabel = first.optString("label", primaryLabel);
                    }
                }
                if (!formatted.isEmpty()) {
                    JSONObject out = new JSONObject();
                    out.put("phone", formatted);
                    out.put("name", name != null ? name.trim() : "");
                    out.put("label", primaryLabel);
                    out.put("phones", phonesArr);
                    String email = lookupPrimaryEmail(contactId);
                    if (!email.isEmpty()) out.put("email", email);
                    if (photoUri != null && !photoUri.isEmpty()) out.put("photoUri", photoUri);
                    return out;
                }
            }
        } catch (Exception ignored) {
            // Ignore URI query error
        }
        return null;
    }

    private static String normalizePhoneInternational(String rawPhone) {
        if (rawPhone == null) return "";
        String trimmed = rawPhone.trim();
        if (trimmed.isEmpty()) return "";
        boolean hasPlus = trimmed.startsWith("+");
        String digits = trimmed.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) return "";
        if (hasPlus) return "+" + digits;
        if (digits.startsWith("00") && digits.length() > 4) {
            return "+" + digits.substring(2);
        }
        if (digits.length() == 11 && digits.startsWith("0")) {
            digits = digits.substring(1);
        }
        if (digits.length() == 10 || (digits.length() == 12 && digits.startsWith("91"))) {
            return digits.length() == 10 ? "+91" + digits : "+" + digits;
        }
        return "+" + digits;
    }

    private void startSpeechRecognizerInternal(String mode) {
        final String targetMode = "contact".equals(mode) ? "contact" : "message";
        micManager.prepareForSpeechRecognition(() -> runOnUiThread(() -> {
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                micManager.onSpeechRecognitionFinished();
                dispatchModeSpeechEvent(targetMode, null, true, "not-available");
                return;
            }
            if (draftSpeechRecognizer != null) {
                try {
                    draftSpeechRecognizer.destroy();
                } catch (Exception ignored) {
                    // Ignore destroy errors
                }
                draftSpeechRecognizer = null;
            }
            draftSpeechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            micManager.attachSpeechRecognizer(draftSpeechRecognizer);
            draftSpeechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int eventType, Bundle params) {}

                @Override
                public void onError(int error) {
                    micManager.onSpeechRecognitionFinished();
                    draftSpeechRecognizer = null;
                    dispatchModeSpeechEvent(targetMode, null, true, "speech-error-" + error);
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    ArrayList<String> matches = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                        dispatchModeSpeechEvent(targetMode, matches.get(0).trim(), false, null);
                    }
                }

                @Override
                public void onResults(Bundle results) {
                    micManager.onSpeechRecognitionFinished();
                    draftSpeechRecognizer = null;
                    ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                        dispatchModeSpeechEvent(targetMode, matches.get(0).trim(), true, null);
                    } else {
                        dispatchModeSpeechEvent(targetMode, null, true, "no-speech");
                    }
                }
            });

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            draftSpeechRecognizer.startListening(intent);
        }));
    }

    private void stopDraftSpeechInternal() {
        runOnUiThread(() -> {
            if (draftSpeechRecognizer != null) {
                try {
                    draftSpeechRecognizer.stopListening();
                } catch (Exception ignored) {
                    // Ignore stop errors
                }
            }
            draftSpeechRecognizer = null;
            micManager.onSpeechRecognitionFinished();
        });
    }

    private static String normalize(String input) {
        return input == null ? "" : input.toLowerCase(Locale.US).replaceAll("[^a-z0-9]", "");
    }

    private void startAlarmInternal() {
        stopAlarmInternal();
        try {
            Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (alarmUri == null) {
                alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            }
            if (alarmUri == null) {
                alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }
            if (alarmUri == null) return;

            MediaPlayer player = new MediaPlayer();
            player.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            player.setDataSource(getApplicationContext(), alarmUri);
            player.setLooping(true);
            player.prepare();
            player.start();
            alarmPlayer = player;
            alarmHandler.postDelayed(stopAlarmRunnable, 65000L);
        } catch (Exception ignored) {
            stopAlarmInternal();
        }
    }

    private void stopAlarmInternal() {
        alarmHandler.removeCallbacks(stopAlarmRunnable);
        try {
            stopService(new Intent(this, JarvisAlarmService.class));
        } catch (Exception ignored) {
            // Ignore service stop state
        }
        if (alarmPlayer != null) {
            try {
                if (alarmPlayer.isPlaying()) {
                    alarmPlayer.stop();
                }
            } catch (Exception ignored) {
                // Ignore stop state
            }
            try {
                alarmPlayer.release();
            } catch (Exception ignored) {
                // Ignore release state
            }
            alarmPlayer = null;
        }
    }

    @Override
    public void onPause() {
        if (quantumHardware != null && quantumHardware.pauseForLifecycle()) {
            try {
                JSONObject state = new JSONObject();
                state.put("streaming", false);
                state.put("reason", "paused");
                dispatchLocalLlmEvent("jarvis-quantum-sensor-state", state);
            } catch (Exception ignored) {
                // Best-effort lifecycle notification
            }
        }
        micManager.releaseAll();
        draftSpeechRecognizer = null;
        if (textToSpeech != null) {
            try {
                textToSpeech.stop();
            } catch (Exception ignored) {
                // Ignore stop errors
            }
        }
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (quantumHardware != null && quantumHardware.resumeAfterLifecycle()) {
            try {
                JSONObject state = new JSONObject();
                state.put("streaming", true);
                state.put("reason", "resumed");
                dispatchLocalLlmEvent("jarvis-quantum-sensor-state", state);
            } catch (Exception ignored) {
                // Best-effort lifecycle notification
            }
        }
    }

    @Override
    public void onDestroy() {
        galleryExecutor.shutdownNow();
        GalleryBridgeHelper.clearThumbnailCache();
        if (quantumHardware != null) {
            quantumHardware.release();
            quantumHardware = null;
        }
        JarvisNotificationListenerService.setCallback(null);
        JarvisNotificationListenerService.setCallCallback(null);
        JarvisAlarmScheduler.setGreetingDueListener(null);
        ScreenCoachService.setScreenClipListener(null);
        ScreenCoachState.getInstance().removeListener(screenCoachListener);
        micManager.releaseAll();
        stopAlarmInternal();
        if (draftSpeechRecognizer != null) {
            try {
                draftSpeechRecognizer.destroy();
            } catch (Exception ignored) {
                // Ignore destroy state
            }
            draftSpeechRecognizer = null;
        }
        if (textToSpeech != null) {
            textToSpeech.stop();
            textToSpeech.shutdown();
            textToSpeech = null;
        }
        super.onDestroy();
    }

    public class JarvisNativeBridge {

        @JavascriptInterface
        public boolean isNativeAndroid() {
            return true;
        }

        @JavascriptInterface
        public void setArenaActive(boolean active) {
            arenaActive = active;
            runOnUiThread(() -> {
                if (arenaBackCallback != null) {
                    arenaBackCallback.setEnabled(active);
                }
            });
        }

        @JavascriptInterface
        public boolean startAlarmSound() {
            runOnUiThread(MainActivity.this::startAlarmInternal);
            return true;
        }

        @JavascriptInterface
        public void stopAlarmSound() {
            runOnUiThread(MainActivity.this::stopAlarmInternal);
        }

        @JavascriptInterface
        public boolean scheduleNativeAlarm(String id, String label, int hour, int minute, String daysLabel) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED
                && notificationsPermissionLauncher != null) {
                runOnUiThread(() -> notificationsPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS));
            }
            return JarvisAlarmScheduler.scheduleAlarm(getApplicationContext(), id, label, hour, minute, daysLabel);
        }

        @JavascriptInterface
        public void cancelNativeAlarm(String id) {
            JarvisAlarmScheduler.cancelAlarm(getApplicationContext(), id);
        }

        @JavascriptInterface
        public boolean canScheduleExactAlarms() {
            return JarvisAlarmScheduler.canScheduleExact(getApplicationContext());
        }

        @JavascriptInterface
        public boolean openExactAlarmSettings() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                return true;
            }
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean isDeviceLocked() {
            try {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                return km != null && km.isKeyguardLocked();
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void saveFriendModeState(String json) {
            JarvisAlarmScheduler.saveFriendModeState(getApplicationContext(), json);
        }

        @JavascriptInterface
        public String loadFriendModeState() {
            return JarvisAlarmScheduler.loadFriendModeState(getApplicationContext());
        }

        @JavascriptInterface
        public void saveFriendModeGreetings(String json) {
            JarvisAlarmScheduler.saveFriendModeGreetings(getApplicationContext(), json);
        }

        @JavascriptInterface
        public String loadFriendModeGreetings() {
            return JarvisAlarmScheduler.loadFriendModeGreetings(getApplicationContext());
        }

        @JavascriptInterface
        public String scheduleFriendModeOneShotAlarm(String id, String label, double triggerAtMs, String payloadJson) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED
                && notificationsPermissionLauncher != null) {
                runOnUiThread(() -> notificationsPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS));
            }
            return JarvisAlarmScheduler
                .scheduleOneShotExactMillis(getApplicationContext(), id, label, (long) triggerAtMs, payloadJson)
                .toString();
        }

        @JavascriptInterface
        public String cancelFriendModeOneShotAlarm(String id) {
            return JarvisAlarmScheduler.cancelOneShotAlarm(getApplicationContext(), id).toString();
        }

        @JavascriptInterface
        public double getNewYear2027MillisAsiaKolkata() {
            return (double) JarvisAlarmScheduler.computeNewYear2027MillisAsiaKolkata();
        }

        @JavascriptInterface
        public void setFriendModeEmergencyStop(boolean active, String reason) {
            JarvisAlarmScheduler.setFriendModeEmergencyStop(getApplicationContext(), active, reason);
        }

        @JavascriptInterface
        public boolean isFriendModeEmergencyStopActive() {
            return JarvisAlarmScheduler.isFriendModeEmergencyStopActive(getApplicationContext());
        }

        @JavascriptInterface
        public void saveFriendModeRuntimeSnapshot(String json) {
            JarvisAlarmScheduler.saveFriendModeRuntimeSnapshot(getApplicationContext(), json);
        }

        @JavascriptInterface
        public String loadFriendModeRuntimeSnapshot() {
            return JarvisAlarmScheduler.loadFriendModeRuntimeSnapshot(getApplicationContext());
        }

        @JavascriptInterface
        public String getPendingGreetingRequests() {
            return JarvisAlarmScheduler.getPendingGreetingRequestsJson(getApplicationContext());
        }

        @JavascriptInterface
        public void markPendingGreetingRequestStatus(String requestId, String status) {
            JarvisAlarmScheduler.markPendingGreetingRequestStatus(getApplicationContext(), requestId, status);
        }

        @JavascriptInterface
        public String getPendingIncomingEvents() {
            return JarvisAlarmScheduler.getPendingIncomingEventsJson(getApplicationContext());
        }

        @JavascriptInterface
        public void markPendingIncomingEventStatus(String eventId, String status, String reason) {
            JarvisAlarmScheduler.markPendingIncomingEventStatus(getApplicationContext(), eventId, status, reason);
        }

        @JavascriptInterface
        public boolean hasActiveQuickReply(String notificationKey) {
            return JarvisNotificationListenerService.hasActiveQuickReplyTarget(getApplicationContext(), notificationKey);
        }

        @JavascriptInterface
        public String getFriendModeCapabilities() {
            try {
                org.json.JSONObject obj = new org.json.JSONObject();
                boolean waInstalled = false;
                try {
                    getPackageManager().getPackageInfo("com.whatsapp", 0);
                    waInstalled = true;
                } catch (Exception ignored) {
                    try {
                        getPackageManager().getPackageInfo("com.whatsapp.w4b", 0);
                        waInstalled = true;
                    } catch (Exception ignored2) {
                        waInstalled = false;
                    }
                }
                obj.put("whatsappInstalled", waInstalled);
                obj.put("notificationAccessEnabled",
                    JarvisNotificationListenerService.isNotificationListenerEnabled(getApplicationContext()));
                obj.put("accessibilityEnabled",
                    JarvisAccessibilityService.isAccessibilityEnabledInSettings(MainActivity.this));
                obj.put("deviceLocked", isDeviceLocked());
                obj.put("exactAlarmPermitted",
                    JarvisAlarmScheduler.canScheduleExact(getApplicationContext()));
                obj.put("emergencyStopActive",
                    JarvisAlarmScheduler.isFriendModeEmergencyStopActive(getApplicationContext()));
                return obj.toString();
            } catch (Exception ignored) {
                return "{}";
            }
        }

        @JavascriptInterface
        public boolean isAccessibilityAutoSendEnabled() {
            return JarvisAccessibilityService.isAccessibilityEnabledInSettings(MainActivity.this);
        }

        @JavascriptInterface
        public String getAccessibilityServiceStatus() {
            JSONObject obj = new JSONObject();
            try {
                boolean enabledInSettings =
                    JarvisAccessibilityService.isAccessibilityEnabledInSettings(MainActivity.this);
                boolean connected = JarvisAccessibilityService.isServiceConnected();
                obj.put("enabledInSettings", enabledInSettings);
                obj.put("connected", connected);
            } catch (Exception ignored) {
                // Keep default JSON
            }
            return obj.toString();
        }

        @JavascriptInterface
        public boolean openAccessibilitySettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                    openAppInfoSettings();
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean openAppInfoSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                    // Ignore settings launch error
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean pickContact() {
            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
                launchContactPickerInternal();
            } else {
                pendingContactPickerAfterPermission = true;
                runOnUiThread(() -> contactsPermissionLauncher.launch(Manifest.permission.READ_CONTACTS));
            }
            return true;
        }

        @JavascriptInterface
        public boolean hasContactsPermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestContactsPermission() {
            pendingContactPickerAfterPermission = false;
            runOnUiThread(() -> contactsPermissionLauncher.launch(Manifest.permission.READ_CONTACTS));
        }

        @JavascriptInterface
        public String findContactByName(String queryName) {
            JSONObject out = new JSONObject();
            try {
                out.put("found", false);
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
                    out.put("needsPermission", true);
                    return out.toString();
                }
                if (queryName == null || queryName.trim().isEmpty()) {
                    return out.toString();
                }

                String queryLower = queryName.trim().toLowerCase(Locale.US);
                String queryNorm = normalize(queryLower);
                String bestContactId = "";
                String bestName = "";
                String bestPhone = "";
                String bestLabel = "Mobile";
                String bestPhoto = "";
                int bestScore = 0;

                String[] projection = new String[] {
                    ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                    ContactsContract.CommonDataKinds.Phone.TYPE,
                    ContactsContract.CommonDataKinds.Phone.LABEL,
                    ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI
                };
                try (Cursor cursor = getContentResolver().query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    projection,
                    null,
                    null,
                    null
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID);
                        int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                        int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                        int typeIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE);
                        int labelIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL);
                        int photoIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI);
                        while (cursor.moveToNext()) {
                            String contactId = idIdx >= 0 ? cursor.getString(idIdx) : "";
                            String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                            String rawNum = numIdx >= 0 ? cursor.getString(numIdx) : "";
                            String formatted = normalizePhoneInternational(rawNum);
                            if (name == null || formatted.isEmpty()) continue;

                            int type = typeIdx >= 0 ? cursor.getInt(typeIdx) : ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE;
                            String customLabel = labelIdx >= 0 ? cursor.getString(labelIdx) : null;
                            String resolvedLabel = resolvePhoneLabel(type, customLabel);
                            String photoUri = photoIdx >= 0 ? cursor.getString(photoIdx) : "";

                            String nameLower = name.trim().toLowerCase(Locale.US);
                            String nameNorm = normalize(nameLower);
                            String labelLower = resolvedLabel.toLowerCase(Locale.US);
                            int score = 0;
                            if (nameLower.equals(queryLower) || (!queryNorm.isEmpty() && nameNorm.equals(queryNorm))) {
                                score = 100;
                            } else if (labelLower.equals(queryLower)) {
                                score = 95;
                            } else if (nameLower.startsWith(queryLower) || (!queryNorm.isEmpty() && nameNorm.startsWith(queryNorm))) {
                                score = 85;
                            } else if (nameLower.contains(queryLower) || (!queryNorm.isEmpty() && nameNorm.contains(queryNorm))) {
                                score = 70;
                            }
                            if (score > bestScore) {
                                bestScore = score;
                                bestContactId = contactId != null ? contactId : "";
                                bestName = name.trim();
                                bestPhone = formatted;
                                bestLabel = resolvedLabel;
                                bestPhoto = photoUri != null ? photoUri : "";
                            }
                        }
                    }
                }

                if (bestScore > 0 && !bestPhone.isEmpty()) {
                    out.put("found", true);
                    out.put("name", bestName);
                    out.put("phone", bestPhone);
                    out.put("label", bestLabel);
                    out.put("phones", lookupAllPhonesForContact(bestContactId, bestPhone, bestLabel));
                    String email = lookupPrimaryEmail(bestContactId);
                    if (!email.isEmpty()) out.put("email", email);
                    if (!bestPhoto.isEmpty()) out.put("photoUri", bestPhoto);
                }
            } catch (Exception ignored) {
                // Return found: false
            }
            return out.toString();
        }

        @JavascriptInterface
        public void startContactVoiceInput() {
            activeSpeechMode = "contact";
            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                startSpeechRecognizerInternal("contact");
            } else {
                runOnUiThread(() -> recordAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO));
            }
        }

        @JavascriptInterface
        public void startDraftVoiceTyping() {
            activeSpeechMode = "message";
            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                startSpeechRecognizerInternal("message");
            } else {
                runOnUiThread(() -> recordAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO));
            }
        }

        @JavascriptInterface
        public void stopDraftVoiceTyping() {
            stopDraftSpeechInternal();
        }

        @JavascriptInterface
        public boolean isNotificationAccessEnabled() {
            try {
                String flat = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
                return flat != null && flat.contains(getPackageName() + "/" + JarvisNotificationListenerService.class.getName());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openNotificationAccessSettings() {
            try {
                Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String getIncomingNotifications() {
            return JarvisNotificationListenerService.getStoredNotificationsJson(getApplicationContext());
        }

        @JavascriptInterface
        public void markIncomingNotificationRead(String id) {
            JarvisNotificationListenerService.markStoredNotificationRead(getApplicationContext(), id);
        }

        @JavascriptInterface
        public String replyToWhatsAppNotification(String notificationKey, String replyText) {
            return JarvisNotificationListenerService.replyToWhatsAppNotification(
                getApplicationContext(),
                notificationKey,
                replyText
            );
        }

        @JavascriptInterface
        public void setExcludedChats(String sendersJson, String idsJson) {
            JarvisNotificationListenerService.setExcludedChats(getApplicationContext(), sendersJson, idsJson);
        }

        @JavascriptInterface
        public String getExcludedChatSenders() {
            return JarvisNotificationListenerService.getExcludedSendersJson(getApplicationContext());
        }

        @JavascriptInterface
        public String getExcludedChatIds() {
            return JarvisNotificationListenerService.getExcludedIdsJson(getApplicationContext());
        }

        @JavascriptInterface
        public String launchInstalledApp(String rawName) {
            JSONObject out = new JSONObject();
            try {
                out.put("launched", false);
                if (rawName == null || rawName.trim().isEmpty()) {
                    return out.toString();
                }

                String queryLower = rawName.trim().toLowerCase(Locale.US);
                String queryNorm = normalize(queryLower);
                PackageManager pm = getPackageManager();

                if ("settings".equals(queryLower) || "setting".equals(queryLower)) {
                    Intent settingsIntent = new Intent(Settings.ACTION_SETTINGS);
                    settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(settingsIntent);
                    out.put("launched", true);
                    out.put("appLabel", "Settings");
                    out.put("packageName", "com.android.settings");
                    return out.toString();
                }

                String[] aliasPkgs = KNOWN_APP_PACKAGES.get(queryLower);
                if (aliasPkgs != null) {
                    for (String pkg : aliasPkgs) {
                        Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
                        if (launchIntent != null) {
                            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(launchIntent);
                            out.put("launched", true);
                            out.put("appLabel", rawName.trim());
                            out.put("packageName", pkg);
                            return out.toString();
                        }
                    }
                }

                Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
                mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> apps = pm.queryIntentActivities(mainIntent, 0);

                ResolveInfo bestMatch = null;
                int bestScore = 0;
                String bestLabel = "";

                for (ResolveInfo info : apps) {
                    CharSequence labelCs = info.loadLabel(pm);
                    String label = labelCs != null ? labelCs.toString() : "";
                    String labelLower = label.toLowerCase(Locale.US).trim();
                    String labelNorm = normalize(labelLower);
                    String pkgLower = info.activityInfo.packageName.toLowerCase(Locale.US);

                    int score = 0;
                    if (labelLower.equals(queryLower) || (!queryNorm.isEmpty() && labelNorm.equals(queryNorm))) {
                        score = 100;
                    } else if (labelLower.startsWith(queryLower) || (!queryNorm.isEmpty() && labelNorm.startsWith(queryNorm))) {
                        score = 80;
                    } else if (labelLower.contains(queryLower) || (!queryNorm.isEmpty() && labelNorm.contains(queryNorm))) {
                        score = 60;
                    } else if (!queryNorm.isEmpty() && pkgLower.contains(queryNorm)) {
                        score = 40;
                    }

                    if (score > bestScore) {
                        bestScore = score;
                        bestMatch = info;
                        bestLabel = label.isEmpty() ? rawName.trim() : label;
                    }
                }

                if (bestMatch != null) {
                    Intent launchIntent = pm.getLaunchIntentForPackage(bestMatch.activityInfo.packageName);
                    if (launchIntent != null) {
                        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(launchIntent);
                        out.put("launched", true);
                        out.put("appLabel", bestLabel);
                        out.put("packageName", bestMatch.activityInfo.packageName);
                        return out.toString();
                    }
                }
            } catch (Exception ignored) {
                // Return launched: false
            }
            return out.toString();
        }

        @JavascriptInterface
        public boolean openExternal(String rawUrl) {
            if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
            final String url = rawUrl.trim();
            final String lower = url.toLowerCase(Locale.US);
            if (!(lower.startsWith("https://") || lower.startsWith("http://") || lower.startsWith("mailto:") || lower.startsWith("tel:") || lower.startsWith("whatsapp://") || lower.startsWith("tg://"))) {
                return false;
            }
            try {
                if (lower.startsWith("https://wa.me/") || lower.startsWith("whatsapp://")) {
                    Intent waView = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    waView.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (getPackageManager().getLaunchIntentForPackage("com.whatsapp") != null) {
                        waView.setPackage("com.whatsapp");
                    } else if (getPackageManager().getLaunchIntentForPackage("com.whatsapp.w4b") != null) {
                        waView.setPackage("com.whatsapp.w4b");
                    }
                    try {
                        startActivity(waView);
                        return true;
                    } catch (Exception ignored) {
                        waView.setPackage(null);
                        startActivity(waView);
                        return true;
                    }
                }

                if (lower.startsWith("https://web.whatsapp.com")) {
                    Intent waIntent = getPackageManager().getLaunchIntentForPackage("com.whatsapp");
                    if (waIntent == null) {
                        waIntent = getPackageManager().getLaunchIntentForPackage("com.whatsapp.w4b");
                    }
                    if (waIntent != null) {
                        waIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(waIntent);
                        return true;
                    }
                } else if (lower.startsWith("https://web.telegram.org")) {
                    Intent tgIntent = getPackageManager().getLaunchIntentForPackage("org.telegram.messenger");
                    if (tgIntent != null) {
                        tgIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(tgIntent);
                        return true;
                    }
                }

                Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(viewIntent);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void startVoiceInput() {
            micManager.prepareForSpeechRecognition(() -> runOnUiThread(() -> {
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak to JARVIS...");
                try {
                    speechLauncher.launch(intent);
                } catch (ActivityNotFoundException e) {
                    micManager.onSpeechRecognitionFinished();
                    dispatchSpeechEvent(null, "not-available");
                }
            }));
        }

        @JavascriptInterface
        public void speak(String text) {
            if (!ttsReady || textToSpeech == null || text == null || text.trim().isEmpty()) return;
            micManager.onTtsStarted();
            runOnUiThread(() -> textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jarvis-tts"));
        }

        @JavascriptInterface
        public void speakWithParams(String text, float pitch, float rate) {
            if (!ttsReady || textToSpeech == null || text == null || text.trim().isEmpty()) return;
            final float safePitch = (Float.isNaN(pitch) || Float.isInfinite(pitch) || pitch <= 0f)
                ? 1.0f
                : Math.max(0.5f, Math.min(2.0f, pitch));
            final float safeRate = (Float.isNaN(rate) || Float.isInfinite(rate) || rate <= 0f)
                ? 1.0f
                : Math.max(0.5f, Math.min(2.0f, rate));
            micManager.onTtsStarted();
            runOnUiThread(() -> {
                textToSpeech.setPitch(safePitch);
                textToSpeech.setSpeechRate(safeRate);
                textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jarvis-tts");
            });
        }

        @JavascriptInterface
        public void stopSpeaking() {
            if (textToSpeech != null) {
                runOnUiThread(() -> textToSpeech.stop());
            }
            micManager.onTtsFinished();
        }

        @JavascriptInterface
        public boolean setFlashlight(boolean enabled) {
            try {
                CameraManager camManager = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                if (camManager == null) return false;
                for (String cameraId : camManager.getCameraIdList()) {
                    CameraCharacteristics chars = camManager.getCameraCharacteristics(cameraId);
                    Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                    Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                    if (Boolean.TRUE.equals(hasFlash) && (facing == null || facing == CameraCharacteristics.LENS_FACING_BACK)) {
                        camManager.setTorchMode(cameraId, enabled);
                        return true;
                    }
                }
                return false;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public int adjustVolume(String action, int targetPercent) {
            try {
                AudioManager audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (audioManager == null) return -1;
                int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                int current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                int next = current;
                if ("up".equals(action)) {
                    audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
                    next = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                } else if ("down".equals(action)) {
                    audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                    next = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                } else if ("mute".equals(action)) {
                    audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI);
                    next = 0;
                } else if ("unmute".equals(action)) {
                    audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI);
                    next = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                } else if ("set".equals(action) && targetPercent >= 0) {
                    int clamped = Math.max(0, Math.min(100, targetPercent));
                    next = Math.round((clamped / 100.0f) * max);
                    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, next, AudioManager.FLAG_SHOW_UI);
                }
                return max > 0 ? Math.round((next * 100.0f) / max) : 0;
            } catch (Exception ignored) {
                return -1;
            }
        }

        @JavascriptInterface
        public boolean setSpeakerphone(boolean enabled) {
            try {
                AudioManager audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (audioManager == null) return false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    if (enabled) {
                        for (AudioDeviceInfo dev : audioManager.getAvailableCommunicationDevices()) {
                            if (dev.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                                audioManager.setCommunicationDevice(dev);
                                break;
                            }
                        }
                    } else {
                        audioManager.clearCommunicationDevice();
                    }
                }
                audioManager.setSpeakerphoneOn(enabled);
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean setMicrophoneMute(boolean muted) {
            try {
                AudioManager audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (audioManager == null) return false;
                audioManager.setMicrophoneMute(muted);
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String answerIncomingCall() {
            JSONObject out = new JSONObject();
            try {
                TelecomManager tm = (TelecomManager) getSystemService(Context.TELECOM_SERVICE);
                if (tm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                    out.put("ok", false);
                    out.put("message", "TelecomManager call answering requires Android 8.0+.");
                    return out.toString();
                }
                tm.acceptRingingCall();
                out.put("ok", true);
                out.put("message", "Incoming call answered via TelecomManager.");
                return out.toString();
            } catch (SecurityException se) {
                try {
                    out.put("ok", false);
                    out.put("limitation", "Android restricts answering calls to the Default Phone app (InCallService) or apps with ANSWER_PHONE_CALLS.");
                    out.put("message", "Cannot answer directly as a standard app; tap Answer on the incoming call screen.");
                } catch (Exception ignored) {}
                return out.toString();
            } catch (Exception e) {
                try {
                    out.put("ok", false);
                    out.put("message", "No ringing call detected or OS blocked acceptRingingCall.");
                } catch (Exception ignored) {}
                return out.toString();
            }
        }

        @JavascriptInterface
        public String endActiveCall() {
            JSONObject out = new JSONObject();
            try {
                TelecomManager tm = (TelecomManager) getSystemService(Context.TELECOM_SERVICE);
                if (tm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
                    out.put("ok", false);
                    out.put("limitation", "Programmatic endCall requires Android 9+ and Default Phone app / ANSWER_PHONE_CALLS.");
                    out.put("message", "End the call from the system call bar.");
                    return out.toString();
                }
                boolean ended = tm.endCall();
                out.put("ok", ended);
                out.put("message", ended ? "Active call ended via TelecomManager." : "No active call or blocked by Android OS.");
                return out.toString();
            } catch (SecurityException se) {
                try {
                    out.put("ok", false);
                    out.put("limitation", "Android restricts ending cellular calls to the Default Phone app (InCallService) or apps with ANSWER_PHONE_CALLS.");
                    out.put("message", "Use the system call controls to hang up.");
                } catch (Exception ignored) {}
                return out.toString();
            } catch (Exception e) {
                try {
                    out.put("ok", false);
                    out.put("message", "Could not end call via TelecomManager.");
                } catch (Exception ignored) {}
                return out.toString();
            }
        }

        @JavascriptInterface
        public boolean openSystemPanel(String panel) {
            try {
                Intent intent;
                if ("wifi".equals(panel)) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        intent = new Intent(Settings.Panel.ACTION_WIFI);
                    } else {
                        intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
                    }
                } else if ("volume".equals(panel) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    intent = new Intent(Settings.Panel.ACTION_VOLUME);
                } else if ("mobile_data".equals(panel)) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        intent = new Intent(Settings.Panel.ACTION_INTERNET_CONNECTIVITY);
                    } else {
                        intent = new Intent(Settings.ACTION_DATA_ROAMING_SETTINGS);
                    }
                } else if ("bluetooth".equals(panel)) {
                    intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
                } else if ("hotspot".equals(panel)) {
                    intent = new Intent();
                    intent.setClassName("com.android.settings", "com.android.settings.TetherSettings");
                } else if ("brightness".equals(panel)) {
                    intent = new Intent(Settings.ACTION_DISPLAY_SETTINGS);
                } else {
                    intent = new Intent(Settings.ACTION_SETTINGS);
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (Exception ignored) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_SETTINGS);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                    return true;
                } catch (Exception ignored2) {
                    return false;
                }
            }
        }

        @JavascriptInterface
        public String searchContacts(String queryName) {
            JSONArray results = new JSONArray();
            try {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
                    return results.toString();
                }
                if (queryName == null || queryName.trim().isEmpty()) {
                    return results.toString();
                }

                String queryLower = queryName.trim().toLowerCase(Locale.US);
                String queryNorm = normalize(queryLower);
                String[] projection = new String[] {
                    ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                    ContactsContract.CommonDataKinds.Phone.TYPE,
                    ContactsContract.CommonDataKinds.Phone.LABEL,
                    ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI
                };
                Map<String, JSONObject> byContactKey = new LinkedHashMap<>();
                try (Cursor cursor = getContentResolver().query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    projection,
                    null,
                    null,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID);
                        int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                        int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                        int typeIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE);
                        int labelIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL);
                        int photoIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI);
                        while (cursor.moveToNext()) {
                            String contactId = idIdx >= 0 ? cursor.getString(idIdx) : "";
                            String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                            String rawNum = numIdx >= 0 ? cursor.getString(numIdx) : "";
                            String photoUri = photoIdx >= 0 ? cursor.getString(photoIdx) : "";
                            String formatted = normalizePhoneInternational(rawNum);
                            if (name == null || formatted.isEmpty()) continue;

                            int type = typeIdx >= 0 ? cursor.getInt(typeIdx) : ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE;
                            String customLabel = labelIdx >= 0 ? cursor.getString(labelIdx) : null;
                            String label = resolvePhoneLabel(type, customLabel);

                            String nameLower = name.trim().toLowerCase(Locale.US);
                            String nameNorm = normalize(nameLower);
                            String labelLower = label.toLowerCase(Locale.US);
                            boolean matched = nameLower.contains(queryLower)
                                || (!queryNorm.isEmpty() && nameNorm.contains(queryNorm))
                                || labelLower.equals(queryLower);

                            if (!matched) continue;

                            String key = (contactId != null && !contactId.isEmpty()) ? contactId : name.trim().toLowerCase(Locale.US);
                            if (!byContactKey.containsKey(key)) {
                                JSONObject item = new JSONObject();
                                item.put("platformContactId", contactId == null ? "" : contactId);
                                item.put("name", name.trim());
                                item.put("phone", formatted);
                                item.put("label", label);
                                if (photoUri != null && !photoUri.isEmpty()) item.put("photoUri", photoUri);
                                item.put("phones", lookupAllPhonesForContact(contactId, formatted, label));
                                String email = lookupPrimaryEmail(contactId);
                                if (!email.isEmpty()) item.put("email", email);
                                byContactKey.put(key, item);
                            }
                        }
                    }
                }
                for (JSONObject item : byContactKey.values()) {
                    results.put(item);
                }
            } catch (Exception ignored) {
                // Return partial/empty array
            }
            return results.toString();
        }

        @JavascriptInterface
        public String syncWhatsAppContacts() {
            JSONObject out = new JSONObject();
            JSONArray contactsArr = new JSONArray();
            try {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS)
                    != PackageManager.PERMISSION_GRANTED) {
                    pendingContactPickerAfterPermission = false;
                    runOnUiThread(() -> contactsPermissionLauncher.launch(Manifest.permission.READ_CONTACTS));
                    out.put("ok", false);
                    out.put("action", "sync_contacts");
                    out.put("mode", "permission_required");
                    out.put("message", "Contacts permission requested. Allow Contacts access and tap Sync again.");
                    out.put("contacts", contactsArr);
                    return out.toString();
                }

                // A missing MIME row is not proof that the number is registered on WhatsApp.
                java.util.Set<String> waContactIds = new java.util.HashSet<>();
                try (Cursor waCursor = getContentResolver().query(
                    ContactsContract.Data.CONTENT_URI,
                    new String[] { ContactsContract.Data.CONTACT_ID, ContactsContract.Data.MIMETYPE },
                    ContactsContract.Data.MIMETYPE + " LIKE ?",
                    new String[] { "vnd.android.cursor.item/vnd.com.whatsapp%" },
                    null
                )) {
                    if (waCursor != null) {
                        int cIdIdx = waCursor.getColumnIndex(ContactsContract.Data.CONTACT_ID);
                        while (waCursor.moveToNext()) {
                            String cid = cIdIdx >= 0 ? waCursor.getString(cIdIdx) : "";
                            if (cid != null && !cid.isEmpty()) {
                                waContactIds.add(cid);
                            }
                        }
                    }
                } catch (Exception ignored) {
                    // Report status as unknown when provider account data cannot be read.
                }

                String[] projection = new String[] {
                    ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                    ContactsContract.CommonDataKinds.Phone.TYPE,
                    ContactsContract.CommonDataKinds.Phone.LABEL,
                    ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI
                };
                Map<String, JSONObject> seen = new LinkedHashMap<>();
                try (Cursor cursor = getContentResolver().query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    projection,
                    null,
                    null,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID);
                        int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                        int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                        int typeIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE);
                        int labelIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL);
                        int photoIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.PHOTO_THUMBNAIL_URI);

                        while (cursor.moveToNext()) {
                            String contactId = idIdx >= 0 ? cursor.getString(idIdx) : "";
                            String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                            String rawNum = numIdx >= 0 ? cursor.getString(numIdx) : "";
                            String photoUri = photoIdx >= 0 ? cursor.getString(photoIdx) : "";
                            String formatted = normalizePhoneInternational(rawNum);
                            if (name == null || name.trim().isEmpty() || formatted.isEmpty()) continue;

                            String dedupKey = formatted.replaceAll("[^0-9]", "");
                            if (dedupKey.isEmpty() || seen.containsKey(dedupKey)) continue;

                            int type = typeIdx >= 0 ? cursor.getInt(typeIdx) : ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE;
                            String customLabel = labelIdx >= 0 ? cursor.getString(labelIdx) : null;
                            String label = resolvePhoneLabel(type, customLabel);

                            JSONObject item = new JSONObject();
                            item.put("id", "device-" + (contactId == null ? "" : contactId) + "-" + dedupKey);
                            item.put("platformContactId", contactId == null ? "" : contactId);
                            item.put("name", name.trim());
                            item.put("phone", formatted);
                            item.put("label", label);
                            if (photoUri != null && !photoUri.isEmpty()) item.put("photoUri", photoUri);
                            boolean hasWhatsAppData = contactId != null && waContactIds.contains(contactId);
                            item.put("whatsappAvailable", hasWhatsAppData);
                            item.put(
                                "whatsappAvailability",
                                hasWhatsAppData ? "available" : "unknown"
                            );
                            seen.put(dedupKey, item);
                        }
                    }
                }

                for (JSONObject item : seen.values()) {
                    contactsArr.put(item);
                }
                out.put("ok", true);
                out.put("action", "sync_contacts");
                out.put("mode", "native_sync");
                java.util.Set<String> discoveredContactIds = new java.util.HashSet<>();
                int unavailableCount = 0;
                int unknownAvailabilityCount = 0;
                for (int i = 0; i < contactsArr.length(); i++) {
                    JSONObject contact = contactsArr.optJSONObject(i);
                    if (contact == null) continue;
                    String contactId = contact.optString("platformContactId", "");
                    if (!contactId.isEmpty()) discoveredContactIds.add(contactId);
                    String availability = contact.optString("whatsappAvailability", "unknown");
                    if ("unavailable".equals(availability)) unavailableCount++;
                    if ("unknown".equals(availability)) unknownAvailabilityCount++;
                }
                out.put("discoveredCount", discoveredContactIds.size());
                out.put("syncedCount", discoveredContactIds.size());
                out.put("phoneRecordCount", contactsArr.length());
                out.put("whatsappUnavailableCount", unavailableCount);
                out.put("whatsappUnknownCount", unknownAvailabilityCount);
                out.put(
                    "message",
                    "Synced " + discoveredContactIds.size() + " device contact(s) across " +
                        contactsArr.length() + " phone record(s)."
                );
                out.put("contacts", contactsArr);
                return out.toString();
            } catch (Exception e) {
                try {
                    out.put("ok", false);
                    out.put("action", "sync_contacts");
                    out.put("mode", "error");
                    out.put("message", "Failed to sync phone contacts: " + (e.getMessage() != null ? e.getMessage() : "unknown"));
                    out.put("contacts", contactsArr);
                } catch (Exception ignored) {}
                return out.toString();
            }
        }

        @JavascriptInterface
        public boolean placePhoneCall(String rawPhone) {
            if (rawPhone == null || rawPhone.trim().isEmpty()) return false;
            String formatted = normalizePhoneInternational(rawPhone);
            if (formatted.isEmpty()) formatted = rawPhone.trim();
            Uri telUri = Uri.parse("tel:" + formatted);
            try {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED) {
                    Intent callIntent = new Intent(Intent.ACTION_CALL, telUri);
                    callIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(callIntent);
                    return true;
                }
                if (callPhonePermissionLauncher != null) {
                    pendingCallNumberAfterPermission = formatted;
                    runOnUiThread(() -> callPhonePermissionLauncher.launch(Manifest.permission.CALL_PHONE));
                    return true;
                }
                Intent dialIntent = new Intent(Intent.ACTION_DIAL, telUri);
                dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(dialIntent);
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String getDeviceHardwareSnapshot() {
            JSONObject out = new JSONObject();
            try {
                out.put("platform", "Android " + Build.VERSION.RELEASE + " (SDK " + Build.VERSION.SDK_INT + ")");
                out.put("cpuModel", Build.HARDWARE != null ? Build.HARDWARE : "ARM SoC");
                out.put("cpuCores", Runtime.getRuntime().availableProcessors());

                ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                if (am != null) {
                    ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                    am.getMemoryInfo(mi);
                    out.put("ramTotalMb", Math.round(mi.totalMem / (1024.0 * 1024.0)));
                    out.put("ramFreeMb", Math.round(mi.availMem / (1024.0 * 1024.0)));
                }

                StatFs statFs = new StatFs(Environment.getDataDirectory().getPath());
                long totalBytes = statFs.getBlockCountLong() * statFs.getBlockSizeLong();
                long availBytes = statFs.getAvailableBlocksLong() * statFs.getBlockSizeLong();
                out.put("storageTotalGb", Math.round((totalBytes / (1024.0 * 1024.0 * 1024.0)) * 10.0) / 10.0);
                out.put("storageFreeGb", Math.round((availBytes / (1024.0 * 1024.0 * 1024.0)) * 10.0) / 10.0);

                Intent batIntent = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (batIntent != null) {
                    int level = batIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scale = batIntent.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                    int status = batIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                    int tempTenths = batIntent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, -1);
                    if (level >= 0 && scale > 0) {
                        out.put("batteryLevel", Math.round((level * 100.0f) / scale));
                    }
                    out.put("batteryCharging", status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL);
                    if (tempTenths > 0) {
                        out.put("batteryTempC", tempTenths / 10.0);
                    }
                }

                AudioManager audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (audioManager != null) {
                    int maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    int curVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                    out.put("volumePercent", maxVol > 0 ? Math.round((curVol * 100.0f) / maxVol) : 50);
                }

                WifiManager wifiManager = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wifiManager != null) {
                    out.put("wifiEnabled", wifiManager.isWifiEnabled());
                    WifiInfo info = wifiManager.getConnectionInfo();
                    if (info != null) {
                        String ssid = info.getSSID();
                        if (ssid != null && !ssid.equals("<unknown ssid>")) {
                            out.put("wifiSsid", ssid.replace("\"", ""));
                        }
                        if (info.getRssi() > -120) {
                            out.put("wifiSignalDbm", info.getRssi());
                        }
                    }
                }

                BluetoothManager btManager = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
                BluetoothAdapter btAdapter = btManager != null ? btManager.getAdapter() : null;
                if (btAdapter != null) {
                    out.put("bluetoothEnabled", btAdapter.isEnabled());
                    JSONArray btNames = new JSONArray();
                    boolean canReadBt = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                        || ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
                    if (canReadBt && btAdapter.isEnabled()) {
                        Set<BluetoothDevice> bonded = btAdapter.getBondedDevices();
                        if (bonded != null) {
                            for (BluetoothDevice dev : bonded) {
                                if (dev.getName() != null) btNames.put(dev.getName());
                            }
                        }
                    }
                    out.put("bluetoothDevices", btNames);
                }

                JSONArray ifaces = new JSONArray();
                boolean hotspotInterfaceActive = false;
                Enumeration<NetworkInterface> nets = NetworkInterface.getNetworkInterfaces();
                if (nets != null) {
                    for (NetworkInterface netIf : Collections.list(nets)) {
                        if (!netIf.isUp() || netIf.isLoopback()) continue;
                        String name = netIf.getName();
                        if (name != null && (name.startsWith("ap") || name.startsWith("swlan") || name.startsWith("wlan1"))) {
                            hotspotInterfaceActive = true;
                        }
                        for (InetAddress addr : Collections.list(netIf.getInetAddresses())) {
                            if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                                JSONObject ifaceObj = new JSONObject();
                                ifaceObj.put("name", name);
                                ifaceObj.put("address", addr.getHostAddress());
                                ifaces.put(ifaceObj);
                            }
                        }
                    }
                }
                out.put("hotspotEnabled", hotspotInterfaceActive);
                out.put("networkInterfaces", ifaces);
            } catch (Exception ignored) {
                // Return collected fields safely
            }
            return out.toString();
        }

        @JavascriptInterface
        public boolean pickLocalLlmModel() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION |
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                    );
                    modelPickerLauncher.launch(intent);
                } catch (Exception e) {
                    dispatchLocalLlmPickedEvent(null, null, 0L, "picker-unavailable");
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean loadLocalLlmModel(String uriOrPath, String fileName) {
            LocalLlmManager.getInstance(MainActivity.this).loadModel(uriOrPath, fileName);
            return true;
        }

        @JavascriptInterface
        public boolean unloadLocalLlmModel() {
            LocalLlmManager.getInstance(MainActivity.this).unloadModel(true);
            return true;
        }

        @JavascriptInterface
        public String getLocalLlmStatus() {
            return LocalLlmManager.getInstance(MainActivity.this).getStatusJson().toString();
        }

        @JavascriptInterface
        public boolean generateLocalLlmResponse(String requestId, String prompt) {
            LocalLlmManager.getInstance(MainActivity.this).generateResponse(
                requestId,
                prompt,
                new LocalLlmManager.GenerationListener() {
                    @Override
                    public void onDelta(String reqId, String deltaText) {
                        JSONObject payload = new JSONObject();
                        try {
                            payload.put("requestId", reqId);
                            payload.put("delta", deltaText);
                        } catch (Exception ignored) {}
                        dispatchLocalLlmEvent("jarvis-local-llm-delta", payload);
                    }

                    @Override
                    public void onDone(String reqId, String fullText, long latencyMs, String modelName) {
                        JSONObject payload = new JSONObject();
                        try {
                            payload.put("requestId", reqId);
                            payload.put("text", fullText);
                            payload.put("latencyMs", latencyMs);
                            payload.put("modelName", modelName);
                        } catch (Exception ignored) {}
                        dispatchLocalLlmEvent("jarvis-local-llm-done", payload);
                    }

                    @Override
                    public void onError(String reqId, String errorCode, String errorMessage) {
                        JSONObject payload = new JSONObject();
                        try {
                            payload.put("requestId", reqId);
                            payload.put("errorCode", errorCode);
                            payload.put("message", errorMessage);
                        } catch (Exception ignored) {}
                        dispatchLocalLlmEvent("jarvis-local-llm-error", payload);
                    }
                }
            );
            return true;
        }

        @JavascriptInterface
        public void cancelLocalLlmGeneration() {
            LocalLlmManager.getInstance(MainActivity.this).cancelGeneration();
        }

        @JavascriptInterface
        public String saveGeminiApiKey(String apiKey) {
            JSONObject out = new JSONObject();
            try {
                SettingsRepository repo = settingsRepository != null
                    ? settingsRepository
                    : SettingsRepository.getInstance(MainActivity.this);
                repo.saveGeminiApiKey(apiKey);
                out.put("ok", true);
                out.put("hasKey", repo.hasGeminiApiKey());
                out.put("maskedKey", repo.getMaskedGeminiApiKey());
                out.put("model", repo.getGeminiModel());
                out.put("encrypted", repo.isUsingEncryptedStorage());
            } catch (Exception e) {
                try { out.put("ok", false); out.put("error", e.getMessage()); } catch (Exception ignored) {}
            }
            return out.toString();
        }

        @JavascriptInterface
        public String getGeminiKeyStatus() {
            JSONObject out = new JSONObject();
            try {
                SettingsRepository repo = settingsRepository != null
                    ? settingsRepository
                    : SettingsRepository.getInstance(MainActivity.this);
                out.put("hasKey", repo.hasGeminiApiKey());
                out.put("maskedKey", repo.getMaskedGeminiApiKey());
                out.put("model", repo.getGeminiModel());
                out.put("visionModel", repo.getGeminiVisionModel());
                out.put("encrypted", repo.isUsingEncryptedStorage());
            } catch (Exception ignored) {}
            return out.toString();
        }

        @JavascriptInterface
        public void clearGeminiApiKey() {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.clearGeminiApiKey();
        }

        @JavascriptInterface
        public void saveGeminiModel(String model) {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.saveGeminiModel(model);
        }

        @JavascriptInterface
        public boolean testGeminiApiKey(String requestId, String apiKeyOverride, String modelOverride) {
            GeminiService svc = geminiService != null ? geminiService : new GeminiService(MainActivity.this);
            svc.testConnection(apiKeyOverride, modelOverride, new GeminiService.GeminiCallback() {
                @Override
                public void onSuccess(String text, String modelUsed, long latencyMs) {
                    JSONObject payload = new JSONObject();
                    try {
                        payload.put("requestId", requestId);
                        payload.put("ok", true);
                        payload.put("model", modelUsed);
                        payload.put("latencyMs", latencyMs);
                        payload.put("reply", text);
                    } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-gemini-test-result", payload);
                }

                @Override
                public void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted) {
                    JSONObject payload = new JSONObject();
                    try {
                        payload.put("requestId", requestId);
                        payload.put("ok", false);
                        payload.put("statusCode", statusCode);
                        payload.put("errorCode", errorCode);
                        payload.put("message", humanMessage);
                        payload.put("quotaExhausted", quotaExhausted);
                    } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-gemini-test-result", payload);
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean generateGeminiDirectResponse(
            String requestId,
            String prompt,
            String systemInstruction,
            String modelOverride
        ) {
            GeminiService svc = geminiService != null ? geminiService : new GeminiService(MainActivity.this);
            svc.generateContent(requestId, null, modelOverride, prompt, systemInstruction, new GeminiService.GeminiCallback() {
                @Override
                public void onSuccess(String text, String modelUsed, long latencyMs) {
                    JSONObject payload = new JSONObject();
                    try {
                        payload.put("requestId", requestId);
                        payload.put("text", text);
                        payload.put("model", modelUsed);
                        payload.put("latencyMs", latencyMs);
                    } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-gemini-direct-done", payload);
                }

                @Override
                public void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted) {
                    JSONObject payload = new JSONObject();
                    try {
                        payload.put("requestId", requestId);
                        payload.put("statusCode", statusCode);
                        payload.put("errorCode", errorCode);
                        payload.put("message", humanMessage);
                        payload.put("quotaExhausted", quotaExhausted);
                    } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-gemini-direct-error", payload);
                }
            });
            return true;
        }

        @JavascriptInterface
        public void cancelGeminiDirectRequest(String requestId) {
            if (geminiService != null) {
                geminiService.cancelRequest(requestId);
            }
        }

        @JavascriptInterface
        public void releaseWebMicrophone() {
            micManager.releaseAll();
        }

        @JavascriptInterface
        public String getMicrophoneState() {
            return micManager.getState().name();
        }

        @JavascriptInterface
        public void saveGeminiVisionModel(String model) {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.saveGeminiVisionModel(model);
        }

        @JavascriptInterface
        public String getGeminiVisionModelStatus() {
            JSONObject out = new JSONObject();
            try {
                SettingsRepository repo = settingsRepository != null
                    ? settingsRepository
                    : SettingsRepository.getInstance(MainActivity.this);
                out.put("visionModel", repo.getGeminiVisionModel());
                out.put("model", repo.getGeminiModel());
            } catch (Exception ignored) {}
            return out.toString();
        }

        @JavascriptInterface
        public boolean fetchAvailableGeminiModels(String requestId, String apiKeyOverride) {
            GeminiService svc = geminiService != null ? geminiService : new GeminiService(MainActivity.this);
            svc.listAvailableModels(apiKeyOverride, models -> {
                JSONObject payload = new JSONObject();
                try {
                    payload.put("requestId", requestId);
                    JSONArray arr = new JSONArray();
                    if (models != null) {
                        for (String m : models) {
                            arr.put(m);
                        }
                    }
                    payload.put("models", arr);
                } catch (Exception ignored) {}
                dispatchLocalLlmEvent("jarvis-gemini-models-list", payload);
            });
            return true;
        }

        @JavascriptInterface
        public String getScreenCoachState() {
            return buildScreenCoachPayload(ScreenCoachState.getInstance().getSnapshot()).toString();
        }

        /**
         * Phase 01 read-only accessor for the currently active or last-observed
         * foreground Android package reported by the untouched Accessibility service.
         */
        @JavascriptInterface
        public String getActiveTargetPackage() {
            try {
                JarvisAccessibilityService svc = JarvisAccessibilityService.getActiveInstance();
                String pkg = svc != null
                    ? svc.getCurrentForegroundPackage()
                    : JarvisAccessibilityService.getLastObservedPackage();
                return pkg != null ? pkg : "";
            } catch (Throwable ignored) {
                return "";
            }
        }

        /**
         * Phase 03 minimal bridge delegating allowlisted Intents/deep-links strictly
         * to standalone AppActionExecutor.java without touching casting/control services.
         */
        @JavascriptInterface
        public String executeAppAction(String jsonPayload) {
            try {
                return AppActionExecutor.execute(MainActivity.this, jsonPayload);
            } catch (Throwable t) {
                return "{\"ok\":false,\"status\":\"EXECUTION_ERROR\",\"message\":\"Native executor error\",\"fallbackNeeded\":true}";
            }
        }

        @JavascriptInterface
        public boolean startScreenCoach() {
            runOnUiThread(() -> {
                try {
                    MediaProjectionManager mpm =
                        (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                    if (mpm == null) {
                        ScreenCoachState.getInstance().setLastError("Screen capture service unavailable on this device.");
                        return;
                    }
                    Intent captureIntent = mpm.createScreenCaptureIntent();
                    mediaProjectionLauncher.launch(captureIntent);
                } catch (Throwable t) {
                    ScreenCoachState.getInstance().setLastError(
                        "Unable to open screen capture prompt: " + (t.getMessage() != null ? t.getMessage() : "unknown")
                    );
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean stopScreenCoach() {
            try {
                Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                svcIntent.setAction(ScreenCoachService.ACTION_STOP);
                startService(svcIntent);
                ScreenCoachState.getInstance().resetOff();
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void setScreenCoachPrivacyPaused(boolean paused) {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.setScreenCoachPrivacyPaused(paused);
            ScreenCoachState.getInstance().setPrivacyPaused(paused);
            try {
                Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                svcIntent.setAction(ScreenCoachService.ACTION_SET_PRIVACY);
                svcIntent.putExtra(ScreenCoachService.EXTRA_PRIVACY_PAUSED, paused);
                startService(svcIntent);
            } catch (Throwable ignored) {
                // Service may not be running yet; state stays synced in SettingsRepository
            }
        }

        @JavascriptInterface
        public void setScreenCoachOverlayDuration(int seconds) {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.setScreenCoachOverlayDurationSec(seconds);
            ScreenCoachState.getInstance().setOverlayDurationSec(seconds);
        }

        @JavascriptInterface
        public void setScreenCoachControlMode(String mode) {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.setScreenCoachControlMode(mode);
            String resolved = repo.getScreenCoachControlMode();
            ScreenCoachState.getInstance().setControlMode(resolved);
            try {
                Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                svcIntent.setAction(ScreenCoachService.ACTION_SET_CONTROL_MODE);
                svcIntent.putExtra(ScreenCoachService.EXTRA_CONTROL_MODE, resolved);
                startService(svcIntent);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public boolean startActionAgent(String goal) {
            if (goal == null || goal.trim().isEmpty()) return false;
            try {
                Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                svcIntent.setAction(ScreenCoachService.ACTION_START_AGENT);
                svcIntent.putExtra(ScreenCoachService.EXTRA_PROMPT, goal.trim());
                svcIntent.putExtra(ScreenCoachService.EXTRA_MAX_STEPS, ActionAgentModels.DEFAULT_MAX_STEPS);
                startService(svcIntent);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean stopActionAgent() {
            try {
                Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                svcIntent.setAction(ScreenCoachService.ACTION_STOP_AGENT);
                startService(svcIntent);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean triggerScreenCoachSnap(String prompt) {
            try {
                Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                svcIntent.setAction(ScreenCoachService.ACTION_SNAP_ASK);
                if (prompt != null && !prompt.trim().isEmpty()) {
                    svcIntent.putExtra(ScreenCoachService.EXTRA_PROMPT, prompt.trim());
                }
                startService(svcIntent);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openOverlayPermissionSettings() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + getPackageName())
                    );
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (ActivityNotFoundException ignored) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        fallback.setData(Uri.parse("package:" + getPackageName()));
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fallback);
                    } catch (Exception ignored2) {}
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean requestScreenCoachNotifications() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                runOnUiThread(() -> {
                    try {
                        notificationsPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
                    } catch (Exception ignored) {}
                });
            }
            return true;
        }

        @JavascriptInterface
        public boolean requestScreenCoachMic() {
            runOnUiThread(() -> {
                try {
                    pendingMicPermissionOnly = true;
                    recordAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO);
                } catch (Exception ignored) {
                    pendingMicPermissionOnly = false;
                }
            });
            return true;
        }

        @JavascriptInterface
        public void saveAutoSmartRouting(boolean enabled) {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.setAutoSmartRoutingEnabled(enabled);
        }

        @JavascriptInterface
        public boolean getAutoSmartRouting() {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            return repo.isAutoSmartRoutingEnabled();
        }

        @JavascriptInterface
        public boolean generateGeminiMultimodalResponse(
            String requestId,
            String prompt,
            String systemInstruction,
            String modelOverride,
            String imagesJson
        ) {
            GeminiService svc = geminiService != null ? geminiService : new GeminiService(MainActivity.this);
            List<GeminiService.InlineMediaPart> parts = new ArrayList<>();
            if (imagesJson != null && !imagesJson.trim().isEmpty()) {
                try {
                    JSONArray arr = new JSONArray(imagesJson);
                    for (int i = 0; i < arr.length() && i < 4; i++) {
                        JSONObject obj = arr.optJSONObject(i);
                        if (obj == null) continue;
                        String data = obj.optString("data", "");
                        String mime = obj.optString("mimeType", "image/jpeg");
                        if (!data.isEmpty()) {
                            parts.add(new GeminiService.InlineMediaPart(mime, data));
                        }
                    }
                } catch (Exception ignored) {}
            }
            svc.generateMultimodalContent(
                requestId,
                null,
                modelOverride,
                prompt,
                systemInstruction,
                parts,
                new GeminiService.GeminiCallback() {
                    @Override
                    public void onSuccess(String text, String modelUsed, long latencyMs) {
                        JSONObject payload = new JSONObject();
                        try {
                            payload.put("requestId", requestId);
                            payload.put("text", text);
                            payload.put("model", modelUsed);
                            payload.put("latencyMs", latencyMs);
                        } catch (Exception ignored) {}
                        dispatchLocalLlmEvent("jarvis-gemini-direct-done", payload);
                    }

                    @Override
                    public void onError(int statusCode, String errorCode, String humanMessage, boolean quotaExhausted) {
                        JSONObject payload = new JSONObject();
                        try {
                            payload.put("requestId", requestId);
                            payload.put("statusCode", statusCode);
                            payload.put("errorCode", errorCode);
                            payload.put("message", humanMessage);
                            payload.put("quotaExhausted", quotaExhausted);
                        } catch (Exception ignored) {}
                        dispatchLocalLlmEvent("jarvis-gemini-direct-error", payload);
                    }
                }
            );
            return true;
        }

        @JavascriptInterface
        public boolean openCameraCapture(String mode) {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(MainActivity.this, CameraCaptureActivity.class);
                    intent.putExtra(CameraCaptureActivity.EXTRA_MODE, "video".equals(mode) ? "video" : "photo");
                    cameraCaptureLauncher.launch(intent);
                } catch (Exception e) {
                    JSONObject err = new JSONObject();
                    try {
                        err.put("mode", "video".equals(mode) ? "video" : "photo");
                        err.put("error", "Could not open camera: " + e.getMessage());
                    } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-camera-captured", err);
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean startScreenClipRecording(int maxSeconds) {
            pendingClipMaxSec = Math.max(10, Math.min(60, maxSeconds));
            runOnUiThread(() -> {
                try {
                    if (ScreenCoachState.getInstance().getSnapshot().hasProjection) {
                        Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                        svcIntent.setAction(ScreenCoachService.ACTION_START_CLIP);
                        svcIntent.putExtra(ScreenCoachService.EXTRA_CLIP_MAX_SEC, pendingClipMaxSec);
                        startService(svcIntent);
                        return;
                    }
                    MediaProjectionManager mpm =
                        (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                    if (mpm == null) {
                        JSONObject err = new JSONObject();
                        try { err.put("error", "Screen capture service unavailable."); } catch (Exception ignored) {}
                        dispatchLocalLlmEvent("jarvis-screen-clip-captured", err);
                        return;
                    }
                    screenClipProjectionLauncher.launch(mpm.createScreenCaptureIntent());
                } catch (Throwable t) {
                    JSONObject err = new JSONObject();
                    try { err.put("error", "Unable to start screen clip: " + t.getMessage()); } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-screen-clip-captured", err);
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean stopScreenClipRecording() {
            try {
                Intent svcIntent = new Intent(MainActivity.this, ScreenCoachService.class);
                svcIntent.setAction(ScreenCoachService.ACTION_STOP_CLIP);
                startService(svcIntent);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void saveLocalAgentMemory(String memoryJson) {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.saveLocalAgentMemoryJson(memoryJson);
        }

        @JavascriptInterface
        public String getLocalAgentMemory() {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            return repo.getLocalAgentMemoryJson();
        }

        @JavascriptInterface
        public void setLocalAgentMemoryEnabled(boolean enabled) {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.setLocalAgentMemoryEnabled(enabled);
        }

        @JavascriptInterface
        public boolean isLocalAgentMemoryEnabled() {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            return repo.isLocalAgentMemoryEnabled();
        }

        @JavascriptInterface
        public void clearLocalAgentMemory() {
            SettingsRepository repo = settingsRepository != null
                ? settingsRepository
                : SettingsRepository.getInstance(MainActivity.this);
            repo.clearLocalAgentMemory();
        }

        @JavascriptInterface
        public String getQuantumCapabilities() {
            if (quantumHardware == null) {
                return "{\"ok\":false,\"status\":\"unavailable\",\"error\":\"Quantum hardware bridge not initialized.\"}";
            }
            return quantumHardware.getCapabilitiesJson();
        }

        @JavascriptInterface
        public String getQuantumCameraIntrinsics(String cameraId) {
            if (quantumHardware == null) {
                return "{\"ok\":false,\"status\":\"unavailable\",\"error\":\"Quantum hardware bridge not initialized.\"}";
            }
            return quantumHardware.getCameraIntrinsicsJson(cameraId);
        }

        @JavascriptInterface
        public String getQuantumAvailableSensors() {
            if (quantumHardware == null) {
                return "{\"ok\":false,\"status\":\"unavailable\",\"error\":\"Quantum hardware bridge not initialized.\"}";
            }
            return quantumHardware.getAvailableSensorsJson();
        }

        @JavascriptInterface
        public String startQuantumSensorStream(String optionsJson) {
            if (quantumHardware == null) {
                return "{\"ok\":false,\"status\":\"unavailable\",\"error\":\"Quantum hardware bridge not initialized.\"}";
            }
            return quantumHardware.startSensorStreamJson(optionsJson);
        }

        @JavascriptInterface
        public String stopQuantumSensorStream() {
            if (quantumHardware == null) {
                return "{\"ok\":true,\"streaming\":false}";
            }
            return quantumHardware.stopSensorStreamJson();
        }

        // =================================================================
        // PHASE 03.6 — REAL ANDROID GALLERY (MediaStore + Photo Picker)
        // =================================================================

        @JavascriptInterface
        public String getGalleryPermissionStatus() {
            return GalleryBridgeHelper.getPermissionStatusJson(MainActivity.this).toString();
        }

        @JavascriptInterface
        public boolean requestGalleryPermissions() {
            runOnUiThread(() -> {
                try {
                    mediaPermissionsLauncher.launch(GalleryBridgeHelper.getRequiredMediaPermissions());
                } catch (Exception ignored) {
                    dispatchLocalLlmEvent(
                        "jarvis-gallery-permission",
                        GalleryBridgeHelper.getPermissionStatusJson(MainActivity.this)
                    );
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean openNativePhotoPicker(int maxItems, String mediaFilter) {
            runOnUiThread(() -> {
                try {
                    Intent pickerIntent = GalleryBridgeHelper.buildPhotoPickerIntent(maxItems, mediaFilter);
                    photoPickerLauncher.launch(pickerIntent);
                } catch (Exception e) {
                    JSONObject err = new JSONObject();
                    try {
                        err.put("ok", false);
                        err.put("cancelled", false);
                        err.put("error", "Unable to open Android Photo Picker.");
                        err.put("items", new JSONArray());
                    } catch (Exception ignored) {}
                    dispatchLocalLlmEvent("jarvis-gallery-picked", err);
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean queryDeviceGallery(String requestId, String optionsJson) {
            final String reqId = requestId != null ? requestId : "";
            galleryExecutor.execute(() -> {
                JSONObject res = GalleryBridgeHelper.queryMediaStoreJson(MainActivity.this, optionsJson);
                try { res.put("requestId", reqId); } catch (Exception ignored) {}
                dispatchLocalLlmEvent("jarvis-gallery-query-result", res);
            });
            return true;
        }

        @JavascriptInterface
        public boolean loadGalleryThumbnail(String requestId, String contentUri, int sizePx) {
            final String reqId = requestId != null ? requestId : "";
            galleryExecutor.execute(() -> {
                JSONObject res = GalleryBridgeHelper.loadThumbnailJson(MainActivity.this, contentUri, sizePx);
                try { res.put("requestId", reqId); } catch (Exception ignored) {}
                dispatchLocalLlmEvent("jarvis-gallery-thumbnail", res);
            });
            return true;
        }

        @JavascriptInterface
        public boolean readGalleryImageDataUrl(String requestId, String contentUri, int maxEdgePx) {
            final String reqId = requestId != null ? requestId : "";
            galleryExecutor.execute(() -> {
                JSONObject res = GalleryBridgeHelper.readImageDataUrlJson(MainActivity.this, contentUri, maxEdgePx);
                try { res.put("requestId", reqId); } catch (Exception ignored) {}
                dispatchLocalLlmEvent("jarvis-gallery-image-data", res);
            });
            return true;
        }
    }

    private JSONObject buildScreenCoachPayload(ScreenCoachState.Snapshot snapshot) {
        JSONObject out = snapshot != null ? snapshot.toJson() : new JSONObject();
        try {
            boolean overlayGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || Settings.canDrawOverlays(this);
            boolean notificationsGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED;
            boolean micGranted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
            boolean projectionGranted = snapshot != null && snapshot.hasProjection;
            boolean accessibilityConnected = JarvisAccessibilityService.isServiceConnected();
            boolean accessibilityEnabledInSettings = JarvisAccessibilityService.isAccessibilityEnabledInSettings(this);

            JSONObject perms = new JSONObject();
            perms.put("overlay", overlayGranted);
            perms.put("notifications", notificationsGranted);
            perms.put("mic", micGranted);
            perms.put("projection", projectionGranted);
            perms.put("accessibility", accessibilityConnected);
            out.put("accessibilityEnabledInSettings", accessibilityEnabledInSettings);
            out.put("permissions", perms);
        } catch (Exception ignored) {
            // Return base snapshot
        }
        return out;
    }
}

package com.jarvis.assistant;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;
    private ActivityResultLauncher<Intent> speechLauncher;
    private ActivityResultLauncher<Intent> contactPickerLauncher;
    private ActivityResultLauncher<String> recordAudioPermissionLauncher;
    private ActivityResultLauncher<String> contactsPermissionLauncher;
    private SpeechRecognizer draftSpeechRecognizer;
    private String activeSpeechMode = "message";
    private boolean pendingContactPickerAfterPermission = false;

    private MediaPlayer alarmPlayer;
    private final Handler alarmHandler = new Handler(Looper.getMainLooper());
    private final Runnable stopAlarmRunnable = this::stopAlarmInternal;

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
                    String[] resolved = resolvePhoneFromContactUri(contactUri);
                    if (resolved != null && !resolved[0].isEmpty()) {
                        dispatchContactPickedEvent(resolved[0], resolved[1], null);
                    } else {
                        dispatchContactPickedEvent(null, null, "no-number");
                    }
                } else {
                    dispatchContactPickedEvent(null, null, "cancelled");
                }
            }
        );

        recordAudioPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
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

        textToSpeech = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int res = textToSpeech.setLanguage(new Locale("en", "IN"));
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    textToSpeech.setLanguage(Locale.US);
                }
                ttsReady = true;
            }
        });

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new JarvisNativeBridge(), "JarvisNative");
        }

        JarvisNotificationListenerService.setCallback(notificationJson -> {
            if (getBridge() == null || getBridge().getWebView() == null || notificationJson == null) return;
            final String script = "window.dispatchEvent(new CustomEvent('jarvis-whatsapp-notification', { detail: " + notificationJson.toString() + " }));";
            runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
        });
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

    private void dispatchContactPickedEvent(String phone, String name, String error) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String jsPhone = phone != null ? JSONObject.quote(phone) : "null";
        final String jsName = name != null ? JSONObject.quote(name) : "null";
        final String jsError = error != null ? JSONObject.quote(error) : "null";
        final String script = "window.dispatchEvent(new CustomEvent('jarvis-contact-picked', { detail: { phone: " + jsPhone + ", name: " + jsName + ", error: " + jsError + " } }));";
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
                dispatchContactPickedEvent(null, null, "not-available");
            }
        });
    }

    private String[] resolvePhoneFromContactUri(Uri contactUri) {
        if (contactUri == null) return null;
        try (Cursor cursor = getContentResolver().query(contactUri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                if (numIdx >= 0) {
                    String formatted = normalizePhoneInternational(cursor.getString(numIdx));
                    if (!formatted.isEmpty()) {
                        return new String[] { formatted, name != null ? name : "" };
                    }
                }
                int idIdx = cursor.getColumnIndex(ContactsContract.Contacts._ID);
                if (idIdx >= 0) {
                    String contactId = cursor.getString(idIdx);
                    if (contactId != null && !contactId.isEmpty()) {
                        try (Cursor phoneCursor = getContentResolver().query(
                            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                            new String[] {
                                ContactsContract.CommonDataKinds.Phone.NUMBER,
                                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME
                            },
                            ContactsContract.CommonDataKinds.Phone.CONTACT_ID + " = ?",
                            new String[] { contactId },
                            null
                        )) {
                            if (phoneCursor != null && phoneCursor.moveToFirst()) {
                                int pNumIdx = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                                int pNameIdx = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                                String rawNum = pNumIdx >= 0 ? phoneCursor.getString(pNumIdx) : "";
                                String pName = pNameIdx >= 0 ? phoneCursor.getString(pNameIdx) : name;
                                String formatted = normalizePhoneInternational(rawNum);
                                if (!formatted.isEmpty()) {
                                    return new String[] { formatted, pName != null ? pName : "" };
                                }
                            }
                        }
                    }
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
        runOnUiThread(() -> {
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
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
            draftSpeechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int eventType, Bundle params) {}

                @Override
                public void onError(int error) {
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
        });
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
    public void onDestroy() {
        JarvisNotificationListenerService.setCallback(null);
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
        public boolean startAlarmSound() {
            runOnUiThread(MainActivity.this::startAlarmInternal);
            return true;
        }

        @JavascriptInterface
        public void stopAlarmSound() {
            runOnUiThread(MainActivity.this::stopAlarmInternal);
        }

        @JavascriptInterface
        public boolean isAccessibilityAutoSendEnabled() {
            return false;
        }

        @JavascriptInterface
        public boolean openAccessibilitySettings() {
            return false;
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
                String bestName = "";
                String bestPhone = "";
                int bestScore = 0;

                String[] projection = new String[] {
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                };
                try (Cursor cursor = getContentResolver().query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    projection,
                    null,
                    null,
                    null
                )) {
                    if (cursor != null) {
                        int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                        int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                        while (cursor.moveToNext()) {
                            String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                            String rawNum = numIdx >= 0 ? cursor.getString(numIdx) : "";
                            String formatted = normalizePhoneInternational(rawNum);
                            if (name == null || formatted.isEmpty()) continue;

                            String nameLower = name.trim().toLowerCase(Locale.US);
                            String nameNorm = normalize(nameLower);
                            int score = 0;
                            if (nameLower.equals(queryLower) || (!queryNorm.isEmpty() && nameNorm.equals(queryNorm))) {
                                score = 100;
                            } else if (nameLower.startsWith(queryLower) || (!queryNorm.isEmpty() && nameNorm.startsWith(queryNorm))) {
                                score = 85;
                            } else if (nameLower.contains(queryLower) || (!queryNorm.isEmpty() && nameNorm.contains(queryNorm))) {
                                score = 70;
                            }
                            if (score > bestScore) {
                                bestScore = score;
                                bestName = name.trim();
                                bestPhone = formatted;
                            }
                        }
                    }
                }

                if (bestScore > 0 && !bestPhone.isEmpty()) {
                    out.put("found", true);
                    out.put("name", bestName);
                    out.put("phone", bestPhone);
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
            runOnUiThread(() -> {
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak to JARVIS...");
                try {
                    speechLauncher.launch(intent);
                } catch (ActivityNotFoundException e) {
                    dispatchSpeechEvent(null, "not-available");
                }
            });
        }

        @JavascriptInterface
        public void speak(String text) {
            if (!ttsReady || textToSpeech == null || text == null || text.trim().isEmpty()) return;
            runOnUiThread(() -> textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jarvis-tts"));
        }

        @JavascriptInterface
        public void stopSpeaking() {
            if (textToSpeech != null) {
                runOnUiThread(() -> textToSpeech.stop());
            }
        }
    }
}

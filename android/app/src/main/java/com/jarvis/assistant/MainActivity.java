package com.jarvis.assistant;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.Locale;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;
    private ActivityResultLauncher<Intent> speechLauncher;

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
    }

    private void dispatchSpeechEvent(String text, String error) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String jsText = text != null ? JSONObject.quote(text) : "null";
        final String jsError = error != null ? JSONObject.quote(error) : "null";
        final String script = "window.dispatchEvent(new CustomEvent('jarvis-native-speech', { detail: { text: " + jsText + ", error: " + jsError + " } }));";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(script, null));
    }

    @Override
    public void onDestroy() {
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
        public boolean openExternal(String rawUrl) {
            if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
            final String url = rawUrl.trim();
            final String lower = url.toLowerCase(Locale.US);
            if (!(lower.startsWith("https://") || lower.startsWith("http://") || lower.startsWith("mailto:") || lower.startsWith("tel:") || lower.startsWith("whatsapp://") || lower.startsWith("tg://"))) {
                return false;
            }
            try {
                if (lower.startsWith("https://web.whatsapp.com")) {
                    Intent waIntent = getPackageManager().getLaunchIntentForPackage("com.whatsapp");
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

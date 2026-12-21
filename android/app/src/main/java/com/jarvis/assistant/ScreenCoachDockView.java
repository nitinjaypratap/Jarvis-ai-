package com.jarvis.assistant;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Sleek rounded (24dp) translucent dark-glass Floating Command Dock (#EB0B1220 at ~92% opacity,
 * 1dp glowing #00E5FF border) for JARVIS Screen Coach:
 * - Header row: Mini orb + live status pill + tappable Model badge ("Hydrogen"/"Helium") + Close (×)
 * - Live Voice Input Bar: Glowing Mic button + real RMS waveform + EditText + crisp Send button
 * - Horizontal scrollable Quick Suggestion Chips
 * - Compact AI Result Card (4-line max scrollable text + Speak / Re-show Highlight / Follow-up / Dismiss)
 * - Explicit Error Card with exact reason + 1-tap Retry button (zero silent failures)
 */
public final class ScreenCoachDockView extends FrameLayout {

    public interface DockCallbacks {
        void onSubmitPrompt(String prompt);
        void onToggleMic();
        void onToggleModel();
        void onSpeakReply();
        void onReshowHighlight();
        void onFollowUp();
        void onRetry();
        void onDismiss();
    }

    private static final String[][] QUICK_CHIPS = new String[][] {
        { "♟ Next move", "Suggest the best next move on this screen with exact highlight coordinates." },
        { "👆 What to tap?", "What should I tap next on this screen? Highlight the target button." },
        { "💡 Explain screen", "Explain what is visible on this screen and what I can do here." },
        { "✨ Best option", "Pick the best option visible on this screen and highlight it." },
        { "🔎 Summarize", "Summarize the important information shown on this screen." },
    };

    private final float density;
    private final DockCallbacks callbacks;

    private final LinearLayout cardContainer;
    private final ScreenCoachOrbView miniOrb;
    private final TextView statusPill;
    private final TextView modelChip;
    private final EditText promptInput;
    private final FrameLayout micButton;
    private final TextView micIconView;
    private final VoiceWaveformView waveformView;

    // Result card
    private final LinearLayout resultCard;
    private final TextView resultTextView;
    private final TextView fallbackNoticeView;
    private final TextView reshowPill;
    private final TextView fallbackRetryPill;

    // Error card
    private final LinearLayout errorCard;
    private final TextView errorMessageView;
    private final TextView retryButton;

    public ScreenCoachDockView(Context context, DockCallbacks callbacks) {
        super(context);
        this.callbacks = callbacks;
        this.density = context.getResources().getDisplayMetrics().density;

        setFocusableInTouchMode(true);
        setPadding(dp(12), dp(8), dp(12), dp(12));

        // Main 24dp glassmorphic panel (#EB0B1220 = ~92% opacity #0B1220, 1dp cyan border)
        cardContainer = new LinearLayout(context);
        cardContainer.setOrientation(LinearLayout.VERTICAL);
        cardContainer.setPadding(dp(14), dp(12), dp(14), dp(12));
        cardContainer.setElevation(14f * density);

        GradientDrawable dockBg = new GradientDrawable();
        dockBg.setColor(Color.argb(235, 11, 18, 32));
        dockBg.setCornerRadius(dp(24));
        dockBg.setStroke(Math.max(1, dp(1)), Color.argb(175, 0, 229, 255));
        cardContainer.setBackground(dockBg);

        // 1. HEADER ROW
        LinearLayout headerRow = new LinearLayout(context);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);

        miniOrb = new ScreenCoachOrbView(context);
        LinearLayout.LayoutParams orbLp = new LinearLayout.LayoutParams(dp(26), dp(26));
        orbLp.rightMargin = dp(8);
        headerRow.addView(miniOrb, orbLp);

        statusPill = new TextView(context);
        statusPill.setText("Ready");
        statusPill.setTextSize(11.5f);
        statusPill.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        statusPill.setPadding(dp(9), dp(4), dp(9), dp(4));
        styleStatusPill(ScreenCoachOrbView.OrbVisualState.READY, "Ready");
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        headerRow.addView(statusPill, statusLp);

        View spacer = new View(context);
        headerRow.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));

        modelChip = new TextView(context);
        modelChip.setText("Helium");
        modelChip.setTextSize(11f);
        modelChip.setTypeface(Typeface.create(Typeface.MONOSPACE, Typeface.BOLD));
        modelChip.setTextColor(Color.rgb(125, 249, 255));
        modelChip.setPadding(dp(10), dp(4), dp(10), dp(4));
        GradientDrawable modelBg = new GradientDrawable();
        modelBg.setColor(Color.argb(210, 15, 29, 52));
        modelBg.setCornerRadius(dp(99));
        modelBg.setStroke(Math.max(1, dp(1)), Color.argb(140, 41, 121, 255));
        modelChip.setBackground(modelBg);
        modelChip.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onToggleModel();
        });
        LinearLayout.LayoutParams modelLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        modelLp.rightMargin = dp(8);
        headerRow.addView(modelChip, modelLp);

        TextView closeBtn = new TextView(context);
        closeBtn.setText("×");
        closeBtn.setTextSize(17f);
        closeBtn.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        closeBtn.setTextColor(Color.rgb(186, 230, 253));
        closeBtn.setGravity(Gravity.CENTER);
        GradientDrawable closeBg = new GradientDrawable();
        closeBg.setShape(GradientDrawable.OVAL);
        closeBg.setColor(Color.argb(190, 20, 32, 54));
        closeBg.setStroke(Math.max(1, dp(1)), Color.argb(110, 148, 163, 184));
        closeBtn.setBackground(closeBg);
        closeBtn.setOnClickListener(v -> {
            hideKeyboard();
            if (this.callbacks != null) this.callbacks.onDismiss();
        });
        headerRow.addView(closeBtn, new LinearLayout.LayoutParams(dp(28), dp(28)));

        cardContainer.addView(headerRow, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        // 2. AI RESULT CARD (hidden until response arrives)
        resultCard = new LinearLayout(context);
        resultCard.setOrientation(LinearLayout.VERTICAL);
        resultCard.setPadding(dp(12), dp(10), dp(12), dp(10));
        resultCard.setVisibility(View.GONE);
        GradientDrawable resBg = new GradientDrawable();
        resBg.setColor(Color.argb(210, 8, 22, 42));
        resBg.setCornerRadius(dp(16));
        resBg.setStroke(Math.max(1, dp(1)), Color.argb(130, 0, 229, 255));
        resultCard.setBackground(resBg);

        ScrollView resultScroll = new ScrollView(context);
        resultScroll.setVerticalScrollBarEnabled(true);
        resultTextView = new TextView(context);
        resultTextView.setTextSize(13f);
        resultTextView.setTextColor(Color.rgb(226, 244, 255));
        resultTextView.setLineSpacing(2f * density, 1.15f);
        resultScroll.addView(resultTextView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        resultCard.addView(resultScroll, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(78)
        ));

        fallbackNoticeView = new TextView(context);
        fallbackNoticeView.setText("Plain-text fallback (highlight coordinates unavailable)");
        fallbackNoticeView.setTextSize(10.5f);
        fallbackNoticeView.setTextColor(Color.rgb(252, 211, 77));
        fallbackNoticeView.setPadding(0, dp(4), 0, 0);
        fallbackNoticeView.setVisibility(View.GONE);
        resultCard.addView(fallbackNoticeView);

        HorizontalScrollView actionsScroll = new HorizontalScrollView(context);
        actionsScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout actionsRow = new LinearLayout(context);
        actionsRow.setOrientation(LinearLayout.HORIZONTAL);
        actionsRow.setPadding(0, dp(8), 0, 0);

        TextView speakPill = buildActionPill("🔊 Speak", false);
        speakPill.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onSpeakReply();
        });
        actionsRow.addView(speakPill, pillMargins());

        reshowPill = buildActionPill("🎯 Re-show Highlight", true);
        reshowPill.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onReshowHighlight();
        });
        actionsRow.addView(reshowPill, pillMargins());

        fallbackRetryPill = buildActionPill("↻ Retry", true);
        fallbackRetryPill.setVisibility(View.GONE);
        fallbackRetryPill.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onRetry();
        });
        actionsRow.addView(fallbackRetryPill, pillMargins());

        TextView followPill = buildActionPill("💬 Follow-up", false);
        followPill.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onFollowUp();
            focusInputForFollowUp();
        });
        actionsRow.addView(followPill, pillMargins());

        TextView dismissPill = buildActionPill("✕ Dismiss", false);
        dismissPill.setOnClickListener(v -> {
            hideKeyboard();
            if (this.callbacks != null) this.callbacks.onDismiss();
        });
        actionsRow.addView(dismissPill, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        actionsScroll.addView(actionsRow);
        resultCard.addView(actionsScroll, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        LinearLayout.LayoutParams resLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        resLp.topMargin = dp(10);
        cardContainer.addView(resultCard, resLp);

        // 3. ERROR CARD (hidden unless error occurs)
        errorCard = new LinearLayout(context);
        errorCard.setOrientation(LinearLayout.HORIZONTAL);
        errorCard.setGravity(Gravity.CENTER_VERTICAL);
        errorCard.setPadding(dp(12), dp(10), dp(12), dp(10));
        errorCard.setVisibility(View.GONE);
        GradientDrawable errBg = new GradientDrawable();
        errBg.setColor(Color.argb(220, 48, 16, 24));
        errBg.setCornerRadius(dp(16));
        errBg.setStroke(Math.max(1, dp(1)), Color.argb(175, 255, 82, 82));
        errorCard.setBackground(errBg);

        errorMessageView = new TextView(context);
        errorMessageView.setTextSize(12f);
        errorMessageView.setTextColor(Color.rgb(254, 202, 202));
        errorMessageView.setMaxLines(4);
        errorMessageView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams errTxtLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        errTxtLp.rightMargin = dp(10);
        errorCard.addView(errorMessageView, errTxtLp);

        retryButton = new TextView(context);
        retryButton.setText("Retry");
        retryButton.setTextSize(12f);
        retryButton.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        retryButton.setTextColor(Color.rgb(6, 12, 24));
        retryButton.setPadding(dp(14), dp(7), dp(14), dp(7));
        GradientDrawable retryBg = new GradientDrawable();
        retryBg.setColor(Color.rgb(0, 229, 255));
        retryBg.setCornerRadius(dp(99));
        retryButton.setBackground(retryBg);
        retryButton.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onRetry();
        });
        errorCard.addView(retryButton);

        LinearLayout.LayoutParams errLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        errLp.topMargin = dp(10);
        cardContainer.addView(errorCard, errLp);

        // 4. QUICK SUGGESTION CHIPS
        HorizontalScrollView chipsScroll = new HorizontalScrollView(context);
        chipsScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout chipsRow = new LinearLayout(context);
        chipsRow.setOrientation(LinearLayout.HORIZONTAL);
        for (int i = 0; i < QUICK_CHIPS.length; i++) {
            final String label = QUICK_CHIPS[i][0];
            final String prompt = QUICK_CHIPS[i][1];
            TextView chip = new TextView(context);
            chip.setText(label);
            chip.setTextSize(11.5f);
            chip.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
            chip.setTextColor(Color.rgb(207, 250, 254));
            chip.setPadding(dp(11), dp(6), dp(11), dp(6));
            GradientDrawable chipBg = new GradientDrawable();
            chipBg.setColor(Color.argb(200, 14, 27, 48));
            chipBg.setCornerRadius(dp(99));
            chipBg.setStroke(Math.max(1, dp(1)), Color.argb(115, 0, 229, 255));
            chip.setBackground(chipBg);
            chip.setOnClickListener(v -> {
                hideKeyboard();
                if (this.callbacks != null) {
                    this.callbacks.onSubmitPrompt(prompt);
                }
            });
            LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            );
            if (i < QUICK_CHIPS.length - 1) cp.rightMargin = dp(7);
            chipsRow.addView(chip, cp);
        }
        chipsScroll.addView(chipsRow);
        LinearLayout.LayoutParams chipsLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        chipsLp.topMargin = dp(10);
        cardContainer.addView(chipsScroll, chipsLp);

        // 5. LIVE VOICE INPUT BAR
        LinearLayout inputBar = new LinearLayout(context);
        inputBar.setOrientation(LinearLayout.HORIZONTAL);
        inputBar.setGravity(Gravity.CENTER_VERTICAL);
        inputBar.setPadding(dp(6), dp(5), dp(6), dp(5));
        GradientDrawable barBg = new GradientDrawable();
        barBg.setColor(Color.argb(225, 6, 11, 22));
        barBg.setCornerRadius(dp(18));
        barBg.setStroke(Math.max(1, dp(1)), Color.argb(110, 41, 121, 255));
        inputBar.setBackground(barBg);

        micButton = new FrameLayout(context);
        GradientDrawable micBg = new GradientDrawable();
        micBg.setShape(GradientDrawable.OVAL);
        micBg.setColor(Color.argb(220, 0, 120, 160));
        micBg.setStroke(Math.max(1, dp(1)), Color.rgb(0, 229, 255));
        micButton.setBackground(micBg);

        micIconView = new TextView(context);
        micIconView.setText("🎙");
        micIconView.setTextSize(14f);
        micIconView.setGravity(Gravity.CENTER);
        micButton.addView(micIconView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        micButton.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onToggleMic();
        });
        inputBar.addView(micButton, new LinearLayout.LayoutParams(dp(36), dp(36)));

        waveformView = new VoiceWaveformView(context);
        waveformView.setVisibility(View.GONE);
        LinearLayout.LayoutParams waveLp = new LinearLayout.LayoutParams(dp(30), dp(22));
        waveLp.leftMargin = dp(6);
        inputBar.addView(waveformView, waveLp);

        promptInput = new EditText(context);
        promptInput.setHint("Ask about this screen…");
        promptInput.setHintTextColor(Color.argb(150, 148, 163, 184));
        promptInput.setTextColor(Color.rgb(241, 245, 249));
        promptInput.setTextSize(13f);
        promptInput.setBackgroundColor(Color.TRANSPARENT);
        promptInput.setSingleLine(true);
        promptInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        promptInput.setImeOptions(EditorInfo.IME_ACTION_SEND);
        promptInput.setPadding(dp(10), dp(6), dp(8), dp(6));
        promptInput.setOnEditorActionListener((v, actionId, event) -> {
            boolean enterPressed = event != null
                && event.getKeyCode() == KeyEvent.KEYCODE_ENTER
                && event.getAction() == KeyEvent.ACTION_DOWN;
            if (actionId == EditorInfo.IME_ACTION_SEND || enterPressed) {
                submitTypedInput();
                return true;
            }
            return false;
        });
        LinearLayout.LayoutParams editLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        inputBar.addView(promptInput, editLp);

        TextView sendBtn = new TextView(context);
        sendBtn.setText("➤");
        sendBtn.setTextSize(15f);
        sendBtn.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        sendBtn.setTextColor(Color.rgb(6, 12, 24));
        sendBtn.setGravity(Gravity.CENTER);
        GradientDrawable sendBg = new GradientDrawable();
        sendBg.setShape(GradientDrawable.OVAL);
        sendBg.setColor(Color.rgb(0, 229, 255));
        sendBtn.setBackground(sendBg);
        sendBtn.setOnClickListener(v -> submitTypedInput());
        inputBar.addView(sendBtn, new LinearLayout.LayoutParams(dp(34), dp(34)));

        LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        barLp.topMargin = dp(10);
        cardContainer.addView(inputBar, barLp);

        addView(cardContainer, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
            if (callbacks != null) callbacks.onDismiss();
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    public void setStatus(ScreenCoachOrbView.OrbVisualState state, String label) {
        miniOrb.setVisualState(state);
        styleStatusPill(state, label);

        boolean listening = state == ScreenCoachOrbView.OrbVisualState.LISTENING;
        waveformView.setVisibility(listening ? View.VISIBLE : View.GONE);
        GradientDrawable micBg = new GradientDrawable();
        micBg.setShape(GradientDrawable.OVAL);
        if (listening) {
            micBg.setColor(Color.argb(240, 0, 184, 212));
            micBg.setStroke(dp(2), Color.WHITE);
        } else {
            micBg.setColor(Color.argb(210, 15, 36, 62));
            micBg.setStroke(Math.max(1, dp(1)), Color.argb(165, 0, 229, 255));
        }
        micButton.setBackground(micBg);
    }

    public void setModelName(String modelId) {
        String clean = modelId == null ? "" : modelId.toLowerCase();
        if (clean.contains("hydrogen")) {
            modelChip.setText("Hydrogen");
        } else if (clean.contains("helium")) {
            modelChip.setText("Helium");
        } else if (!clean.isEmpty()) {
            modelChip.setText(clean.replace("gemini-", ""));
        } else {
            modelChip.setText("Helium");
        }
    }

    public void updateMicRms(float rmsDb) {
        float norm = Math.max(0.08f, Math.min(1f, (rmsDb + 2f) / 12f));
        miniOrb.setVoiceRmsNormalized(norm);
        waveformView.pushLevel(norm);
    }

    public void setPromptDraft(String text) {
        if (text != null) {
            promptInput.setText(text);
            promptInput.setSelection(text.length());
        }
    }

    public void showResult(String spokenReply, boolean hasHighlights, boolean structuredJson) {
        errorCard.setVisibility(View.GONE);
        resultCard.setVisibility(View.VISIBLE);
        resultTextView.setText(spokenReply != null ? spokenReply : "");
        reshowPill.setVisibility(hasHighlights ? View.VISIBLE : View.GONE);
        fallbackNoticeView.setVisibility(structuredJson ? View.GONE : View.VISIBLE);
        fallbackRetryPill.setVisibility(structuredJson ? View.GONE : View.VISIBLE);
    }

    public void showError(String message) {
        resultCard.setVisibility(View.GONE);
        errorCard.setVisibility(View.VISIBLE);
        errorMessageView.setText(
            (message != null && !message.trim().isEmpty())
                ? message.trim()
                : "Screen Coach encountered an error. Tap Retry."
        );
    }

    public void clearCards() {
        resultCard.setVisibility(View.GONE);
        errorCard.setVisibility(View.GONE);
    }

    public void focusInputForFollowUp() {
        promptInput.setText("");
        promptInput.requestFocus();
        InputMethodManager imm = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.showSoftInput(promptInput, InputMethodManager.SHOW_IMPLICIT);
        }
    }

    public void destroy() {
        miniOrb.stopAnimations();
        hideKeyboard();
    }

    private void submitTypedInput() {
        String text = promptInput.getText() != null ? promptInput.getText().toString().trim() : "";
        if (text.isEmpty()) {
            text = "Analyze this screen and guide my next best tap or move.";
        }
        hideKeyboard();
        if (callbacks != null) {
            callbacks.onSubmitPrompt(text);
        }
    }

    private void hideKeyboard() {
        try {
            InputMethodManager imm = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.hideSoftInputFromWindow(promptInput.getWindowToken(), 0);
            }
        } catch (Exception ignored) {
            // Ignore IME teardown error
        }
    }

    private void styleStatusPill(ScreenCoachOrbView.OrbVisualState state, String label) {
        statusPill.setText(label != null ? label : "Ready");
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(99));
        if (state == ScreenCoachOrbView.OrbVisualState.ERROR) {
            bg.setColor(Color.argb(190, 69, 18, 26));
            bg.setStroke(Math.max(1, dp(1)), Color.argb(170, 255, 82, 82));
            statusPill.setTextColor(Color.rgb(254, 202, 202));
        } else if (state == ScreenCoachOrbView.OrbVisualState.PAUSED) {
            bg.setColor(Color.argb(190, 66, 36, 10));
            bg.setStroke(Math.max(1, dp(1)), Color.argb(170, 245, 158, 11));
            statusPill.setTextColor(Color.rgb(253, 230, 138));
        } else if (state == ScreenCoachOrbView.OrbVisualState.LISTENING || state == ScreenCoachOrbView.OrbVisualState.THINKING) {
            bg.setColor(Color.argb(200, 8, 42, 68));
            bg.setStroke(Math.max(1, dp(1)), Color.rgb(0, 229, 255));
            statusPill.setTextColor(Color.rgb(165, 243, 252));
        } else {
            bg.setColor(Color.argb(195, 12, 34, 52));
            bg.setStroke(Math.max(1, dp(1)), Color.argb(135, 0, 229, 255));
            statusPill.setTextColor(Color.rgb(167, 243, 208));
        }
        statusPill.setBackground(bg);
    }

    private TextView buildActionPill(String label, boolean highlight) {
        TextView tv = new TextView(context());
        tv.setText(label);
        tv.setTextSize(11f);
        tv.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        tv.setPadding(dp(10), dp(5), dp(10), dp(5));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(99));
        if (highlight) {
            bg.setColor(Color.argb(215, 0, 74, 110));
            bg.setStroke(Math.max(1, dp(1)), Color.rgb(0, 229, 255));
            tv.setTextColor(Color.rgb(224, 247, 255));
        } else {
            bg.setColor(Color.argb(195, 18, 30, 52));
            bg.setStroke(Math.max(1, dp(1)), Color.argb(100, 148, 163, 184));
            tv.setTextColor(Color.rgb(203, 213, 225));
        }
        tv.setBackground(bg);
        return tv;
    }

    private Context context() {
        return getContext();
    }

    private LinearLayout.LayoutParams pillMargins() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        lp.rightMargin = dp(6);
        return lp;
    }

    private int dp(int val) {
        return Math.round(val * density);
    }

    /**
     * Compact 5-bar real-time voice level meter fed from SpeechRecognizer.onRmsChanged.
     */
    private static final class VoiceWaveformView extends View {
        private final Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float[] levels = new float[] { 0.2f, 0.35f, 0.5f, 0.35f, 0.2f };
        private final RectF barRect = new RectF();

        VoiceWaveformView(Context context) {
            super(context);
            barPaint.setColor(Color.rgb(0, 229, 255));
            barPaint.setStyle(Paint.Style.FILL);
        }

        void pushLevel(float norm) {
            levels[0] = levels[1];
            levels[1] = levels[2];
            levels[2] = norm;
            levels[3] = Math.max(0.15f, norm * 0.78f);
            levels[4] = Math.max(0.12f, norm * 0.52f);
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;
            float gap = w / 9f;
            float barW = gap;
            for (int i = 0; i < 5; i++) {
                float bh = Math.max(barW, h * levels[i]);
                float x = i * (barW + gap);
                float top = (h - bh) * 0.5f;
                barRect.set(x, top, x + barW, top + bh);
                canvas.drawRoundRect(barRect, barW * 0.5f, barW * 0.5f, barPaint);
            }
        }
    }
}

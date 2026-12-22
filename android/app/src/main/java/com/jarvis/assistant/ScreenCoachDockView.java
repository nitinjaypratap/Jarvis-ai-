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
 * 1dp glowing #00E5FF border) for JARVIS Screen Coach & Action Agent:
 * - Header row: Mini orb + live status pill + Model badge ("Hydrogen"/"Helium") + Close (×)
 * - Control Mode toggle: "Guide Only" (highlights only) vs "Auto-Control" (autonomous taps/typing/nav)
 * - Live Voice Input Bar: Glowing Mic button + real RMS waveform + EditText + crisp Send button
 * - Horizontal scrollable Quick Suggestion Chips
 * - Compact AI Result Card (scrollable text + Speak / Re-show Highlight / Follow-up / Dismiss)
 * - Inline Confirmation / Safety Approval Card (Approve & Run / Cancel)
 * - Explicit Error Card with exact reason + Retry / Enable Accessibility button
 */
public final class ScreenCoachDockView extends FrameLayout {

    public interface DockCallbacks {
        void onSubmitPrompt(String prompt);
        void onToggleMic();
        void onToggleModel();
        void onSelectControlMode(String mode);
        void onApprovePendingAction();
        void onRejectPendingAction();
        void onOpenAccessibilitySettings();
        void onSpeakReply();
        void onReshowHighlight();
        void onFollowUp();
        void onRetry();
        void onDismiss();
    }

    private static final String[][] GUIDE_CHIPS = new String[][] {
        { "♟ Next move", "Suggest the best next move on this screen with exact highlight coordinates." },
        { "👆 What to tap?", "What should I tap next on this screen? Highlight the target button." },
        { "💡 Explain screen", "Explain what is visible on this screen and what I can do here." },
        { "✨ Best option", "Pick the best option visible on this screen and highlight it." },
        { "🔎 Summarize", "Summarize the important information shown on this screen." },
    };

    private static final String[][] AUTO_CHIPS = new String[][] {
        { "▶ YouTube AI news", "Open YouTube and search latest AI news" },
        { "🌐 Search Chrome", "Open Chrome and search top tech headlines" },
        { "⚙ Wi-Fi Settings", "Open Settings and go to Wi-Fi" },
        { "⬇ Scroll down", "Scroll down to see more options on this screen" },
    };

    private final float density;
    private final DockCallbacks callbacks;

    private final LinearLayout cardContainer;
    private final ScreenCoachOrbView miniOrb;
    private final TextView statusPill;
    private final TextView modelChip;
    private final TextView guideModeBtn;
    private final TextView autoModeBtn;
    private final LinearLayout chipsRow;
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

    // Inline approval / safety card
    private final LinearLayout approvalCard;
    private final TextView approvalTitleView;
    private final TextView approvalReasonView;
    private final TextView approveActionBtn;
    private final TextView cancelActionBtn;

    // Error card
    private final LinearLayout errorCard;
    private final TextView errorMessageView;
    private final TextView retryButton;
    private final TextView accessibilityFixButton;

    private String currentControlMode = SettingsRepository.CONTROL_MODE_GUIDE;

    public ScreenCoachDockView(Context context, DockCallbacks callbacks) {
        super(context);
        this.callbacks = callbacks;
        this.density = context.getResources().getDisplayMetrics().density;

        setFocusableInTouchMode(true);
        setPadding(dp(12), dp(8), dp(12), dp(12));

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
        headerRow.addView(statusPill, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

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

        // 1B. MODE SWITCHER ROW ("Guide Only" vs "Auto-Control")
        LinearLayout modeRow = new LinearLayout(context);
        modeRow.setOrientation(LinearLayout.HORIZONTAL);
        modeRow.setGravity(Gravity.CENTER_VERTICAL);
        modeRow.setPadding(dp(3), dp(3), dp(3), dp(3));
        GradientDrawable modeShellBg = new GradientDrawable();
        modeShellBg.setColor(Color.argb(215, 7, 13, 25));
        modeShellBg.setCornerRadius(dp(99));
        modeShellBg.setStroke(Math.max(1, dp(1)), Color.argb(95, 56, 189, 248));
        modeRow.setBackground(modeShellBg);

        guideModeBtn = new TextView(context);
        guideModeBtn.setText("👁 Guide Only");
        guideModeBtn.setTextSize(11f);
        guideModeBtn.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        guideModeBtn.setGravity(Gravity.CENTER);
        guideModeBtn.setPadding(dp(10), dp(6), dp(10), dp(6));
        guideModeBtn.setOnClickListener(v -> {
            if (this.callbacks != null) {
                this.callbacks.onSelectControlMode(SettingsRepository.CONTROL_MODE_GUIDE);
            }
        });

        autoModeBtn = new TextView(context);
        autoModeBtn.setText("⚡ Auto-Control");
        autoModeBtn.setTextSize(11f);
        autoModeBtn.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        autoModeBtn.setGravity(Gravity.CENTER);
        autoModeBtn.setPadding(dp(10), dp(6), dp(10), dp(6));
        autoModeBtn.setOnClickListener(v -> {
            if (this.callbacks != null) {
                this.callbacks.onSelectControlMode(SettingsRepository.CONTROL_MODE_AUTO);
            }
        });

        modeRow.addView(guideModeBtn, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        modeRow.addView(autoModeBtn, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        LinearLayout.LayoutParams modeLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        modeLp.topMargin = dp(8);
        cardContainer.addView(modeRow, modeLp);

        // 2. INLINE ACTION APPROVAL / SAFETY GUARDRAIL CARD
        approvalCard = new LinearLayout(context);
        approvalCard.setOrientation(LinearLayout.VERTICAL);
        approvalCard.setPadding(dp(12), dp(10), dp(12), dp(10));
        approvalCard.setVisibility(View.GONE);
        GradientDrawable appBg = new GradientDrawable();
        appBg.setColor(Color.argb(225, 38, 25, 10));
        appBg.setCornerRadius(dp(16));
        appBg.setStroke(Math.max(1, dp(1)), Color.argb(190, 251, 191, 36));
        approvalCard.setBackground(appBg);

        approvalTitleView = new TextView(context);
        approvalTitleView.setText("Safety Check · Approval Required");
        approvalTitleView.setTextSize(12f);
        approvalTitleView.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        approvalTitleView.setTextColor(Color.rgb(253, 230, 138));
        approvalCard.addView(approvalTitleView);

        approvalReasonView = new TextView(context);
        approvalReasonView.setTextSize(12.5f);
        approvalReasonView.setTextColor(Color.rgb(254, 243, 199));
        approvalReasonView.setPadding(0, dp(4), 0, dp(8));
        approvalCard.addView(approvalReasonView);

        LinearLayout appBtnsRow = new LinearLayout(context);
        appBtnsRow.setOrientation(LinearLayout.HORIZONTAL);

        approveActionBtn = new TextView(context);
        approveActionBtn.setText("✓ Approve & Run");
        approveActionBtn.setTextSize(11.5f);
        approveActionBtn.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        approveActionBtn.setTextColor(Color.rgb(6, 12, 24));
        approveActionBtn.setPadding(dp(13), dp(6), dp(13), dp(6));
        GradientDrawable okBg = new GradientDrawable();
        okBg.setColor(Color.rgb(0, 229, 255));
        okBg.setCornerRadius(dp(99));
        approveActionBtn.setBackground(okBg);
        approveActionBtn.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onApprovePendingAction();
        });
        LinearLayout.LayoutParams okLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        okLp.rightMargin = dp(8);
        appBtnsRow.addView(approveActionBtn, okLp);

        cancelActionBtn = new TextView(context);
        cancelActionBtn.setText("✕ Cancel & Stop");
        cancelActionBtn.setTextSize(11.5f);
        cancelActionBtn.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        cancelActionBtn.setTextColor(Color.rgb(254, 202, 202));
        cancelActionBtn.setPadding(dp(12), dp(6), dp(12), dp(6));
        GradientDrawable rejBg = new GradientDrawable();
        rejBg.setColor(Color.argb(200, 69, 18, 26));
        rejBg.setCornerRadius(dp(99));
        rejBg.setStroke(Math.max(1, dp(1)), Color.argb(175, 248, 113, 113));
        cancelActionBtn.setBackground(rejBg);
        cancelActionBtn.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onRejectPendingAction();
        });
        appBtnsRow.addView(cancelActionBtn);

        approvalCard.addView(appBtnsRow);

        LinearLayout.LayoutParams approvalLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        approvalLp.topMargin = dp(10);
        cardContainer.addView(approvalCard, approvalLp);

        // 3. AI RESULT CARD (hidden until response arrives)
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

        // 4. ERROR CARD (hidden unless error occurs)
        errorCard = new LinearLayout(context);
        errorCard.setOrientation(LinearLayout.VERTICAL);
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
        errorCard.addView(errorMessageView);

        LinearLayout errBtnsRow = new LinearLayout(context);
        errBtnsRow.setOrientation(LinearLayout.HORIZONTAL);
        errBtnsRow.setPadding(0, dp(8), 0, 0);

        retryButton = new TextView(context);
        retryButton.setText("Retry");
        retryButton.setTextSize(12f);
        retryButton.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        retryButton.setTextColor(Color.rgb(6, 12, 24));
        retryButton.setPadding(dp(14), dp(6), dp(14), dp(6));
        GradientDrawable retryBg = new GradientDrawable();
        retryBg.setColor(Color.rgb(0, 229, 255));
        retryBg.setCornerRadius(dp(99));
        retryButton.setBackground(retryBg);
        retryButton.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onRetry();
        });
        LinearLayout.LayoutParams retryLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        retryLp.rightMargin = dp(8);
        errBtnsRow.addView(retryButton, retryLp);

        accessibilityFixButton = new TextView(context);
        accessibilityFixButton.setText("Enable Accessibility");
        accessibilityFixButton.setTextSize(11.5f);
        accessibilityFixButton.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        accessibilityFixButton.setTextColor(Color.rgb(224, 247, 255));
        accessibilityFixButton.setPadding(dp(12), dp(6), dp(12), dp(6));
        accessibilityFixButton.setVisibility(View.GONE);
        GradientDrawable accBg = new GradientDrawable();
        accBg.setColor(Color.argb(215, 0, 74, 110));
        accBg.setCornerRadius(dp(99));
        accBg.setStroke(Math.max(1, dp(1)), Color.rgb(0, 229, 255));
        accessibilityFixButton.setBackground(accBg);
        accessibilityFixButton.setOnClickListener(v -> {
            if (this.callbacks != null) this.callbacks.onOpenAccessibilitySettings();
        });
        errBtnsRow.addView(accessibilityFixButton);
        errorCard.addView(errBtnsRow);

        LinearLayout.LayoutParams errLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        errLp.topMargin = dp(10);
        cardContainer.addView(errorCard, errLp);

        // 5. QUICK SUGGESTION CHIPS
        HorizontalScrollView chipsScroll = new HorizontalScrollView(context);
        chipsScroll.setHorizontalScrollBarEnabled(false);
        chipsRow = new LinearLayout(context);
        chipsRow.setOrientation(LinearLayout.HORIZONTAL);
        chipsScroll.addView(chipsRow);
        LinearLayout.LayoutParams chipsLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        chipsLp.topMargin = dp(10);
        cardContainer.addView(chipsScroll, chipsLp);

        // 6. LIVE VOICE INPUT BAR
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
        inputBar.addView(promptInput, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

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

        setControlMode(SettingsRepository.CONTROL_MODE_GUIDE);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
            if (callbacks != null) callbacks.onDismiss();
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    public void setControlMode(String mode) {
        boolean isAuto = SettingsRepository.CONTROL_MODE_AUTO.equalsIgnoreCase(mode != null ? mode.trim() : "");
        currentControlMode = isAuto ? SettingsRepository.CONTROL_MODE_AUTO : SettingsRepository.CONTROL_MODE_GUIDE;

        styleModeTab(guideModeBtn, !isAuto, false);
        styleModeTab(autoModeBtn, isAuto, true);

        promptInput.setHint(
            isAuto
                ? "Command JARVIS (e.g. Open YouTube & search AI news)…"
                : "Ask about this screen…"
        );
        populateChips(isAuto ? AUTO_CHIPS : GUIDE_CHIPS);
    }

    private void populateChips(String[][] source) {
        chipsRow.removeAllViews();
        for (int i = 0; i < source.length; i++) {
            final String label = source[i][0];
            final String prompt = source[i][1];
            TextView chip = new TextView(context());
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
            if (i < source.length - 1) cp.rightMargin = dp(7);
            chipsRow.addView(chip, cp);
        }
    }

    private void styleModeTab(TextView tab, boolean active, boolean autoVariant) {
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(99));
        if (active) {
            bg.setColor(autoVariant ? Color.argb(230, 0, 140, 175) : Color.argb(220, 15, 48, 82));
            bg.setStroke(Math.max(1, dp(1)), Color.rgb(0, 229, 255));
            tab.setTextColor(Color.WHITE);
        } else {
            bg.setColor(Color.TRANSPARENT);
            tab.setTextColor(Color.rgb(148, 163, 184));
        }
        tab.setBackground(bg);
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
            modelChip.setText("Hydrogen");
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
        approvalCard.setVisibility(View.GONE);
        resultCard.setVisibility(View.VISIBLE);
        resultTextView.setText(spokenReply != null ? spokenReply : "");
        reshowPill.setVisibility(hasHighlights ? View.VISIBLE : View.GONE);
        fallbackNoticeView.setVisibility(structuredJson ? View.GONE : View.VISIBLE);
        fallbackRetryPill.setVisibility(structuredJson ? View.GONE : View.VISIBLE);
    }

    public void showApprovalCard(String title, String reason, boolean allowApproveButton) {
        errorCard.setVisibility(View.GONE);
        resultCard.setVisibility(View.GONE);
        approvalCard.setVisibility(View.VISIBLE);
        approvalTitleView.setText(
            (title != null && !title.isEmpty()) ? title : "Safety Check · Approval Required"
        );
        approvalReasonView.setText(
            (reason != null && !reason.isEmpty()) ? reason : "Confirm before JARVIS executes this action."
        );
        approveActionBtn.setVisibility(allowApproveButton ? View.VISIBLE : View.GONE);
    }

    public void showPrivacyPaused(String message) {
        resultCard.setVisibility(View.GONE);
        approvalCard.setVisibility(View.GONE);
        errorCard.setVisibility(View.VISIBLE);
        String msg = (message != null && !message.trim().isEmpty())
            ? message.trim()
            : "Screen access paused.";
        errorMessageView.setText(msg);
        retryButton.setText("Resume");
        accessibilityFixButton.setVisibility(View.GONE);
    }

    public void showError(String message) {
        resultCard.setVisibility(View.GONE);
        approvalCard.setVisibility(View.GONE);
        errorCard.setVisibility(View.VISIBLE);
        String msg = (message != null && !message.trim().isEmpty())
            ? message.trim()
            : "Screen Coach encountered an error. Tap Retry.";
        errorMessageView.setText(msg);
        retryButton.setText("Retry");
        boolean mentionsAccessibility = msg.toLowerCase().contains("accessibility");
        accessibilityFixButton.setVisibility(mentionsAccessibility ? View.VISIBLE : View.GONE);
    }

    public void clearCards() {
        resultCard.setVisibility(View.GONE);
        approvalCard.setVisibility(View.GONE);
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
            text = SettingsRepository.CONTROL_MODE_AUTO.equals(currentControlMode)
                ? "Analyze what is on screen and perform the next helpful step."
                : "Analyze this screen and guide my next best tap or move.";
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

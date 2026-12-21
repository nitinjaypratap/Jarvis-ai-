package com.jarvis.assistant;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Compact live floating status bar displayed during autonomous Screen Control execution:
 * Shows "Step X/10: <action>", a Pause/Resume pill, and a big red emergency STOP button.
 */
public final class ScreenCoachAgentBarView extends FrameLayout {

    public interface BarCallbacks {
        void onTogglePause();
        void onEmergencyStop();
    }

    private final float density;
    private final ScreenCoachOrbView miniOrb;
    private final TextView stepStatusText;
    private final TextView pauseButton;

    public ScreenCoachAgentBarView(Context context, BarCallbacks callbacks) {
        super(context);
        this.density = context.getResources().getDisplayMetrics().density;
        setPadding(dp(12), dp(6), dp(12), dp(4));

        LinearLayout bar = new LinearLayout(context);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(10), dp(7), dp(10), dp(7));
        bar.setElevation(12f * density);

        GradientDrawable barBg = new GradientDrawable();
        barBg.setColor(Color.argb(238, 11, 18, 32));
        barBg.setCornerRadius(dp(99));
        barBg.setStroke(Math.max(1, dp(1)), Color.argb(190, 0, 229, 255));
        bar.setBackground(barBg);

        miniOrb = new ScreenCoachOrbView(context);
        miniOrb.setVisualState(ScreenCoachOrbView.OrbVisualState.THINKING);
        LinearLayout.LayoutParams orbLp = new LinearLayout.LayoutParams(dp(22), dp(22));
        orbLp.rightMargin = dp(8);
        bar.addView(miniOrb, orbLp);

        stepStatusText = new TextView(context);
        stepStatusText.setText("Step 1/10: Preparing Action Agent…");
        stepStatusText.setTextSize(11.5f);
        stepStatusText.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        stepStatusText.setTextColor(Color.rgb(224, 247, 255));
        stepStatusText.setSingleLine(true);
        stepStatusText.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams txtLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        txtLp.rightMargin = dp(8);
        bar.addView(stepStatusText, txtLp);

        pauseButton = new TextView(context);
        pauseButton.setText("Pause");
        pauseButton.setTextSize(11f);
        pauseButton.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        pauseButton.setTextColor(Color.rgb(253, 230, 138));
        pauseButton.setPadding(dp(10), dp(5), dp(10), dp(5));
        stylePauseButton(false);
        pauseButton.setOnClickListener(v -> {
            if (callbacks != null) callbacks.onTogglePause();
        });
        LinearLayout.LayoutParams pauseLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        pauseLp.rightMargin = dp(6);
        bar.addView(pauseButton, pauseLp);

        TextView stopButton = new TextView(context);
        stopButton.setText("STOP");
        stopButton.setTextSize(11.5f);
        stopButton.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        stopButton.setTextColor(Color.WHITE);
        stopButton.setPadding(dp(13), dp(5), dp(13), dp(5));
        GradientDrawable stopBg = new GradientDrawable();
        stopBg.setColor(Color.rgb(220, 38, 38));
        stopBg.setCornerRadius(dp(99));
        stopBg.setStroke(Math.max(1, dp(1)), Color.rgb(254, 202, 202));
        stopButton.setBackground(stopBg);
        stopButton.setOnClickListener(v -> {
            if (callbacks != null) callbacks.onEmergencyStop();
        });
        bar.addView(stopButton, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        addView(bar, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
    }

    public void updateProgress(int step, int maxSteps, String statusText, boolean paused) {
        String safeText = (statusText != null && !statusText.trim().isEmpty())
            ? statusText.trim()
            : "Navigating…";
        stepStatusText.setText("Step " + Math.max(1, step) + "/" + Math.max(1, maxSteps) + ": " + safeText);
        miniOrb.setVisualState(
            paused
                ? ScreenCoachOrbView.OrbVisualState.PAUSED
                : ScreenCoachOrbView.OrbVisualState.THINKING
        );
        stylePauseButton(paused);
    }

    public void destroy() {
        miniOrb.stopAnimations();
    }

    private void stylePauseButton(boolean paused) {
        pauseButton.setText(paused ? "Resume" : "Pause");
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(99));
        if (paused) {
            bg.setColor(Color.argb(220, 0, 120, 160));
            bg.setStroke(Math.max(1, dp(1)), Color.rgb(0, 229, 255));
            pauseButton.setTextColor(Color.rgb(224, 247, 255));
        } else {
            bg.setColor(Color.argb(210, 66, 36, 10));
            bg.setStroke(Math.max(1, dp(1)), Color.argb(180, 245, 158, 11));
            pauseButton.setTextColor(Color.rgb(253, 230, 138));
        }
        pauseButton.setBackground(bg);
    }

    private int dp(int val) {
        return Math.round(val * density);
    }
}

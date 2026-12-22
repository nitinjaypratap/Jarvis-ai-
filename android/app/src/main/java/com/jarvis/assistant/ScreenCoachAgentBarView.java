package com.jarvis.assistant;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/**
 * Compact live floating status bar displayed during autonomous Screen Control execution:
 * Shows live phase badge (Planning / Executing / Verifying / Paused / Completed / Failed),
 * current step & task text, progress bar, Pause/Resume toggle, and red emergency STOP button.
 */
public final class ScreenCoachAgentBarView extends FrameLayout {

    public interface BarCallbacks {
        void onTogglePause();
        void onEmergencyStop();
    }

    private final float density;
    private final ScreenCoachOrbView miniOrb;
    private final TextView phaseBadge;
    private final TextView stepStatusText;
    private final ProgressBar progressBar;
    private final TextView pauseButton;

    public ScreenCoachAgentBarView(Context context, BarCallbacks callbacks) {
        super(context);
        this.density = context.getResources().getDisplayMetrics().density;
        setPadding(dp(12), dp(6), dp(12), dp(4));

        LinearLayout outer = new LinearLayout(context);
        outer.setOrientation(LinearLayout.VERTICAL);
        outer.setPadding(dp(10), dp(7), dp(10), dp(6));
        outer.setElevation(12f * density);

        GradientDrawable barBg = new GradientDrawable();
        barBg.setColor(Color.argb(240, 10, 17, 30));
        barBg.setCornerRadius(dp(18));
        barBg.setStroke(Math.max(1, dp(1)), Color.argb(195, 0, 229, 255));
        outer.setBackground(barBg);

        LinearLayout topRow = new LinearLayout(context);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);

        miniOrb = new ScreenCoachOrbView(context);
        miniOrb.setVisualState(ScreenCoachOrbView.OrbVisualState.THINKING);
        LinearLayout.LayoutParams orbLp = new LinearLayout.LayoutParams(dp(22), dp(22));
        orbLp.rightMargin = dp(7);
        topRow.addView(miniOrb, orbLp);

        LinearLayout textCol = new LinearLayout(context);
        textCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams colLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        colLp.rightMargin = dp(8);

        phaseBadge = new TextView(context);
        phaseBadge.setText("PLANNING");
        phaseBadge.setTextSize(9.5f);
        phaseBadge.setTypeface(Typeface.create(Typeface.MONOSPACE, Typeface.BOLD));
        phaseBadge.setTextColor(Color.rgb(0, 229, 255));
        phaseBadge.setSingleLine(true);
        textCol.addView(phaseBadge);

        stepStatusText = new TextView(context);
        stepStatusText.setText("Step 1/10: Preparing Action Agent…");
        stepStatusText.setTextSize(11.5f);
        stepStatusText.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        stepStatusText.setTextColor(Color.rgb(224, 247, 255));
        stepStatusText.setSingleLine(true);
        stepStatusText.setEllipsize(TextUtils.TruncateAt.END);
        textCol.addView(stepStatusText);

        topRow.addView(textCol, colLp);

        pauseButton = new TextView(context);
        pauseButton.setText("Pause");
        pauseButton.setTextSize(11f);
        pauseButton.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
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
        topRow.addView(pauseButton, pauseLp);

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
        topRow.addView(stopButton, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        outer.addView(topRow, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        progressBar = new ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(10);
        progressBar.setProgressTintList(ColorStateList.valueOf(Color.rgb(0, 229, 255)));
        progressBar.setProgressBackgroundTintList(ColorStateList.valueOf(Color.argb(90, 51, 65, 85)));
        LinearLayout.LayoutParams progLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(3)
        );
        progLp.topMargin = dp(5);
        outer.addView(progressBar, progLp);

        addView(outer, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
    }

    public void updateProgress(int step, int maxSteps, String statusText, boolean paused) {
        updateProgressWithPhase(
            paused ? ActionAgentModels.PHASE_PAUSED : ActionAgentModels.PHASE_EXECUTING,
            step,
            maxSteps,
            statusText,
            paused,
            maxSteps > 0 ? Math.round((Math.max(1, step) * 100f) / maxSteps) : 0
        );
    }

    public void updateProgressWithPhase(
        String phase,
        int step,
        int maxSteps,
        String statusText,
        boolean paused,
        int progressPercent
    ) {
        String safePhase = (phase != null && !phase.trim().isEmpty()) ? phase.trim().toUpperCase() : "EXECUTING";
        String safeText = (statusText != null && !statusText.trim().isEmpty())
            ? statusText.trim()
            : "Navigating…";
        phaseBadge.setText(safePhase + " · " + Math.max(1, step) + "/" + Math.max(1, maxSteps));
        stepStatusText.setText(safeText);
        progressBar.setProgress(Math.max(0, Math.min(100, progressPercent)));

        if (ActionAgentModels.PHASE_FAILED.equals(safePhase)) {
            phaseBadge.setTextColor(Color.rgb(252, 165, 165));
            miniOrb.setVisualState(ScreenCoachOrbView.OrbVisualState.ERROR);
        } else if (paused || ActionAgentModels.PHASE_PAUSED.equals(safePhase)) {
            phaseBadge.setTextColor(Color.rgb(253, 224, 71));
            miniOrb.setVisualState(ScreenCoachOrbView.OrbVisualState.PAUSED);
        } else if (ActionAgentModels.PHASE_COMPLETED.equals(safePhase)) {
            phaseBadge.setTextColor(Color.rgb(110, 231, 183));
            miniOrb.setVisualState(ScreenCoachOrbView.OrbVisualState.READY);
        } else {
            phaseBadge.setTextColor(Color.rgb(0, 229, 255));
            miniOrb.setVisualState(ScreenCoachOrbView.OrbVisualState.THINKING);
        }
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

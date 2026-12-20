package com.jarvis.assistant;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.view.View;
import android.view.animation.LinearInterpolator;
import java.util.ArrayList;
import java.util.List;

/**
 * Lightweight, click-through holographic overlay view for JARVIS Visual Coach.
 * Uses Path.FillType.EVEN_ODD for an instant translucent "Spotlight Dim" cutout
 * with zero real-time blur overhead (smooth 60fps on 6GB RAM Android devices).
 */
public final class ScreenCoachOverlayView extends View {

    private final List<ScreenCoachModels.Highlight> highlights = new ArrayList<>();
    private String hintMessage = "";

    private final Paint dimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arrowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arrowHeadPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint badgeBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint badgeTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pillBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pillStrokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pillTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint labelBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint labelTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private final Path dimPath = new Path();
    private final Path arrowPath = new Path();
    private final RectF tempRect = new RectF();

    private float pulsePhase = 0f;
    private ValueAnimator pulseAnimator;
    private final float density;

    public ScreenCoachOverlayView(Context context) {
        super(context);
        this.density = context.getResources().getDisplayMetrics().density;
        setLayerType(LAYER_TYPE_SOFTWARE, null);
        setWillNotDraw(false);

        dimPaint.setColor(Color.argb(122, 2, 6, 23));
        dimPaint.setStyle(Paint.Style.FILL);

        ringPaint.setColor(Color.rgb(34, 211, 238));
        ringPaint.setStyle(Paint.Style.STROKE);
        ringPaint.setStrokeWidth(3.2f * density);

        glowPaint.setColor(Color.argb(110, 0, 240, 255));
        glowPaint.setStyle(Paint.Style.STROKE);
        glowPaint.setStrokeWidth(9f * density);

        arrowPaint.setColor(Color.rgb(0, 240, 255));
        arrowPaint.setStyle(Paint.Style.STROKE);
        arrowPaint.setStrokeWidth(4.5f * density);
        arrowPaint.setStrokeCap(Paint.Cap.ROUND);

        arrowHeadPaint.setColor(Color.rgb(0, 240, 255));
        arrowHeadPaint.setStyle(Paint.Style.FILL);

        badgeBgPaint.setColor(Color.rgb(14, 165, 233));
        badgeBgPaint.setStyle(Paint.Style.FILL);

        badgeTextPaint.setColor(Color.rgb(2, 6, 23));
        badgeTextPaint.setTextSize(13f * density);
        badgeTextPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        badgeTextPaint.setTextAlign(Paint.Align.CENTER);

        pillBgPaint.setColor(Color.argb(232, 8, 16, 30));
        pillBgPaint.setStyle(Paint.Style.FILL);

        pillStrokePaint.setColor(Color.argb(190, 34, 211, 238));
        pillStrokePaint.setStyle(Paint.Style.STROKE);
        pillStrokePaint.setStrokeWidth(1.5f * density);

        pillTextPaint.setColor(Color.rgb(224, 242, 254));
        pillTextPaint.setTextSize(13f * density);
        pillTextPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        pillTextPaint.setTextAlign(Paint.Align.CENTER);

        labelBgPaint.setColor(Color.argb(225, 2, 12, 27));
        labelBgPaint.setStyle(Paint.Style.FILL);

        labelTextPaint.setColor(Color.rgb(103, 232, 249));
        labelTextPaint.setTextSize(11.5f * density);
        labelTextPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        labelTextPaint.setTextAlign(Paint.Align.CENTER);
    }

    public void setCoaching(List<ScreenCoachModels.Highlight> nextHighlights, String spokenReply) {
        highlights.clear();
        if (nextHighlights != null) {
            highlights.addAll(nextHighlights);
        }
        String clean = spokenReply != null ? spokenReply.trim() : "";
        if (clean.length() > 96) {
            clean = clean.substring(0, 93).trim() + "...";
        }
        this.hintMessage = clean;
        startPulse();
        invalidate();
    }

    public void clearOverlay() {
        stopPulse();
        highlights.clear();
        hintMessage = "";
        invalidate();
    }

    private void startPulse() {
        stopPulse();
        pulseAnimator = ValueAnimator.ofFloat(0f, 1f);
        pulseAnimator.setDuration(1100L);
        pulseAnimator.setRepeatCount(ValueAnimator.INFINITE);
        pulseAnimator.setInterpolator(new LinearInterpolator());
        pulseAnimator.addUpdateListener(anim -> {
            pulsePhase = (float) anim.getAnimatedValue();
            invalidate();
        });
        pulseAnimator.start();
    }

    public void stopPulse() {
        if (pulseAnimator != null) {
            pulseAnimator.cancel();
            pulseAnimator = null;
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        stopPulse();
        super.onDetachedFromWindow();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float wave = (float) (0.5 + 0.5 * Math.sin(pulsePhase * Math.PI * 2.0));
        int ringAlpha = 140 + Math.round(115 * wave);
        int glowAlpha = 45 + Math.round(95 * wave);
        ringPaint.setAlpha(ringAlpha);
        glowPaint.setAlpha(glowAlpha);

        // 1. Lightweight Spotlight Dim cutout (no heavy blur)
        if (!highlights.isEmpty()) {
            dimPath.reset();
            dimPath.setFillType(Path.FillType.EVEN_ODD);
            dimPath.addRect(0f, 0f, w, h, Path.Direction.CW);

            for (ScreenCoachModels.Highlight item : highlights) {
                float cx = (item.x / 1000f) * w;
                float cy = (item.y / 1000f) * h;
                float hw = Math.max(24f * density, ((item.width / 1000f) * w) * 0.55f);
                float hh = Math.max(24f * density, ((item.height / 1000f) * h) * 0.55f);

                if (ScreenCoachModels.TYPE_ARROW.equals(item.type)) {
                    float tx = (item.toX / 1000f) * w;
                    float ty = (item.toY / 1000f) * h;
                    float pad = 28f * density;
                    dimPath.addCircle(cx, cy, pad, Path.Direction.CW);
                    dimPath.addCircle(tx, ty, pad, Path.Direction.CW);
                } else if (ScreenCoachModels.TYPE_BOX.equals(item.type)) {
                    tempRect.set(cx - hw, cy - hh, cx + hw, cy + hh);
                    dimPath.addRoundRect(tempRect, 14f * density, 14f * density, Path.Direction.CW);
                } else {
                    float radius = Math.max(hw, hh);
                    dimPath.addCircle(cx, cy, radius, Path.Direction.CW);
                }
            }
            canvas.drawPath(dimPath, dimPaint);
        }

        // 2. Rings, boxes, arrows, and numbered steps
        for (ScreenCoachModels.Highlight item : highlights) {
            float cx = (item.x / 1000f) * w;
            float cy = (item.y / 1000f) * h;
            float hw = Math.max(22f * density, ((item.width / 1000f) * w) * 0.5f);
            float hh = Math.max(22f * density, ((item.height / 1000f) * h) * 0.5f);
            float expand = 5f * density * wave;

            if (ScreenCoachModels.TYPE_ARROW.equals(item.type)) {
                float tx = (item.toX / 1000f) * w;
                float ty = (item.toY / 1000f) * h;
                drawArrow(canvas, cx, cy, tx, ty, expand);
                drawStepBadge(canvas, cx, cy, item.step);
                if (!item.label.isEmpty()) {
                    drawLabelChip(canvas, (cx + tx) * 0.5f, Math.min(cy, ty) - 22f * density, item.label, w);
                }
            } else if (ScreenCoachModels.TYPE_BOX.equals(item.type)) {
                tempRect.set(cx - hw - expand, cy - hh - expand, cx + hw + expand, cy + hh + expand);
                canvas.drawRoundRect(tempRect, 14f * density, 14f * density, glowPaint);
                tempRect.set(cx - hw, cy - hh, cx + hw, cy + hh);
                canvas.drawRoundRect(tempRect, 12f * density, 12f * density, ringPaint);
                if (!item.label.isEmpty()) {
                    drawLabelChip(canvas, cx, cy - hh - 16f * density, item.label, w);
                }
            } else {
                float radius = Math.max(hw, hh);
                canvas.drawCircle(cx, cy, radius + expand, glowPaint);
                canvas.drawCircle(cx, cy, radius, ringPaint);
                if (ScreenCoachModels.TYPE_STEP.equals(item.type)) {
                    drawStepBadge(canvas, cx + radius * 0.72f, cy - radius * 0.72f, item.step);
                }
                if (!item.label.isEmpty()) {
                    drawLabelChip(canvas, cx, cy - radius - 16f * density, item.label, w);
                }
            }
        }

        // 3. Compact top floating hint pill
        if (!hintMessage.isEmpty()) {
            float maxTextWidth = w * 0.82f;
            String display = hintMessage;
            while (display.length() > 16 && pillTextPaint.measureText(display) > maxTextWidth) {
                display = display.substring(0, display.length() - 4).trim() + "...";
            }
            float textW = pillTextPaint.measureText(display);
            float pillW = Math.min(w - 28f * density, textW + 34f * density);
            float pillH = 38f * density;
            float left = (w - pillW) * 0.5f;
            float top = 48f * density;
            tempRect.set(left, top, left + pillW, top + pillH);
            canvas.drawRoundRect(tempRect, pillH * 0.5f, pillH * 0.5f, pillBgPaint);
            canvas.drawRoundRect(tempRect, pillH * 0.5f, pillH * 0.5f, pillStrokePaint);
            Paint.FontMetrics fm = pillTextPaint.getFontMetrics();
            float baseline = top + pillH * 0.5f - (fm.ascent + fm.descent) * 0.5f;
            canvas.drawText(display, w * 0.5f, baseline, pillTextPaint);
        }
    }

    private void drawArrow(Canvas canvas, float sx, float sy, float ex, float ey, float expand) {
        canvas.drawCircle(sx, sy, 14f * density + expand * 0.5f, glowPaint);
        canvas.drawCircle(sx, sy, 12f * density, ringPaint);
        canvas.drawLine(sx, sy, ex, ey, arrowPaint);

        double angle = Math.atan2(ey - sy, ex - sx);
        float headLen = 18f * density;
        double a1 = angle - Math.toRadians(28);
        double a2 = angle + Math.toRadians(28);
        arrowPath.reset();
        arrowPath.moveTo(ex, ey);
        arrowPath.lineTo((float) (ex - headLen * Math.cos(a1)), (float) (ey - headLen * Math.sin(a1)));
        arrowPath.lineTo((float) (ex - headLen * Math.cos(a2)), (float) (ey - headLen * Math.sin(a2)));
        arrowPath.close();
        canvas.drawPath(arrowPath, arrowHeadPaint);
    }

    private void drawStepBadge(Canvas canvas, float cx, float cy, int step) {
        float r = 13f * density;
        canvas.drawCircle(cx, cy, r, badgeBgPaint);
        Paint.FontMetrics fm = badgeTextPaint.getFontMetrics();
        float baseline = cy - (fm.ascent + fm.descent) * 0.5f;
        canvas.drawText(String.valueOf(step), cx, baseline, badgeTextPaint);
    }

    private void drawLabelChip(Canvas canvas, float cx, float cy, String label, int screenW) {
        float textW = labelTextPaint.measureText(label);
        float chipW = textW + 18f * density;
        float chipH = 24f * density;
        float clampedCx = Math.max(chipW * 0.5f + 8f * density, Math.min(screenW - chipW * 0.5f - 8f * density, cx));
        float top = Math.max(96f * density, cy - chipH * 0.5f);
        tempRect.set(clampedCx - chipW * 0.5f, top, clampedCx + chipW * 0.5f, top + chipH);
        canvas.drawRoundRect(tempRect, 8f * density, 8f * density, labelBgPaint);
        canvas.drawRoundRect(tempRect, 8f * density, 8f * density, pillStrokePaint);
        Paint.FontMetrics fm = labelTextPaint.getFontMetrics();
        float baseline = top + chipH * 0.5f - (fm.ascent + fm.descent) * 0.5f;
        canvas.drawText(label, clampedCx, baseline, labelTextPaint);
    }
}

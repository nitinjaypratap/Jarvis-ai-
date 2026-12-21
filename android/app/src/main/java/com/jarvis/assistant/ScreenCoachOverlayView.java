package com.jarvis.assistant;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.view.View;
import android.view.animation.AccelerateInterpolator;
import android.view.animation.LinearInterpolator;
import java.util.ArrayList;
import java.util.List;

/**
 * Hardware-accelerated click-through HUD overlay (no heavy real-time Gaussian blur):
 * - Spotlight Dim: 55% dark vignette with rounded glowing cutouts around highlighted targets
 * - Pulsing Neon Target Ring: double-ring cyan halo + HUD corner brackets
 * - Smooth Animated Arrow: glowing cyan-to-white curved/straight dashed flow + start dot + arrowhead
 * - Numbered Step Badges (1, 2, 3) + compact floating dark-glass label pills clamped inside screen
 * - Smooth fade-out transition on auto-hide timer
 */
public final class ScreenCoachOverlayView extends View {

    private final List<ScreenCoachModels.Highlight> highlights = new ArrayList<>();
    private String hintMessage = "";

    private final Paint dimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint cutoutEdgePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint outerRingPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bracketPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arrowGlowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arrowDashPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arrowStartDotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arrowHeadPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint badgeBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint badgeRingPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint badgeTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pillBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pillStrokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pillTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint labelBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint labelTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private final Path dimPath = new Path();
    private final Path arrowPath = new Path();
    private final Path arrowHeadPath = new Path();
    private final PathMeasure pathMeasure = new PathMeasure();
    private final float[] tanVec = new float[2];
    private final float[] posVec = new float[2];
    private final RectF tempRect = new RectF();

    private float pulsePhase = 0f;
    private float overlayAlpha = 1f;
    private ValueAnimator pulseAnimator;
    private ValueAnimator fadeOutAnimator;
    private final float density;

    public ScreenCoachOverlayView(Context context) {
        super(context);
        this.density = context.getResources().getDisplayMetrics().density;
        setLayerType(LAYER_TYPE_HARDWARE, null);
        setWillNotDraw(false);

        // 55% black vignette
        dimPaint.setColor(Color.argb(140, 2, 6, 23));
        dimPaint.setStyle(Paint.Style.FILL);

        cutoutEdgePaint.setColor(Color.argb(120, 0, 229, 255));
        cutoutEdgePaint.setStyle(Paint.Style.STROKE);
        cutoutEdgePaint.setStrokeWidth(1.5f * density);

        ringPaint.setColor(Color.rgb(0, 229, 255));
        ringPaint.setStyle(Paint.Style.STROKE);
        ringPaint.setStrokeWidth(2.8f * density);

        outerRingPaint.setColor(Color.argb(115, 41, 121, 255));
        outerRingPaint.setStyle(Paint.Style.STROKE);
        outerRingPaint.setStrokeWidth(6.5f * density);

        bracketPaint.setColor(Color.rgb(224, 247, 255));
        bracketPaint.setStyle(Paint.Style.STROKE);
        bracketPaint.setStrokeWidth(2.4f * density);
        bracketPaint.setStrokeCap(Paint.Cap.ROUND);

        arrowGlowPaint.setColor(Color.argb(95, 0, 229, 255));
        arrowGlowPaint.setStyle(Paint.Style.STROKE);
        arrowGlowPaint.setStrokeWidth(9f * density);
        arrowGlowPaint.setStrokeCap(Paint.Cap.ROUND);

        arrowDashPaint.setStyle(Paint.Style.STROKE);
        arrowDashPaint.setStrokeWidth(3.8f * density);
        arrowDashPaint.setStrokeCap(Paint.Cap.ROUND);

        arrowStartDotPaint.setColor(Color.rgb(0, 229, 255));
        arrowStartDotPaint.setStyle(Paint.Style.FILL);

        arrowHeadPaint.setColor(Color.WHITE);
        arrowHeadPaint.setStyle(Paint.Style.FILL);

        badgeBgPaint.setColor(Color.rgb(0, 229, 255));
        badgeBgPaint.setStyle(Paint.Style.FILL);

        badgeRingPaint.setColor(Color.rgb(11, 18, 32));
        badgeRingPaint.setStyle(Paint.Style.STROKE);
        badgeRingPaint.setStrokeWidth(2f * density);

        badgeTextPaint.setColor(Color.rgb(6, 12, 24));
        badgeTextPaint.setTextSize(12.5f * density);
        badgeTextPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        badgeTextPaint.setTextAlign(Paint.Align.CENTER);

        pillBgPaint.setColor(Color.argb(235, 11, 18, 32));
        pillBgPaint.setStyle(Paint.Style.FILL);

        pillStrokePaint.setColor(Color.argb(185, 0, 229, 255));
        pillStrokePaint.setStyle(Paint.Style.STROKE);
        pillStrokePaint.setStrokeWidth(1.25f * density);

        pillTextPaint.setColor(Color.rgb(224, 247, 255));
        pillTextPaint.setTextSize(12.5f * density);
        pillTextPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        pillTextPaint.setTextAlign(Paint.Align.CENTER);

        labelBgPaint.setColor(Color.argb(235, 11, 18, 32));
        labelBgPaint.setStyle(Paint.Style.FILL);

        labelTextPaint.setColor(Color.rgb(125, 249, 255));
        labelTextPaint.setTextSize(11.5f * density);
        labelTextPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        labelTextPaint.setTextAlign(Paint.Align.CENTER);
    }

    public void setCoaching(List<ScreenCoachModels.Highlight> nextHighlights, String spokenReply) {
        cancelFadeOut();
        overlayAlpha = 1f;
        setAlpha(1f);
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

    public void fadeOutAndClear(Runnable onFinished) {
        cancelFadeOut();
        fadeOutAnimator = ValueAnimator.ofFloat(overlayAlpha, 0f);
        fadeOutAnimator.setDuration(280L);
        fadeOutAnimator.setInterpolator(new AccelerateInterpolator());
        fadeOutAnimator.addUpdateListener(anim -> {
            overlayAlpha = (float) anim.getAnimatedValue();
            setAlpha(overlayAlpha);
        });
        fadeOutAnimator.addListener(new AnimatorListenerAdapter() {
            private boolean cancelled = false;

            @Override
            public void onAnimationCancel(Animator animation) {
                cancelled = true;
            }

            @Override
            public void onAnimationEnd(Animator animation) {
                if (!cancelled) {
                    clearOverlay();
                    if (onFinished != null) onFinished.run();
                }
            }
        });
        fadeOutAnimator.start();
    }

    public void clearOverlay() {
        cancelFadeOut();
        stopPulse();
        highlights.clear();
        hintMessage = "";
        overlayAlpha = 1f;
        setAlpha(1f);
        invalidate();
    }

    private void cancelFadeOut() {
        if (fadeOutAnimator != null) {
            fadeOutAnimator.cancel();
            fadeOutAnimator = null;
        }
    }

    private void startPulse() {
        stopPulse();
        pulseAnimator = ValueAnimator.ofFloat(0f, 1f);
        pulseAnimator.setDuration(1250L);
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
        cancelFadeOut();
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
        ringPaint.setAlpha(165 + Math.round(90 * wave));
        outerRingPaint.setAlpha(55 + Math.round(95 * wave));

        // 1. 55% dark vignette Spotlight Dim with glowing rounded cutouts
        if (!highlights.isEmpty()) {
            dimPath.reset();
            dimPath.setFillType(Path.FillType.EVEN_ODD);
            dimPath.addRect(0f, 0f, w, h, Path.Direction.CW);

            for (ScreenCoachModels.Highlight item : highlights) {
                float cx = (item.x / 1000f) * w;
                float cy = (item.y / 1000f) * h;
                float hw = Math.max(26f * density, ((item.width / 1000f) * w) * 0.56f);
                float hh = Math.max(26f * density, ((item.height / 1000f) * h) * 0.56f);

                if (ScreenCoachModels.TYPE_ARROW.equals(item.type)) {
                    float tx = (item.toX / 1000f) * w;
                    float ty = (item.toY / 1000f) * h;
                    float minX = Math.min(cx, tx) - 34f * density;
                    float minY = Math.min(cy, ty) - 34f * density;
                    float maxX = Math.max(cx, tx) + 34f * density;
                    float maxY = Math.max(cy, ty) + 34f * density;
                    tempRect.set(minX, minY, maxX, maxY);
                    dimPath.addRoundRect(tempRect, 26f * density, 26f * density, Path.Direction.CW);
                } else if (ScreenCoachModels.TYPE_BOX.equals(item.type)) {
                    tempRect.set(cx - hw, cy - hh, cx + hw, cy + hh);
                    dimPath.addRoundRect(tempRect, 16f * density, 16f * density, Path.Direction.CW);
                } else {
                    float radius = Math.max(hw, hh);
                    dimPath.addCircle(cx, cy, radius + 6f * density, Path.Direction.CW);
                }
            }
            canvas.drawPath(dimPath, dimPaint);
        }

        // 2. HUD Reticle Rings, Boxes, Animated Arrows, Step Badges, and Label Pills
        for (ScreenCoachModels.Highlight item : highlights) {
            float cx = (item.x / 1000f) * w;
            float cy = (item.y / 1000f) * h;
            float hw = Math.max(22f * density, ((item.width / 1000f) * w) * 0.5f);
            float hh = Math.max(22f * density, ((item.height / 1000f) * h) * 0.5f);
            float expand = 5.5f * density * wave;

            if (ScreenCoachModels.TYPE_ARROW.equals(item.type)) {
                float tx = (item.toX / 1000f) * w;
                float ty = (item.toY / 1000f) * h;
                drawAnimatedArrow(canvas, cx, cy, tx, ty, expand);
                drawStepBadge(canvas, cx - 18f * density, cy - 18f * density, item.step, w, h);
                if (!item.label.isEmpty()) {
                    drawLabelChip(canvas, (cx + tx) * 0.5f, Math.min(cy, ty) - 28f * density, item.label, w, h);
                }
            } else if (ScreenCoachModels.TYPE_BOX.equals(item.type)) {
                tempRect.set(cx - hw - expand, cy - hh - expand, cx + hw + expand, cy + hh + expand);
                canvas.drawRoundRect(tempRect, 16f * density, 16f * density, outerRingPaint);
                tempRect.set(cx - hw, cy - hh, cx + hw, cy + hh);
                canvas.drawRoundRect(tempRect, 14f * density, 14f * density, ringPaint);
                drawCornerBrackets(canvas, cx - hw, cy - hh, cx + hw, cy + hh, 12f * density);
                if (item.step > 0) {
                    drawStepBadge(canvas, cx - hw, cy - hh, item.step, w, h);
                }
                if (!item.label.isEmpty()) {
                    drawLabelChip(canvas, cx, cy - hh - 20f * density, item.label, w, h);
                }
            } else {
                float radius = Math.max(hw, hh);
                canvas.drawCircle(cx, cy, radius + expand, outerRingPaint);
                canvas.drawCircle(cx, cy, radius, ringPaint);
                drawCornerBrackets(
                    canvas,
                    cx - radius - 4f * density,
                    cy - radius - 4f * density,
                    cx + radius + 4f * density,
                    cy + radius + 4f * density,
                    10f * density
                );
                if (ScreenCoachModels.TYPE_STEP.equals(item.type) || highlights.size() > 1) {
                    drawStepBadge(canvas, cx + radius * 0.72f, cy - radius * 0.72f, item.step, w, h);
                }
                if (!item.label.isEmpty()) {
                    drawLabelChip(canvas, cx, cy - radius - 22f * density, item.label, w, h);
                }
            }
        }

        // 3. Compact top HUD status / spoken hint pill when highlights are visible
        if (!hintMessage.isEmpty()) {
            float maxTextWidth = w * 0.80f;
            String display = hintMessage;
            while (display.length() > 16 && pillTextPaint.measureText(display) > maxTextWidth) {
                display = display.substring(0, display.length() - 4).trim() + "...";
            }
            float textW = pillTextPaint.measureText(display);
            float pillW = Math.min(w - 32f * density, textW + 34f * density);
            float pillH = 36f * density;
            float left = (w - pillW) * 0.5f;
            float top = 42f * density;
            tempRect.set(left, top, left + pillW, top + pillH);
            canvas.drawRoundRect(tempRect, pillH * 0.5f, pillH * 0.5f, pillBgPaint);
            canvas.drawRoundRect(tempRect, pillH * 0.5f, pillH * 0.5f, pillStrokePaint);
            Paint.FontMetrics fm = pillTextPaint.getFontMetrics();
            float baseline = top + pillH * 0.5f - (fm.ascent + fm.descent) * 0.5f;
            canvas.drawText(display, w * 0.5f, baseline, pillTextPaint);
        }
    }

    private void drawCornerBrackets(
        Canvas canvas,
        float l,
        float t,
        float r,
        float b,
        float leg
    ) {
        // Top-left
        canvas.drawLine(l, t + leg, l, t, bracketPaint);
        canvas.drawLine(l, t, l + leg, t, bracketPaint);
        // Top-right
        canvas.drawLine(r - leg, t, r, t, bracketPaint);
        canvas.drawLine(r, t, r, t + leg, bracketPaint);
        // Bottom-left
        canvas.drawLine(l, b - leg, l, b, bracketPaint);
        canvas.drawLine(l, b, l + leg, b, bracketPaint);
        // Bottom-right
        canvas.drawLine(r - leg, b, r, b, bracketPaint);
        canvas.drawLine(r, b - leg, r, b, bracketPaint);
    }

    private void drawAnimatedArrow(Canvas canvas, float sx, float sy, float ex, float ey, float expand) {
        float dx = ex - sx;
        float dy = ey - sy;
        float dist = (float) Math.hypot(dx, dy);
        if (dist < 4f) return;

        // Subtle curved arc control point for chess/drag readability
        float nx = -dy / dist;
        float ny = dx / dist;
        float curveOffset = Math.min(34f * density, dist * 0.16f);
        float ctrlX = (sx + ex) * 0.5f + nx * curveOffset;
        float ctrlY = (sy + ey) * 0.5f + ny * curveOffset;

        arrowPath.reset();
        arrowPath.moveTo(sx, sy);
        arrowPath.quadTo(ctrlX, ctrlY, ex, ey);

        canvas.drawCircle(sx, sy, 12f * density + expand * 0.4f, outerRingPaint);
        canvas.drawCircle(sx, sy, 6.5f * density, arrowStartDotPaint);

        canvas.drawPath(arrowPath, arrowGlowPaint);

        arrowDashPaint.setShader(new LinearGradient(
            sx, sy, ex, ey,
            Color.rgb(0, 229, 255),
            Color.WHITE,
            Shader.TileMode.CLAMP
        ));
        float dashOn = 12f * density;
        float dashOff = 8f * density;
        float dashPhase = -(pulsePhase * (dashOn + dashOff) * 2f);
        arrowDashPaint.setPathEffect(new DashPathEffect(new float[] { dashOn, dashOff }, dashPhase));
        canvas.drawPath(arrowPath, arrowDashPaint);

        // Destination reticle dot + arrowhead oriented cleanly along end tangent
        pathMeasure.setPath(arrowPath, false);
        float len = pathMeasure.getLength();
        pathMeasure.getPosTan(len, posVec, tanVec);
        double angle = Math.atan2(tanVec[1], tanVec[0]);

        canvas.drawCircle(ex, ey, 11f * density + expand * 0.3f, outerRingPaint);
        float headLen = 17f * density;
        double a1 = angle - Math.toRadians(28);
        double a2 = angle + Math.toRadians(28);
        arrowHeadPath.reset();
        arrowHeadPath.moveTo(ex, ey);
        arrowHeadPath.lineTo((float) (ex - headLen * Math.cos(a1)), (float) (ey - headLen * Math.sin(a1)));
        arrowHeadPath.lineTo((float) (ex - headLen * Math.cos(a2)), (float) (ey - headLen * Math.sin(a2)));
        arrowHeadPath.close();
        canvas.drawPath(arrowHeadPath, arrowHeadPaint);
    }

    private void drawStepBadge(Canvas canvas, float cx, float cy, int step, int screenW, int screenH) {
        float r = 12.5f * density;
        float safeCx = Math.max(r + 8f * density, Math.min(screenW - r - 8f * density, cx));
        float safeCy = Math.max(r + 8f * density, Math.min(screenH - r - 8f * density, cy));
        canvas.drawCircle(safeCx, safeCy, r, badgeBgPaint);
        canvas.drawCircle(safeCx, safeCy, r, badgeRingPaint);
        Paint.FontMetrics fm = badgeTextPaint.getFontMetrics();
        float baseline = safeCy - (fm.ascent + fm.descent) * 0.5f;
        canvas.drawText(String.valueOf(Math.max(1, step)), safeCx, baseline, badgeTextPaint);
    }

    private void drawLabelChip(Canvas canvas, float cx, float cy, String label, int screenW, int screenH) {
        float textW = labelTextPaint.measureText(label);
        float chipW = Math.min(screenW - 24f * density, textW + 20f * density);
        float chipH = 25f * density;
        float safeCx = Math.max(chipW * 0.5f + 12f * density, Math.min(screenW - chipW * 0.5f - 12f * density, cx));
        float safeTop = Math.max(86f * density, Math.min(screenH - chipH - 28f * density, cy - chipH * 0.5f));
        tempRect.set(safeCx - chipW * 0.5f, safeTop, safeCx + chipW * 0.5f, safeTop + chipH);
        canvas.drawRoundRect(tempRect, 12f * density, 12f * density, labelBgPaint);
        canvas.drawRoundRect(tempRect, 12f * density, 12f * density, pillStrokePaint);
        Paint.FontMetrics fm = labelTextPaint.getFontMetrics();
        float baseline = safeTop + chipH * 0.5f - (fm.ascent + fm.descent) * 0.5f;
        canvas.drawText(label, safeCx, baseline, labelTextPaint);
    }
}

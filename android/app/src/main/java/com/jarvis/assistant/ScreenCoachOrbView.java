package com.jarvis.assistant;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.view.View;
import android.view.animation.LinearInterpolator;

/**
 * 52dp circular dark-glass JARVIS Screen Coach Orb with #00E5FF -> #2979FF neon gradient ring,
 * vector arc-reactor core reticle, and smooth state animations:
 * - READY: soft slow cyan pulse
 * - LISTENING: rhythmic cyan wave rings
 * - THINKING: rotating arc spinner
 * - PAUSED: subtle amber ring
 * - ERROR: amber/red ring with alert badge
 */
public final class ScreenCoachOrbView extends View {

    public enum OrbVisualState {
        READY,
        LISTENING,
        THINKING,
        PAUSED,
        ERROR
    }

    private final float density;
    private OrbVisualState state = OrbVisualState.READY;
    private float phase = 0f;
    private float voiceLevel = 0.2f;
    private ValueAnimator animator;

    private final Paint coreFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint outerGlowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint wavePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint spinnerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint iconPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint errorBadgePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint errorTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private final RectF arcRect = new RectF();
    private final Matrix shaderMatrix = new Matrix();
    private Shader cyanBlueLinearShader;
    private Shader spinnerSweepShader;
    private Shader coreRadialShader;

    public ScreenCoachOrbView(Context context) {
        super(context);
        this.density = context.getResources().getDisplayMetrics().density;
        setLayerType(LAYER_TYPE_HARDWARE, null);
        setWillNotDraw(false);

        coreFillPaint.setStyle(Paint.Style.FILL);

        ringPaint.setStyle(Paint.Style.STROKE);
        ringPaint.setStrokeWidth(2.4f * density);

        outerGlowPaint.setStyle(Paint.Style.STROKE);
        outerGlowPaint.setStrokeWidth(5.5f * density);

        wavePaint.setStyle(Paint.Style.STROKE);
        wavePaint.setStrokeWidth(1.6f * density);
        wavePaint.setColor(Color.rgb(0, 229, 255));

        spinnerPaint.setStyle(Paint.Style.STROKE);
        spinnerPaint.setStrokeWidth(3.0f * density);
        spinnerPaint.setStrokeCap(Paint.Cap.ROUND);

        iconPaint.setStyle(Paint.Style.STROKE);
        iconPaint.setStrokeWidth(1.8f * density);
        iconPaint.setStrokeCap(Paint.Cap.ROUND);
        iconPaint.setColor(Color.rgb(224, 247, 255));

        dotPaint.setStyle(Paint.Style.FILL);
        dotPaint.setColor(Color.rgb(0, 229, 255));

        errorBadgePaint.setStyle(Paint.Style.FILL);
        errorBadgePaint.setColor(Color.rgb(255, 82, 82));

        errorTextPaint.setColor(Color.WHITE);
        errorTextPaint.setTextSize(10f * density);
        errorTextPaint.setTextAlign(Paint.Align.CENTER);
        errorTextPaint.setFakeBoldText(true);

        startLoop(2400L);
    }

    public void setVisualState(OrbVisualState nextState) {
        if (nextState == null) nextState = OrbVisualState.READY;
        if (this.state == nextState) return;
        this.state = nextState;
        if (nextState == OrbVisualState.THINKING) {
            startLoop(950L);
        } else if (nextState == OrbVisualState.LISTENING) {
            startLoop(1100L);
        } else {
            startLoop(2600L);
        }
        invalidate();
    }

    public OrbVisualState getVisualState() {
        return state;
    }

    public void setVoiceRmsNormalized(float normalized) {
        float clamped = Math.max(0.05f, Math.min(1f, normalized));
        if (Math.abs(clamped - this.voiceLevel) > 0.03f) {
            this.voiceLevel = clamped;
            if (state == OrbVisualState.LISTENING) {
                invalidate();
            }
        }
    }

    private void startLoop(long durationMs) {
        stopAnimations();
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(durationMs);
        animator.setRepeatCount(ValueAnimator.INFINITE);
        animator.setInterpolator(new LinearInterpolator());
        animator.addUpdateListener(a -> {
            phase = (float) a.getAnimatedValue();
            invalidate();
        });
        animator.start();
    }

    public void stopAnimations() {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (animator == null) {
            long dur = state == OrbVisualState.THINKING
                ? 950L
                : (state == OrbVisualState.LISTENING ? 1100L : 2600L);
            startLoop(dur);
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        stopAnimations();
        super.onDetachedFromWindow();
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        if (w <= 0 || h <= 0) return;
        float cx = w * 0.5f;
        float cy = h * 0.5f;
        float r = Math.min(w, h) * 0.5f;

        cyanBlueLinearShader = new LinearGradient(
            0f, 0f, w, h,
            Color.rgb(0, 229, 255),
            Color.rgb(41, 121, 255),
            Shader.TileMode.CLAMP
        );
        spinnerSweepShader = new SweepGradient(
            cx, cy,
            new int[] {
                Color.argb(0, 0, 229, 255),
                Color.rgb(0, 229, 255),
                Color.rgb(255, 255, 255),
                Color.argb(0, 41, 121, 255)
            },
            new float[] { 0f, 0.45f, 0.85f, 1f }
        );
        coreRadialShader = new RadialGradient(
            cx, cy - r * 0.18f, r * 0.95f,
            Color.rgb(20, 38, 68),
            Color.rgb(11, 18, 32),
            Shader.TileMode.CLAMP
        );
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float cx = w * 0.5f;
        float cy = h * 0.5f;
        float maxR = Math.min(w, h) * 0.5f;
        float orbR = maxR - 4.5f * density;
        float pulse = (float) (0.5 + 0.5 * Math.sin(phase * Math.PI * 2.0));

        // 1. Subtle outer state aura
        if (state == OrbVisualState.LISTENING) {
            float waveR = orbR + (1.5f + 3.2f * voiceLevel) * density * phase;
            wavePaint.setAlpha(Math.round((1f - phase) * 190f));
            canvas.drawCircle(cx, cy, Math.min(maxR - 1f, waveR), wavePaint);
            outerGlowPaint.setColor(Color.argb(95 + Math.round(90 * pulse), 0, 229, 255));
            canvas.drawCircle(cx, cy, orbR + 1.4f * density, outerGlowPaint);
        } else if (state == OrbVisualState.ERROR) {
            outerGlowPaint.setColor(Color.argb(90 + Math.round(80 * pulse), 255, 82, 82));
            canvas.drawCircle(cx, cy, orbR + 1.2f * density, outerGlowPaint);
        } else if (state == OrbVisualState.PAUSED) {
            outerGlowPaint.setColor(Color.argb(65, 245, 158, 11));
            canvas.drawCircle(cx, cy, orbR + 1.0f * density, outerGlowPaint);
        } else {
            outerGlowPaint.setColor(Color.argb(55 + Math.round(65 * pulse), 0, 229, 255));
            canvas.drawCircle(cx, cy, orbR + 1.2f * density, outerGlowPaint);
        }

        // 2. Dark glass core (#0B1220)
        coreFillPaint.setShader(coreRadialShader);
        if (coreRadialShader == null) {
            coreFillPaint.setColor(Color.rgb(11, 18, 32));
        }
        canvas.drawCircle(cx, cy, orbR, coreFillPaint);

        // 3. Gradient neon border or state border
        if (state == OrbVisualState.ERROR) {
            ringPaint.setShader(null);
            ringPaint.setColor(Color.rgb(255, 110, 64));
        } else if (state == OrbVisualState.PAUSED) {
            ringPaint.setShader(null);
            ringPaint.setColor(Color.rgb(245, 158, 11));
        } else {
            ringPaint.setShader(cyanBlueLinearShader);
            ringPaint.setAlpha(state == OrbVisualState.READY ? 210 + Math.round(45 * pulse) : 255);
        }
        canvas.drawCircle(cx, cy, orbR, ringPaint);

        // 4. Thinking rotating arc spinner
        if (state == OrbVisualState.THINKING && spinnerSweepShader != null) {
            shaderMatrix.setRotate(phase * 360f, cx, cy);
            spinnerSweepShader.setLocalMatrix(shaderMatrix);
            spinnerPaint.setShader(spinnerSweepShader);
            float spinR = orbR - 2.5f * density;
            arcRect.set(cx - spinR, cy - spinR, cx + spinR, cy + spinR);
            canvas.drawArc(arcRect, phase * 360f, 220f, false, spinnerPaint);
        }

        // 5. JARVIS mini arc-reactor / reticle icon
        drawJarvisReticleIcon(canvas, cx, cy, orbR * 0.56f, pulse);

        // 6. Error mini badge
        if (state == OrbVisualState.ERROR) {
            float br = 6.5f * density;
            float bx = cx + orbR * 0.72f;
            float by = cy - orbR * 0.72f;
            canvas.drawCircle(bx, by, br, errorBadgePaint);
            Paint.FontMetrics fm = errorTextPaint.getFontMetrics();
            canvas.drawText("!", bx, by - (fm.ascent + fm.descent) * 0.5f, errorTextPaint);
        }
    }

    private void drawJarvisReticleIcon(Canvas canvas, float cx, float cy, float iconR, float pulse) {
        if (state == OrbVisualState.PAUSED) {
            iconPaint.setColor(Color.rgb(252, 211, 77));
            float barH = iconR * 1.15f;
            float gap = iconR * 0.36f;
            canvas.drawLine(cx - gap, cy - barH * 0.5f, cx - gap, cy + barH * 0.5f, iconPaint);
            canvas.drawLine(cx + gap, cy - barH * 0.5f, cx + gap, cy + barH * 0.5f, iconPaint);
            return;
        }

        int coreColor = state == OrbVisualState.ERROR
            ? Color.rgb(255, 138, 128)
            : Color.rgb(0, 229, 255);

        iconPaint.setColor(Color.argb(230, 224, 247, 255));
        float innerR = iconR * 0.78f;
        arcRect.set(cx - innerR, cy - innerR, cx + innerR, cy + innerR);
        canvas.drawArc(arcRect, -55f, 110f, false, iconPaint);
        canvas.drawArc(arcRect, 125f, 110f, false, iconPaint);

        // 4 subtle cardinal HUD ticks
        float tickStart = iconR * 0.88f;
        float tickEnd = iconR * 1.15f;
        canvas.drawLine(cx, cy - tickStart, cx, cy - tickEnd, iconPaint);
        canvas.drawLine(cx, cy + tickStart, cx, cy + tickEnd, iconPaint);
        canvas.drawLine(cx - tickStart, cy, cx - tickEnd, cy, iconPaint);
        canvas.drawLine(cx + tickStart, cy, cx + tickEnd, cy, iconPaint);

        // Glowing center core dot
        dotPaint.setColor(coreColor);
        float dotR = (3.0f + 0.8f * pulse) * density;
        canvas.drawCircle(cx, cy, dotR, dotPaint);
    }
}

package com.jarvis.assistant;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;

/**
 * MODULE 4: Floating HUD Overlay & User Safety Controls.
 *
 * Minimalist glowing Arc Reactor bubble overlaying other apps:
 * - Pulsing Cyan: Listening to voice & streaming screen.
 * - Pulsing Gold: Autonomous action executing (TAP / SWIPE / TYPE).
 * - Pulsing Red: Paused / Privacy Shield active.
 *
 * Drag smoothly with edge-snapping. Single tap immediately aborts any active accessibility gesture
 * and toggles Privacy Pause.
 */
public final class FloatingAgentOverlay {

    private static final String TAG = "JarvisFloatingOverlay";

    public enum HudState {
        LISTENING_CYAN,
        EXECUTING_GOLD,
        PRIVACY_PAUSED_RED
    }

    public interface OverlayListener {
        void onBubbleTap(HudState currentState);
        void onBubbleLongPress();
    }

    private final Context appContext;
    private final WindowManager windowManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final float density;

    private ArcReactorBubbleView bubbleView;
    private WindowManager.LayoutParams layoutParams;
    private ValueAnimator snapAnimator;
    private boolean attached = false;
    private HudState currentState = HudState.LISTENING_CYAN;
    private OverlayListener listener;

    public FloatingAgentOverlay(Context context) {
        this.appContext = context.getApplicationContext();
        this.windowManager = (WindowManager) appContext.getSystemService(Context.WINDOW_SERVICE);
        this.density = appContext.getResources().getDisplayMetrics().density;
    }

    public void setListener(OverlayListener listener) {
        this.listener = listener;
    }

    public HudState getState() {
        return currentState;
    }

    public boolean isShowing() {
        return attached;
    }

    public void show() {
        mainHandler.post(() -> {
            if (attached) return;
            if (windowManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(appContext)) {
                Log.w(TAG, "SYSTEM_ALERT_WINDOW permission not granted; overlay skipped safely.");
                return;
            }
            try {
                int sizePx = Math.round(56f * density);
                int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;

                layoutParams = new WindowManager.LayoutParams(
                    sizePx,
                    sizePx,
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                    PixelFormat.TRANSLUCENT
                );
                layoutParams.gravity = Gravity.TOP | Gravity.START;
                DisplayMetrics dm = appContext.getResources().getDisplayMetrics();
                layoutParams.x = Math.max(8, dm.widthPixels - sizePx - Math.round(12f * density));
                layoutParams.y = Math.round(dm.heightPixels * 0.34f);

                bubbleView = new ArcReactorBubbleView(appContext);
                bubbleView.setHudState(currentState);
                attachTouchHandler(bubbleView, sizePx);

                windowManager.addView(bubbleView, layoutParams);
                attached = true;
            } catch (Throwable t) {
                Log.e(TAG, "Failed to show FloatingAgentOverlay safely", t);
                attached = false;
                bubbleView = null;
            }
        });
    }

    public void setHudState(HudState state) {
        final HudState next = state != null ? state : HudState.LISTENING_CYAN;
        currentState = next;
        mainHandler.post(() -> {
            if (bubbleView != null) {
                bubbleView.setHudState(next);
            }
        });
    }

    public void setVoiceLevel(float normalized) {
        mainHandler.post(() -> {
            if (bubbleView != null) {
                bubbleView.setVoiceLevel(normalized);
            }
        });
    }

    public void hide() {
        mainHandler.post(() -> {
            if (snapAnimator != null) {
                snapAnimator.cancel();
                snapAnimator = null;
            }
            if (bubbleView != null) {
                bubbleView.stopLoop();
                if (attached && windowManager != null) {
                    try {
                        windowManager.removeViewImmediate(bubbleView);
                    } catch (Throwable ignored) {
                        try {
                            windowManager.removeView(bubbleView);
                        } catch (Throwable ignored2) {}
                    }
                }
                bubbleView = null;
            }
            attached = false;
        });
    }

    private void attachTouchHandler(View view, int sizePx) {
        final int touchSlop = Math.round(8f * density);
        final Runnable longPressRunnable = () -> {
            OverlayListener cb = listener;
            if (cb != null) cb.onBubbleLongPress();
        };

        view.setOnTouchListener(new View.OnTouchListener() {
            float downRawX;
            float downRawY;
            int startX;
            int startY;
            boolean dragged;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (layoutParams == null || windowManager == null) return false;
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        if (snapAnimator != null) snapAnimator.cancel();
                        downRawX = event.getRawX();
                        downRawY = event.getRawY();
                        startX = layoutParams.x;
                        startY = layoutParams.y;
                        dragged = false;
                        mainHandler.postDelayed(longPressRunnable, 650L);
                        return true;

                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - downRawX;
                        float dy = event.getRawY() - downRawY;
                        if (Math.hypot(dx, dy) > touchSlop) {
                            dragged = true;
                            mainHandler.removeCallbacks(longPressRunnable);
                        }
                        if (dragged) {
                            DisplayMetrics dm = appContext.getResources().getDisplayMetrics();
                            layoutParams.x = Math.max(0, Math.min(dm.widthPixels - sizePx, startX + Math.round(dx)));
                            layoutParams.y = Math.max(0, Math.min(dm.heightPixels - sizePx, startY + Math.round(dy)));
                            try {
                                windowManager.updateViewLayout(v, layoutParams);
                            } catch (Throwable ignored) {}
                        }
                        return true;

                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        mainHandler.removeCallbacks(longPressRunnable);
                        if (dragged) {
                            snapToNearestEdge(v, sizePx);
                        } else if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                            // Emergency abort on tap immediately cancels active accessibility gestures!
                            JarvisAccessibilityService svc = JarvisAccessibilityService.getActiveInstance();
                            if (svc != null && currentState == HudState.EXECUTING_GOLD) {
                                svc.abortActiveGestures("Aborted via Floating HUD bubble tap.");
                            }
                            OverlayListener cb = listener;
                            if (cb != null) cb.onBubbleTap(currentState);
                        }
                        return true;

                    default:
                        return false;
                }
            }
        });
    }

    private void snapToNearestEdge(View v, int sizePx) {
        if (layoutParams == null || windowManager == null) return;
        DisplayMetrics dm = appContext.getResources().getDisplayMetrics();
        int margin = Math.round(10f * density);
        int targetX = (layoutParams.x + sizePx / 2 < dm.widthPixels / 2)
            ? margin
            : Math.max(margin, dm.widthPixels - sizePx - margin);

        if (snapAnimator != null) snapAnimator.cancel();
        snapAnimator = ValueAnimator.ofInt(layoutParams.x, targetX);
        snapAnimator.setDuration(220L);
        snapAnimator.setInterpolator(new DecelerateInterpolator());
        snapAnimator.addUpdateListener(anim -> {
            if (!attached || layoutParams == null) return;
            layoutParams.x = (int) anim.getAnimatedValue();
            try {
                windowManager.updateViewLayout(v, layoutParams);
            } catch (Throwable ignored) {}
        });
        snapAnimator.start();
    }

    /**
     * Hardware-accelerated Arc Reactor HUD view with pulsing Cyan / Gold / Red states.
     */
    private static final class ArcReactorBubbleView extends View {
        private final float d;
        private HudState hudState = HudState.LISTENING_CYAN;
        private float phase = 0f;
        private float voiceLevel = 0.25f;
        private ValueAnimator loop;

        private final Paint auraPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint corePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint innerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF arcRect = new RectF();
        private final Matrix matrix = new Matrix();
        private RadialGradient coreGrad;
        private SweepGradient sweepGrad;

        ArcReactorBubbleView(Context context) {
            super(context);
            this.d = context.getResources().getDisplayMetrics().density;
            setLayerType(LAYER_TYPE_HARDWARE, null);

            auraPaint.setStyle(Paint.Style.STROKE);
            auraPaint.setStrokeWidth(4.5f * d);

            corePaint.setStyle(Paint.Style.FILL);

            ringPaint.setStyle(Paint.Style.STROKE);
            ringPaint.setStrokeWidth(2.4f * d);

            arcPaint.setStyle(Paint.Style.STROKE);
            arcPaint.setStrokeWidth(3.0f * d);
            arcPaint.setStrokeCap(Paint.Cap.ROUND);

            innerPaint.setStyle(Paint.Style.FILL);

            startLoop(1500L);
        }

        void setHudState(HudState next) {
            if (this.hudState == next) return;
            this.hudState = next;
            rebuildSweepGradient(getWidth(), getHeight());
            startLoop(next == HudState.EXECUTING_GOLD ? 900L : (next == HudState.PRIVACY_PAUSED_RED ? 1900L : 1400L));
            invalidate();
        }

        void setVoiceLevel(float normalized) {
            voiceLevel = Math.max(0.05f, Math.min(1f, normalized));
        }

        private void startLoop(long durMs) {
            stopLoop();
            loop = ValueAnimator.ofFloat(0f, 1f);
            loop.setDuration(durMs);
            loop.setRepeatCount(ValueAnimator.INFINITE);
            loop.setInterpolator(new LinearInterpolator());
            loop.addUpdateListener(a -> {
                phase = (float) a.getAnimatedValue();
                invalidate();
            });
            loop.start();
        }

        void stopLoop() {
            if (loop != null) {
                loop.cancel();
                loop = null;
            }
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            if (w <= 0 || h <= 0) return;
            float cx = w * 0.5f;
            float cy = h * 0.5f;
            coreGrad = new RadialGradient(
                cx, cy - w * 0.12f, w * 0.45f,
                Color.rgb(18, 34, 62),
                Color.rgb(7, 13, 24),
                Shader.TileMode.CLAMP
            );
            rebuildSweepGradient(w, h);
        }

        private void rebuildSweepGradient(int w, int h) {
            if (w <= 0 || h <= 0) return;
            int accent = resolveAccentColor();
            sweepGrad = new SweepGradient(
                w * 0.5f,
                h * 0.5f,
                new int[] {
                    Color.argb(0, Color.red(accent), Color.green(accent), Color.blue(accent)),
                    accent,
                    Color.WHITE,
                    Color.argb(0, Color.red(accent), Color.green(accent), Color.blue(accent))
                },
                new float[] { 0f, 0.45f, 0.85f, 1f }
            );
        }

        private int resolveAccentColor() {
            switch (hudState) {
                case EXECUTING_GOLD:
                    return Color.rgb(255, 215, 0); // Gold
                case PRIVACY_PAUSED_RED:
                    return Color.rgb(255, 82, 82); // Red
                case LISTENING_CYAN:
                default:
                    return Color.rgb(0, 229, 255); // Cyan
            }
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
            float orbR = maxR - 5.5f * d;
            float pulse = (float) (0.5 + 0.5 * Math.sin(phase * Math.PI * 2.0));
            int accent = resolveAccentColor();

            // Outer pulsing aura
            float boost = hudState == HudState.LISTENING_CYAN ? (voiceLevel * 2.5f * d) : 0f;
            auraPaint.setColor(Color.argb(
                70 + Math.round(115 * pulse),
                Color.red(accent),
                Color.green(accent),
                Color.blue(accent)
            ));
            canvas.drawCircle(cx, cy, Math.min(maxR - 1.5f * d, orbR + 1.2f * d + boost * pulse), auraPaint);

            // Dark-glass core
            corePaint.setShader(coreGrad);
            canvas.drawCircle(cx, cy, orbR, corePaint);

            // Outer ring
            ringPaint.setColor(accent);
            ringPaint.setAlpha(190 + Math.round(65 * pulse));
            canvas.drawCircle(cx, cy, orbR, ringPaint);

            // Rotating Arc Reactor sweep ring
            if (sweepGrad != null) {
                matrix.setRotate(phase * 360f, cx, cy);
                sweepGrad.setLocalMatrix(matrix);
                arcPaint.setShader(sweepGrad);
                float inset = orbR - 5.5f * d;
                arcRect.set(cx - inset, cy - inset, cx + inset, cy + inset);
                canvas.drawArc(arcRect, 0f, 150f, false, arcPaint);
                canvas.drawArc(arcRect, 180f, 120f, false, arcPaint);
            }

            // Inner glowing reactor core dot / ring
            float coreDotR = (hudState == HudState.EXECUTING_GOLD ? 6.2f : 5.2f) * d * (0.9f + 0.18f * pulse);
            innerPaint.setColor(accent);
            innerPaint.setAlpha(220);
            canvas.drawCircle(cx, cy, coreDotR, innerPaint);

            innerPaint.setColor(Color.WHITE);
            innerPaint.setAlpha(200);
            canvas.drawCircle(cx, cy, coreDotR * 0.45f, innerPaint);
        }
    }
}

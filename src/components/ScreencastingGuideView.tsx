import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Cast,
  CheckCircle2,
  Eye,
  Layers,
  Mic,
  Pause,
  Play,
  ShieldAlert,
  Sparkles,
  Square,
  TriangleAlert,
  Video,
} from 'lucide-react';
import { isNativeAndroid } from '../lib/nativeBridge';
import {
  loadScreenCoachSnapshot,
  SCREEN_COACH_DURATION_OPTIONS,
  SCREEN_COACH_EVENT,
  setScreenCoachOverlayDurationControl,
  setScreenCoachPrivacyPausedControl,
  startScreenCoachControl,
  stopScreenCoachControl,
  triggerScreenCoachPermission,
  type ScreenCoachOverlayDurationSec,
  type ScreenCoachPermissions,
  type ScreenCoachSnapshot,
} from '../utils/screenCoach';
import type { WorkspaceTab } from '../types/jarvis';

interface ScreencastingGuideViewProps {
  onNavigateTab?: (tab: WorkspaceTab) => void;
}

const PERMISSION_ITEMS: Array<{
  key: keyof ScreenCoachPermissions;
  title: string;
  permissionName: string;
  description: string;
  actionLabel: string;
  icon: typeof Layers;
}> = [
  {
    key: 'overlay',
    title: 'Display Over Other Apps',
    permissionName: 'SYSTEM_ALERT_WINDOW',
    description: 'Lets JARVIS show the draggable floating bubble and click-through cyan highlights over games and apps.',
    actionLabel: 'Allow Overlay',
    icon: Layers,
  },
  {
    key: 'notifications',
    title: 'Notifications',
    permissionName: 'POST_NOTIFICATIONS',
    description: 'Keeps Privacy Pause / Resume and Stop Sharing actions one tap away in your notification shade.',
    actionLabel: 'Allow Alerts',
    icon: Bell,
  },
  {
    key: 'mic',
    title: 'Microphone Access',
    permissionName: 'RECORD_AUDIO',
    description: 'Used when you tap the bubble to ask questions like "Next move" or "What should I tap?".',
    actionLabel: 'Allow Mic',
    icon: Mic,
  },
  {
    key: 'projection',
    title: 'Screen Capture',
    permissionName: 'MediaProjection',
    description: 'Captures a single downscaled frame on demand (max 1080px JPEG) — never streams continuous video.',
    actionLabel: 'Grant Capture',
    icon: Cast,
  },
];

const VOICE_EXAMPLES = [
  { command: '"Next move"', hint: 'Chess & board games: outputs move arrow + algebraic notation.' },
  { command: '"What should I tap?"', hint: 'Highlights the exact button with a pulsing cyan ring.' },
  { command: '"Explain this screen"', hint: 'Reads errors, settings, or forms and speaks a short guide.' },
];

export function ScreencastingGuideView({ onNavigateTab }: ScreencastingGuideViewProps) {
  const [coach, setCoach] = useState<ScreenCoachSnapshot>(() => loadScreenCoachSnapshot());
  const native = isNativeAndroid();

  useEffect(() => {
    const sync = () => setCoach(loadScreenCoachSnapshot());
    const onNativeEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<ScreenCoachSnapshot>>).detail;
      if (detail) {
        setCoach((prev) => ({
          ...prev,
          ...detail,
          permissions: {
            ...prev.permissions,
            ...(detail.permissions || {}),
          },
        }));
      } else {
        sync();
      }
    };
    window.addEventListener(SCREEN_COACH_EVENT, sync);
    window.addEventListener('jarvis-screen-coach-event', onNativeEvent);
    return () => {
      window.removeEventListener(SCREEN_COACH_EVENT, sync);
      window.removeEventListener('jarvis-screen-coach-event', onNativeEvent);
    };
  }, []);

  const isRunning = coach.status === 'active' || coach.status === 'paused';
  const statusLabel =
    coach.status === 'active'
      ? 'Screen Coach: Active'
      : coach.status === 'paused'
        ? 'Screen Coach: Paused'
        : 'Screen Coach: Off';

  const statusClasses =
    coach.status === 'active'
      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
      : coach.status === 'paused'
        ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
        : 'bg-slate-800/80 border-slate-700 text-slate-300';

  const grantedCount = Object.values(coach.permissions).filter(Boolean).length;

  return (
    <div className="space-y-6" data-testid="screencasting-guide-view">
      {/* Header + Live Status Pill + Primary Toggle */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6 border border-cyan-500/25 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-100">Screencasting Guide</h1>
              <span
                data-testid="screen-coach-status-pill"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${statusClasses}`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${
                    coach.status === 'active'
                      ? 'bg-emerald-400'
                      : coach.status === 'paused'
                        ? 'bg-amber-400'
                        : 'bg-slate-500'
                  }`}
                />
                {statusLabel}
              </span>
            </div>
            <p className="text-sm text-slate-400">
              On-demand JARVIS Visual Coach — captures one crisp JPEG only when you tap the bubble or ask by voice.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              data-testid="screen-coach-toggle-btn"
              onClick={() => {
                const next = isRunning ? stopScreenCoachControl() : startScreenCoachControl();
                setCoach(next);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl transition-colors cursor-pointer ${
                isRunning
                  ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/40'
                  : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
              }`}
            >
              {isRunning ? (
                <>
                  <Square className="w-4 h-4" aria-hidden="true" />
                  Stop Screen Coach
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  Start Screen Coach
                </>
              )}
            </button>
          </div>
        </div>

        {/* Privacy Pause + Overlay Duration Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4 border-t border-slate-800/80">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-900/75 border border-slate-800 p-3.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-100">Privacy Pause</p>
              <p className="text-xs text-slate-400">
                Instantly block capture over banking, UPI, or password screens.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={coach.privacyPaused}
              data-testid="guide-privacy-pause-toggle"
              onClick={() => setCoach(setScreenCoachPrivacyPausedControl(!coach.privacyPaused))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border shrink-0 cursor-pointer ${
                coach.privacyPaused
                  ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              {coach.privacyPaused ? (
                <>
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  Paused
                </>
              ) : (
                'Active'
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-900/75 border border-slate-800 p-3.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-100">Highlight Auto-Hide</p>
              <p className="text-xs text-slate-400">
                Click-through rings &amp; arrows clear automatically.
              </p>
            </div>
            <select
              aria-label="Highlight auto-hide duration"
              data-testid="guide-overlay-duration-select"
              value={coach.overlayDurationSec}
              onChange={(e) =>
                setCoach(
                  setScreenCoachOverlayDurationControl(
                    Number.parseInt(e.target.value, 10) as ScreenCoachOverlayDurationSec,
                  ),
                )
              }
              className="px-2.5 py-1.5 text-xs font-mono text-slate-100 bg-slate-950 border border-slate-700 rounded-lg shrink-0"
            >
              {SCREEN_COACH_DURATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!native && (
          <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
            Web preview mode: preferences stay synced with Settings → Screen Coach. Floating bubble &amp; MediaProjection overlay run inside the Android APK build.
          </p>
        )}

        {coach.lastError && (
          <div className="flex items-start gap-2 text-xs text-rose-200 bg-rose-500/10 border border-rose-500/35 rounded-lg px-3 py-2">
            <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" aria-hidden="true" />
            <span>{coach.lastError}</span>
          </div>
        )}
      </div>

      {/* 2-Mode Screencasting Overview: Live Screen Coach vs Screen Clip + Voice Note */}
      <section
        data-testid="screencasting-modes-grid"
        className="grid grid-cols-1 md:grid-cols-2 gap-4"
      >
        <div className="glass-panel rounded-2xl p-5 border border-cyan-500/30 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-cyan-300">
              <Cast className="w-4 h-4" aria-hidden="true" />
              Mode 1 · Live Screen Coach
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
              Floating Orb
            </span>
          </div>
          <h2 className="text-sm font-semibold text-slate-100">
            Single-Frame Overlay + Spoken Coaching
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Floats a 52dp dark-glass orb over any app. Tapping grabs one 1080px JPEG frame on demand, sends it to Gemini Vision, and draws neon highlights &amp; chess arrows.
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-5 border border-sky-500/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-sky-300">
              <Video className="w-4 h-4" aria-hidden="true" />
              Mode 2 · Screen Clip + Voice Note
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/15 text-sky-200 border border-sky-400/30">
              Max 60s · 720p
            </span>
          </div>
          <h2 className="text-sm font-semibold text-slate-100">
            Record Compressed Screen Clip + Narration into Chat
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Record up to 60s of screen + mic narration (720p low-bitrate for 6 GB RAM safety), then tap <strong>&ldquo;Ask AI about this clip&rdquo;</strong> in Chat to analyze the keyframe with Gemini Vision.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              data-testid="guide-record-screen-clip-btn"
              onClick={() => {
                if (native && typeof window.JarvisNative?.startScreenClipRecording === 'function') {
                  window.JarvisNative.startScreenClipRecording(60);
                } else {
                  onNavigateTab?.('command');
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('jarvis-open-ai-chat'));
                  }
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 cursor-pointer"
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              {native ? 'Record Screen Clip (60s)' : 'Record Clip in AI Chat'}
            </button>
          </div>
        </div>
      </section>

      {/* Step-by-Step Permission Checklist */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Permission Checklist</h2>
            <p className="text-xs text-slate-400">
              Tap any missing item to open the exact Android permission prompt or setting.
            </p>
          </div>
          <span className="text-xs font-mono text-cyan-300">
            {grantedCount} / {PERMISSION_ITEMS.length} Granted
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {PERMISSION_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            const granted = Boolean(coach.permissions[item.key]);
            return (
              <div
                key={item.key}
                className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-300 inline-flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-100 truncate">
                          {idx + 1}. {item.title}
                        </p>
                        <p className="text-[11px] font-mono text-slate-400">{item.permissionName}</p>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                        granted
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                          : 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                      }`}
                    >
                      {granted ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          Granted
                        </>
                      ) : (
                        'Missing'
                      )}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.description}</p>
                </div>

                {!granted && (
                  <button
                    type="button"
                    data-testid={`perm-btn-${item.key}`}
                    onClick={() => setCoach(triggerScreenCoachPermission(item.key))}
                    className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                  >
                    {item.actionLabel}
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Visual Guide Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <article className="glass-panel rounded-2xl p-5 space-y-2.5 border border-slate-800/90">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 flex items-center justify-center">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-slate-100">Floating Orb &amp; Command Dock</h3>
          <ul className="text-xs text-slate-300 space-y-1.5 leading-relaxed">
            <li>• <strong className="text-cyan-300">Tap Orb</strong> = Hides orb 250ms, captures 1 frame &amp; opens the dark-glass dock with voice mic &amp; quick chips.</li>
            <li>• <strong className="text-cyan-300">Drag Orb</strong> = Smoothly snaps to left/right edge at 80% idle opacity.</li>
            <li>• <strong className="text-amber-300">Long Press</strong> = Privacy Pause (press again to stop).</li>
          </ul>
        </article>

        <article className="glass-panel rounded-2xl p-5 space-y-2.5 border border-slate-800/90">
          <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center">
            <Eye className="w-4 h-4" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-slate-100">Spotlight, Reticle &amp; Arrows</h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Click-through canvas highlights draw a 55% dark vignette cutout (zero heavy blur) with pulsing neon HUD corner brackets, numbered steps (1, 2, 3), and animated curved arrows for chess moves or taps.
          </p>
          <div className="flex items-center gap-2 pt-1 text-[11px] font-mono text-cyan-300">
            <span className="w-3.5 h-3.5 rounded-full border-2 border-cyan-400 inline-block" aria-hidden="true" />
            <span>Reticle</span>
            <span className="ml-2">⇢</span>
            <span>Arrow</span>
            <span className="ml-2 w-4 h-4 rounded-full bg-sky-400 text-slate-950 font-bold inline-flex items-center justify-center">1</span>
            <span>Step</span>
          </div>
        </article>

        <article className="glass-panel rounded-2xl p-5 space-y-2.5 border border-amber-500/25">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center">
            <ShieldAlert className="w-4 h-4" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-slate-100">Privacy Pause Tip</h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Always enable <strong className="text-amber-300">Privacy Pause</strong> from the floating bubble long-press, notification shade, or this screen before opening banking, UPI, or password apps.
          </p>
        </article>
      </div>

      {/* Example Voice Commands */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-100">Example Voice Commands</h2>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="text-xs font-medium text-sky-300 hover:text-sky-200 underline cursor-pointer"
            >
              Configure Vision Model in Settings →
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {VOICE_EXAMPLES.map((ex) => (
            <div
              key={ex.command}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-1"
            >
              <p className="text-sm font-mono font-semibold text-cyan-300">{ex.command}</p>
              <p className="text-xs text-slate-400">{ex.hint}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

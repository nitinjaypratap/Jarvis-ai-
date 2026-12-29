import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Image as ImageIcon,
  RefreshCw,
  Video,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import {
  resolveCameraErrorState,
  type CameraErrorState,
  type CameraStreamStatus,
} from '../../utils/whatsappMedia';
import { formatDuration, type WaMediaItem } from '../../utils/whatsappMode';

export type CameraHudMode = 'standard' | 'ar';
export type CameraCaptureKind = 'photo' | 'video';

interface DualModeCameraModalProps {
  open: boolean;
  initialMode?: CameraHudMode;
  onClose: () => void;
  onCaptured: (item: WaMediaItem) => void;
  onSwitchToAlbum?: () => void;
}

/**
 * Phase 07 — Dual-Mode WhatsApp Camera overlay (Standard | AR HUD).
 * Never fakes a live camera stream: if camera permission is denied or unavailable,
 * shows an honest fallback card with direct switching to Album / device upload.
 * Always stops all MediaStream tracks cleanly on close, flip, or unmount.
 */
export function DualModeCameraModal({
  open,
  initialMode = 'standard',
  onClose,
  onCaptured,
  onSwitchToAlbum,
}: DualModeCameraModalProps) {
  const [hudMode, setHudMode] = useState<CameraHudMode>(initialMode);
  const [captureKind, setCaptureKind] = useState<CameraCaptureKind>('photo');
  const [flashOn, setFlashOn] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [streamStatus, setStreamStatus] = useState<CameraStreamStatus>('initializing');
  const [errorState, setErrorState] = useState<CameraErrorState | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [videoSec, setVideoSec] = useState(0);
  const [shutterFlash, setShutterFlash] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopActiveTracks = () => {
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoTimerRef.current) {
      clearInterval(videoTimerRef.current);
      videoTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (open) {
      setHudMode(initialMode);
      setIsRecordingVideo(false);
      setVideoSec(0);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStreamStatus('initializing');
    setErrorState(null);

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          const fallback = resolveCameraErrorState({ name: 'NotFoundError' });
          setErrorState(fallback);
          setStreamStatus(fallback.status);
        }
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setStreamStatus('live');
      } catch (err) {
        if (!cancelled) {
          const mapped = resolveCameraErrorState(err);
          setErrorState(mapped);
          setStreamStatus(mapped.status);
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopActiveTracks();
      setStreamStatus('initializing');
    };
  }, [open, facingMode, retryToken]);

  if (!open) return null;

  const isLive = streamStatus === 'live';

  const finalizeCapture = (durationSec?: number) => {
    if (!isLive || !videoRef.current || videoRef.current.videoWidth <= 0) {
      return;
    }
    setShutterFlash(true);
    setTimeout(() => setShutterFlash(false), 180);

    let capturedUrl = '';
    try {
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.current.videoWidth;
      canvas.height = videoRef.current.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        if (hudMode === 'ar') {
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.78)';
          ctx.lineWidth = Math.max(2, canvas.width * 0.004);
          const pad = canvas.width * 0.1;
          const arm = canvas.width * 0.08;
          ctx.beginPath();
          ctx.moveTo(pad, pad + arm);
          ctx.lineTo(pad, pad);
          ctx.lineTo(pad + arm, pad);
          ctx.moveTo(canvas.width - pad - arm, pad);
          ctx.lineTo(canvas.width - pad, pad);
          ctx.lineTo(canvas.width - pad, pad + arm);
          ctx.moveTo(pad, canvas.height - pad - arm);
          ctx.lineTo(pad, canvas.height - pad);
          ctx.lineTo(pad + arm, canvas.height - pad);
          ctx.moveTo(canvas.width - pad - arm, canvas.height - pad);
          ctx.lineTo(canvas.width - pad, canvas.height - pad);
          ctx.lineTo(canvas.width - pad, canvas.height - pad - arm);
          ctx.stroke();
        }
        capturedUrl = canvas.toDataURL('image/jpeg', 0.88);
      }
    } catch {
      return;
    }

    if (!capturedUrl) return;

    const now = Date.now();
    const item: WaMediaItem = {
      id: `cap-${now}`,
      title:
        hudMode === 'ar'
          ? 'AR HUD Capture'
          : captureKind === 'video'
            ? 'Camera Video'
            : 'Camera Photo',
      url: capturedUrl,
      folder: hudMode === 'ar' ? 'AR Captures' : 'Camera',
      kind: captureKind,
      isArCapture: hudMode === 'ar',
      durationSec: captureKind === 'video' ? Math.max(1, durationSec ?? 1) : undefined,
      createdAtMs: now,
      timeLabel: 'Just now',
    };
    onCaptured(item);
  };

  const handleShutter = () => {
    if (!isLive) return;
    if (captureKind === 'photo') {
      finalizeCapture();
      return;
    }
    if (isRecordingVideo) {
      if (videoTimerRef.current) {
        clearInterval(videoTimerRef.current);
        videoTimerRef.current = null;
      }
      const recorded = Math.max(1, videoSec);
      setIsRecordingVideo(false);
      setVideoSec(0);
      finalizeCapture(recorded);
    } else {
      setIsRecordingVideo(true);
      setVideoSec(0);
      videoTimerRef.current = setInterval(() => {
        setVideoSec((s) => s + 1);
      }, 1000);
    }
  };

  const handleClose = () => {
    stopActiveTracks();
    onClose();
  };

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="WhatsApp Dual-Mode Camera"
      data-testid="wa-camera-modal"
      data-camera-mode={hudMode}
      data-camera-status={streamStatus}
      className="fixed inset-0 z-[95] w-full max-w-[100vw] h-[100dvh] bg-[#0b141a] flex flex-col overflow-hidden"
    >
      {/* Top Camera Controls */}
      <header className="relative z-20 flex items-center justify-between gap-2 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 bg-gradient-to-b from-black/80 to-transparent">
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close camera"
          className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        {isRecordingVideo ? (
          <div className="px-3 py-1 rounded-full bg-rose-600/90 text-white text-xs font-mono tabular-nums flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-white" aria-hidden="true" />
            <span>{formatDuration(videoSec)}</span>
          </div>
        ) : (
          <div
            className={`text-xs font-semibold tracking-wide ${
              hudMode === 'ar' ? 'text-[#22d3ee]' : 'text-[#e9edef]/90'
            }`}
          >
            {hudMode === 'ar' ? 'AR HUD · Optics' : 'WhatsApp Camera'}
          </div>
        )}

        <button
          type="button"
          onClick={() => setFlashOn((f) => !f)}
          aria-label={flashOn ? 'Turn flash off' : 'Turn flash on'}
          aria-pressed={flashOn}
          disabled={!isLive}
          className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-40 ${
            flashOn ? 'bg-[#00a884] text-[#0b141a]' : 'bg-black/45 text-white hover:bg-black/65'
          }`}
        >
          {flashOn ? (
            <Zap className="w-4 h-4" aria-hidden="true" />
          ) : (
            <ZapOff className="w-4 h-4" aria-hidden="true" />
          )}
        </button>
      </header>

      {/* Live Viewfinder Area OR Honest Permission/Unavailable Fallback */}
      <div className="relative flex-1 min-h-0 w-full overflow-hidden bg-black flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover ${isLive ? 'block' : 'hidden'}`}
        />

        {streamStatus === 'initializing' && (
          <div className="flex flex-col items-center gap-2 text-center px-6">
            <Camera className="w-8 h-8 text-[#00a884]/70" aria-hidden="true" />
            <p className="text-xs text-[#8696a0]">Starting camera stream…</p>
          </div>
        )}

        {errorState && (
          <div
            data-testid="wa-camera-fallback"
            className="mx-4 max-w-sm w-full rounded-2xl bg-[#111b21] border border-[#2a3942] p-5 text-center space-y-3"
          >
            <div className="w-12 h-12 rounded-full bg-[#202c33] text-[#22d3ee] flex items-center justify-center mx-auto">
              <Camera className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#e9edef]">{errorState.title}</h3>
              <p className="text-xs text-[#8696a0] leading-relaxed">{errorState.message}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {onSwitchToAlbum && (
                <button
                  type="button"
                  data-testid="wa-camera-open-album-btn"
                  onClick={() => {
                    stopActiveTracks();
                    onSwitchToAlbum();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] text-xs font-semibold cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Album / Upload</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setRetryToken((n) => n + 1)}
                className="px-4 py-2 rounded-full bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-xs font-medium text-[#e9edef] cursor-pointer"
              >
                Retry Camera
              </button>
            </div>
          </div>
        )}

        {shutterFlash && (
          <div className="absolute inset-0 bg-white/70 pointer-events-none" aria-hidden="true" />
        )}

        {/* Iron Man Minimal AR HUD Overlay (only over live viewfinder) */}
        {isLive && hudMode === 'ar' && (
          <div
            data-testid="wa-camera-ar-overlay"
            className="absolute inset-0 pointer-events-none flex items-center justify-center"
            aria-hidden="true"
          >
            <div className="relative w-[min(78vw,420px)] aspect-square max-h-[68%]">
              <span className="absolute top-0 left-0 w-9 h-9 border-t-2 border-l-2 border-[#22d3ee]" />
              <span className="absolute top-0 right-0 w-9 h-9 border-t-2 border-r-2 border-[#22d3ee]" />
              <span className="absolute bottom-0 left-0 w-9 h-9 border-b-2 border-l-2 border-[#22d3ee]" />
              <span className="absolute bottom-0 right-0 w-9 h-9 border-b-2 border-r-2 border-[#22d3ee]" />

              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-16 h-16 rounded-full border border-[#22d3ee]/70 flex items-center justify-center">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#22d3ee]" />
                </div>
              </div>

              <div className="absolute top-1/2 left-3 right-3 flex items-center justify-between -translate-y-1/2">
                <span className="w-5 h-px bg-[#22d3ee]/60" />
                <span className="w-5 h-px bg-[#22d3ee]/60" />
              </div>

              <div className="absolute -top-6 left-0 right-0 flex items-center justify-between text-[10px] font-mono text-[#22d3ee]/90 tracking-wider">
                <span>ARC-OPTICS</span>
                <span>AR HUD</span>
              </div>
              <div className="absolute -bottom-6 left-0 right-0 flex items-center justify-between text-[10px] font-mono text-[#22d3ee]/85 tabular-nums">
                <span>1.0×</span>
                <span>{facingMode === 'environment' ? 'REAR' : 'FRONT'}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Camera Controls */}
      <footer className="relative z-20 bg-[#111b21] border-t border-[#2a3942] px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3">
        <div className="flex items-center justify-between max-w-md mx-auto gap-4">
          <div className="flex items-center gap-1 bg-[#202c33] p-1 rounded-full">
            <button
              type="button"
              onClick={() => setCaptureKind('photo')}
              aria-label="Photo mode"
              className={`px-3 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                captureKind === 'photo'
                  ? 'bg-[#00a884] text-[#0b141a]'
                  : 'text-[#8696a0] hover:text-white'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Photo</span>
            </button>
            <button
              type="button"
              onClick={() => setCaptureKind('video')}
              aria-label="Video mode"
              className={`px-3 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                captureKind === 'video'
                  ? 'bg-[#00a884] text-[#0b141a]'
                  : 'text-[#8696a0] hover:text-white'
              }`}
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Video</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="wa-camera-shutter-btn"
            onClick={handleShutter}
            disabled={!isLive}
            aria-label={
              captureKind === 'video'
                ? isRecordingVideo
                  ? 'Stop recording video'
                  : 'Start recording video'
                : 'Capture photo'
            }
            className={`w-16 h-16 rounded-full border-4 flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
              hudMode === 'ar' ? 'border-[#22d3ee]' : 'border-white'
            }`}
          >
            <span
              className={`transition-all ${
                captureKind === 'video'
                  ? isRecordingVideo
                    ? 'w-6 h-6 rounded-sm bg-rose-500'
                    : 'w-11 h-11 rounded-full bg-rose-500'
                  : hudMode === 'ar'
                    ? 'w-11 h-11 rounded-full bg-[#22d3ee]/90'
                    : 'w-11 h-11 rounded-full bg-white'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() =>
              setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
            }
            disabled={!isLive}
            aria-label="Switch camera"
            className="w-11 h-11 rounded-full bg-[#202c33] hover:bg-[#2a3942] disabled:opacity-40 text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Clean Bottom Mode Toggle: Standard | AR HUD */}
        <div className="flex justify-center">
          <div
            role="tablist"
            aria-label="Camera mode"
            className="inline-flex items-center p-1 rounded-full bg-[#202c33] border border-[#2a3942]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={hudMode === 'standard'}
              data-testid="wa-camera-mode-standard"
              onClick={() => setHudMode('standard')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                hudMode === 'standard'
                  ? 'bg-[#00a884] text-[#0b141a]'
                  : 'text-[#8696a0] hover:text-[#e9edef]'
              }`}
            >
              Standard
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={hudMode === 'ar'}
              data-testid="wa-camera-mode-ar"
              onClick={() => setHudMode('ar')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                hudMode === 'ar'
                  ? 'bg-[#22d3ee] text-[#0b141a]'
                  : 'text-[#8696a0] hover:text-[#e9edef]'
              }`}
            >
              AR HUD
            </button>
          </div>
        </div>
      </footer>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}

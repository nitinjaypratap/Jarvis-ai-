import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, RefreshCw, ShieldAlert, Square, Video, X } from 'lucide-react';
import type { AiAttachment, RichMediaClipMeta } from '../../types/ai';
import {
  CAMERA_PHOTO_MAX_DIM,
  CAMERA_PHOTO_QUALITY,
  captureVideoElementFrameJpeg,
  extractVideoUrlKeyframeJpeg,
  pickSupportedVideoMimeType,
  VIDEO_NOTE_PRESET_SECONDS,
  VIDEO_TARGET_BITRATE,
} from '../../utils/mediaCapture';
import { createAiId } from '../../utils/jarvisAiChat';

interface CameraCaptureModalProps {
  initialMode?: 'photo' | 'video';
  onCapturePhoto: (attachment: AiAttachment) => void;
  onCaptureVideoNote: (clipMeta: RichMediaClipMeta) => void;
  onClose: () => void;
}

export function CameraCaptureModal({
  initialMode = 'photo',
  onCapturePhoto,
  onCaptureVideoNote,
  onClose,
}: CameraCaptureModalProps) {
  const [mode, setMode] = useState<'photo' | 'video'>(initialMode);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(
    initialMode === 'video' ? 'user' : 'environment',
  );
  const [maxDurationSec, setMaxDurationSec] = useState<number>(30);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);

  const releaseCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const startCameraStream = useCallback(
    async (targetFacing: 'user' | 'environment', needAudio: boolean) => {
      releaseCamera();
      setCameraError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API unavailable in this browser or context.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: needAudio ? 720 : 1080 },
            height: { ideal: needAudio ? 720 : 1080 },
          },
          audio: needAudio,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraReady(true);
      } catch {
        setCameraError(
          'Camera permission denied or no camera detected. Grant permission and tap Retry.',
        );
      }
    },
    [releaseCamera],
  );

  useEffect(() => {
    void startCameraStream(facingMode, mode === 'video');
    return () => {
      releaseCamera();
    };
  }, [facingMode, mode, startCameraStream, releaseCamera]);

  const handleSnapPhoto = () => {
    const videoEl = videoRef.current;
    if (!videoEl || !cameraReady) return;
    const frame = captureVideoElementFrameJpeg(videoEl, CAMERA_PHOTO_MAX_DIM, CAMERA_PHOTO_QUALITY);
    if (!frame) {
      setCameraError('Camera frame not ready yet. Wait a moment and tap again.');
      return;
    }
    const attachment: AiAttachment = {
      id: createAiId('cam'),
      name: `jarvis-photo-${Date.now()}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: frame.sizeBytes,
      kind: 'image',
      previewUrl: frame.dataUrl,
      base64Data: frame.base64Data,
      source: 'camera',
      addedAt: new Date().toISOString(),
    };
    releaseCamera();
    onCapturePhoto(attachment);
  };

  const stopVideoNoteRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const startVideoNoteRecording = () => {
    if (!streamRef.current || recording) return;
    if (typeof window.MediaRecorder === 'undefined') {
      setCameraError('Video recording is not supported in this browser.');
      return;
    }

    chunksRef.current = [];
    const mimeType = pickSupportedVideoMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(streamRef.current, {
        mimeType,
        videoBitsPerSecond: VIDEO_TARGET_BITRATE,
      });
    } catch {
      recorder = new MediaRecorder(streamRef.current);
    }
    recorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };

    recorder.onstop = async () => {
      const durationSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' });
      const videoUrl = URL.createObjectURL(blob);
      const posterBase64 = await extractVideoUrlKeyframeJpeg(videoUrl, 720);
      releaseCamera();
      onCaptureVideoNote({
        kind: 'video_note',
        durationSec,
        videoUrl,
        posterBase64,
        circular: true,
      });
    };

    startedAtRef.current = Date.now();
    setElapsedSec(0);
    setRecording(true);
    recorder.start(250);

    timerRef.current = window.setInterval(() => {
      const sec = Math.round((Date.now() - startedAtRef.current) / 1000);
      setElapsedSec(sec);
      if (sec >= maxDurationSec) {
        stopVideoNoteRecording();
      }
    }, 250);
  };

  const progressRatio = maxDurationSec > 0 ? Math.min(1, elapsedSec / maxDurationSec) : 0;
  const ringCircumference = 2 * Math.PI * 124;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="JARVIS Camera Capture"
      data-testid="camera-capture-modal"
      className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
    >
      <div className="glass-panel rounded-2xl w-full max-w-md border border-cyan-500/35 p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="camera-mode-photo-btn"
              onClick={() => !recording && setMode('photo')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'photo'
                  ? 'bg-sky-400 text-slate-950'
                  : 'bg-slate-900 text-slate-300 border border-slate-700'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              Instant Photo
            </button>
            <button
              type="button"
              data-testid="camera-mode-video-btn"
              onClick={() => !recording && setMode('video')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'video'
                  ? 'bg-cyan-400 text-slate-950'
                  : 'bg-slate-900 text-slate-300 border border-slate-700'
              }`}
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              Video Note
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={recording}
              onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))}
              aria-label="Switch front or rear camera"
              className="p-2 text-slate-300 hover:text-white bg-slate-900 rounded-lg border border-slate-800 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                releaseCamera();
                onClose();
              }}
              aria-label="Close camera"
              className="p-2 text-slate-300 hover:text-white bg-slate-900 rounded-lg border border-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Camera Viewport (Circular for Video Note, Rounded for Photo) */}
        <div className="relative flex items-center justify-center">
          <div
            className={`relative overflow-hidden bg-slate-950 border-2 ${
              recording ? 'border-cyan-400' : 'border-slate-700'
            } ${mode === 'video' ? 'w-64 h-64 rounded-full' : 'w-full aspect-[4/3] rounded-xl'}`}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
            />
            {mode === 'video' && (
              <svg
                viewBox="0 0 256 256"
                className="absolute inset-0 w-full h-full pointer-events-none -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="128"
                  cy="128"
                  r="124"
                  fill="none"
                  stroke="rgba(0, 240, 255, 0.9)"
                  strokeWidth="5"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringCircumference * (1 - progressRatio)}
                />
              </svg>
            )}
          </div>
        </div>

        {cameraError && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>{cameraError}</span>
            </span>
            <button
              type="button"
              onClick={() => void startCameraStream(facingMode, mode === 'video')}
              className="px-2.5 py-1 bg-slate-900 border border-slate-700 rounded text-cyan-200 cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {mode === 'video' && (
          <div className="flex items-center justify-center gap-2 text-xs">
            <span className="text-slate-400">Max length:</span>
            {VIDEO_NOTE_PRESET_SECONDS.map((sec) => (
              <button
                key={sec}
                type="button"
                disabled={recording}
                onClick={() => setMaxDurationSec(sec)}
                className={`px-2.5 py-1 rounded-md font-mono cursor-pointer ${
                  maxDurationSec === sec
                    ? 'bg-cyan-500/25 border border-cyan-400/50 text-cyan-200'
                    : 'bg-slate-900 border border-slate-800 text-slate-400'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        )}

        {/* Shutter / Record Controls */}
        <div className="flex items-center justify-center gap-3 pt-1">
          {mode === 'photo' ? (
            <button
              type="button"
              data-testid="camera-snap-photo-btn"
              disabled={!cameraReady}
              onClick={handleSnapPhoto}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-950 bg-gradient-to-r from-sky-400 to-cyan-400 hover:from-sky-300 hover:to-cyan-300 disabled:opacity-45 cursor-pointer"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              <span>Capture &amp; Send Photo</span>
            </button>
          ) : recording ? (
            <button
              type="button"
              data-testid="camera-stop-video-btn"
              onClick={stopVideoNoteRecording}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Stop &amp; Send ({elapsedSec}s / {maxDurationSec}s)</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="camera-start-video-btn"
              disabled={!cameraReady}
              onClick={startVideoNoteRecording}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 disabled:opacity-45 cursor-pointer"
            >
              <Video className="w-4 h-4" aria-hidden="true" />
              <span>Record Circular Video Note</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}

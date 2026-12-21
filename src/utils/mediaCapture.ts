export const SCREEN_CLIP_MAX_SEC = 60;
export const VIDEO_NOTE_MAX_SEC = 60;
export const VIDEO_NOTE_PRESET_SECONDS = [15, 30, 60] as const;
export const CAMERA_PHOTO_MAX_DIM = 1080;
export const CAMERA_PHOTO_QUALITY = 0.78;
export const VIDEO_TARGET_BITRATE = 1_500_000;

export function clampClipDurationSec(seconds: number, maxSec = SCREEN_CLIP_MAX_SEC): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 15;
  return Math.max(5, Math.min(maxSec, Math.round(seconds)));
}

export function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c)) || 'video/webm';
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDim = CAMERA_PHOTO_MAX_DIM,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    return { width: maxDim, height: Math.round((maxDim * 3) / 4) };
  }
  const longest = Math.max(width, height);
  if (longest <= maxDim) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function captureVideoElementFrameJpeg(
  videoEl: HTMLVideoElement,
  maxDim = CAMERA_PHOTO_MAX_DIM,
  quality = CAMERA_PHOTO_QUALITY,
): { dataUrl: string; base64Data: string; sizeBytes: number } | null {
  if (typeof document === 'undefined' || !videoEl || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
    return null;
  }
  const { width, height } = computeScaledDimensions(videoEl.videoWidth, videoEl.videoHeight, maxDim);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(videoEl, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const approxBytes = Math.round((base64Data.length * 3) / 4);
  return {
    dataUrl,
    base64Data,
    sizeBytes: approxBytes,
  };
}

export async function extractVideoUrlKeyframeJpeg(
  videoUrl: string,
  maxDim = CAMERA_PHOTO_MAX_DIM,
): Promise<string | undefined> {
  if (typeof document === 'undefined' || !videoUrl) return undefined;
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    let settled = false;

    const finish = (val?: string) => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      resolve(val);
    };

    const timer = window.setTimeout(() => finish(undefined), 3500);

    video.onloadeddata = () => {
      try {
        video.currentTime = Math.min(0.4, (video.duration || 1) * 0.25);
      } catch {
        const frame = captureVideoElementFrameJpeg(video, maxDim);
        window.clearTimeout(timer);
        finish(frame?.base64Data);
      }
    };

    video.onseeked = () => {
      const frame = captureVideoElementFrameJpeg(video, maxDim);
      window.clearTimeout(timer);
      finish(frame?.base64Data);
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      finish(undefined);
    };

    video.src = videoUrl;
  });
}

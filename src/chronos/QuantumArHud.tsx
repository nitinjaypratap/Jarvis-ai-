import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  Compass,
  Crosshair,
  Gauge,
  Loader2,
  Lock,
  RotateCcw,
  ScanLine,
  Upload,
  Zap,
} from 'lucide-react';
import {
  AR_REFERENCE_PRESETS,
  DISTANCE_UNITS,
  SPEED_UNITS,
  computeFrameMotionDelta,
  computeKineticEnergyJoules,
  convertDistanceFromMeters,
  convertSpeedFromMps,
  estimateDistanceFromPinholeMeters,
  estimateDistanceFromTiltMeters,
  estimateVelocityMps,
  formatDistanceFromMeters,
  formatSpeedFromMps,
} from './quantumArMath';
import {
  computeAnalysisDimensions,
  computeObjectCoverCrop,
  computeTiltGroundDistanceFromEuler,
  computeTiltGroundDistanceFromRotationVector,
  deriveCalibratedPreviewFov,
  mapAnalysisToOverlay,
  MotionBaselineTracker,
  type MeasurementCalibrationStatus,
  type SpeedBaselineStatus,
  type TiltGroundDistanceResult,
} from './quantumCameraProjection';
import { formatQuantumNumber } from './quantumMath';
import { soundEngine } from './soundEngine';
import { resolveApiUrl } from '../lib/api';
import {
  getQuantumCameraIntrinsics,
  getQuantumCapabilities,
  parseQuantumCapabilitiesResponse,
  startQuantumSensorStream,
  stopQuantumSensorStream,
  subscribeQuantumSensorEvents,
  subscribeQuantumSensorStateEvents,
  type QuantumCameraIntrinsicsResponse,
  type QuantumHardwareCapabilities,
} from '../lib/nativeBridge';
import type {
  AngleMode,
  ArToolId,
  DistanceUnitId,
  MathOcrResult,
  SpeedUnitId,
  SuiteThemeDef,
} from './types';

interface VideoFrameCallbackMetadataLike {
  mediaTime?: number;
  presentedFrames?: number;
}

interface VideoWithOptionalRvfc {
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: VideoFrameCallbackMetadataLike) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
}

interface MediaTrackSettingsWithZoom extends MediaTrackSettings {
  zoom?: number;
}

const SENSOR_STALE_TIMEOUT_MS = 2000;
const MANUAL_PINHOLE_FALLBACK_VFOV_DEG = 54;

function formatCalibrationBadge(status: MeasurementCalibrationStatus): string {
  return status;
}

function formatSpeedStatusLabel(status: SpeedBaselineStatus): string {
  return status.replace(/_/g, ' ');
}

interface QuantumArHudProps {
  theme: SuiteThemeDef;
  activeTool: ArToolId;
  angleMode: AngleMode;
  onChangeTool: (tool: ArToolId) => void;
  onSendValueToCalc: (params: {
    expression: string;
    result: string;
    label: string;
    switchToCalc?: boolean;
    addToHistory?: boolean;
  }) => void;
  onSendValueToMemory: (value: number, label: string) => void;
  onCapabilitiesLoaded?: (capabilities: QuantumHardwareCapabilities) => void;
  onToast: (message: string) => void;
}

type CameraStatus = 'initializing' | 'live' | 'denied' | 'unavailable';

export function QuantumArHud({
  theme,
  activeTool,
  angleMode,
  onChangeTool,
  onSendValueToCalc,
  onSendValueToMemory,
  onCapabilitiesLoaded,
  onToast,
}: QuantumArHudProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const motionTrackerRef = useRef<MotionBaselineTracker>(new MotionBaselineTracker());
  const prevCentroidVisualRef = useRef<{ x: number; y: number } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastSensorSampleMsRef = useRef<number>(0);
  const gyroRateRef = useRef<{ magRadPerSec: number; timestampMs: number } | null>(null);
  const lastNativeRotationRef = useRef<readonly number[] | null>(null);
  const lastNativeRotationAccuracyRef = useRef<string>('unknown');
  const nativeStreamOwnerRef = useRef<'none' | 'tilt' | 'speed'>('none');

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('initializing');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Actual preview/video dimensions & zoom (never hardcoded 1280x720 or 16:9)
  const [videoSize, setVideoSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [trackZoomRatio, setTrackZoomRatio] = useState<number>(1);
  const [cameraIntrinsics, setCameraIntrinsics] = useState<QuantumCameraIntrinsicsResponse | null>(
    null,
  );
  const [quantumCaps, setQuantumCaps] = useState<QuantumHardwareCapabilities | null>(null);

  // Spatial Caliper (Distance) state
  const [distanceMethod, setDistanceMethod] = useState<'pinhole' | 'tilt'>('pinhole');
  const [presetId, setPresetId] = useState<string>('a4');
  const [customHeightCm, setCustomHeightCm] = useState<string>('29.7');
  const [bracketPercent, setBracketPercent] = useState<number>(36); // apparent % of visible preview height
  const [cameraHeightM, setCameraHeightM] = useState<number>(1.35);
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnitId>('m');
  const [tiltControlMode, setTiltControlMode] = useState<'sensor' | 'manual'>('sensor');
  const [tiltBeta, setTiltBeta] = useState<number>(48);
  const [tiltGamma, setTiltGamma] = useState<number>(0);
  const [nativeTiltResult, setNativeTiltResult] = useState<TiltGroundDistanceResult | null>(null);
  const [sensorLive, setSensorLive] = useState<boolean>(false);
  const [sensorSourceLabel, setSensorSourceLabel] = useState<'rotationVector' | 'deviceOrientation' | 'none'>('none');
  const [needsIosSensorPermission, setNeedsIosSensorPermission] = useState<boolean>(false);
  const [lockedDistanceM, setLockedDistanceM] = useState<number | null>(null);

  // Optical Velocity (Speed) state
  const [speedUnit, setSpeedUnit] = useState<SpeedUnitId>('kmh');
  const [planeDistanceM, setPlaneDistanceM] = useState<number>(3.0);
  const [liveSpeedMps, setLiveSpeedMps] = useState<number>(0);
  const [peakSpeedMps, setPeakSpeedMps] = useState<number>(0);
  const [motionEnergy, setMotionEnergy] = useState<number>(0);
  const [speedStatus, setSpeedStatus] = useState<SpeedBaselineStatus>('WAITING_FOR_FRAMES');
  const [manualSpeedMps, setManualSpeedMps] = useState<number>(0);
  const [massKgInput, setMassKgInput] = useState<string>('1.5');
  const [trackingPaused, setTrackingPaused] = useState<boolean>(false);

  // AI Math OCR Scanner state
  const [ocrScanning, setOcrScanning] = useState<boolean>(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<MathOcrResult | null>(null);
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState<string | null>(null);

  // Exact object-cover visible crop calculation shared by analysis and overlay canvases
  const coverCrop = useMemo(
    () =>
      computeObjectCoverCrop(
        videoSize.width,
        videoSize.height,
        containerSize.width,
        containerSize.height,
      ),
    [videoSize.width, videoSize.height, containerSize.width, containerSize.height],
  );

  // Real Camera2 preview FOV (never fabricates missing intrinsics/FOV)
  const previewFov = useMemo(
    () =>
      deriveCalibratedPreviewFov({
        intrinsics: cameraIntrinsics,
        crop: coverCrop,
        zoomRatio: trackZoomRatio,
      }),
    [cameraIntrinsics, coverCrop, trackZoomRatio],
  );

  // Refs for loop values so slider changes NEVER tear down or reset the tracking loop
  const planeDistanceRef = useRef(planeDistanceM);
  planeDistanceRef.current = planeDistanceM;
  const coverCropRef = useRef(coverCrop);
  coverCropRef.current = coverCrop;
  const previewFovRef = useRef(previewFov);
  previewFovRef.current = previewFov;
  const themeHexRef = useRef(theme.hex);
  themeHexRef.current = theme.hex;
  const tiltControlModeRef = useRef(tiltControlMode);
  tiltControlModeRef.current = tiltControlMode;
  const cameraHeightMRef = useRef(cameraHeightM);
  cameraHeightMRef.current = cameraHeightM;

  // Read live video track zoom & actual frame dimensions safely
  const syncVideoMetrics = useCallback(() => {
    const video = videoRef.current;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      setVideoSize((prev) =>
        prev.width === video.videoWidth && prev.height === video.videoHeight
          ? prev
          : { width: video.videoWidth, height: video.videoHeight },
      );
    }
    const stream = streamRef.current;
    const videoTrack = stream?.getVideoTracks?.()[0];
    if (videoTrack && typeof videoTrack.getSettings === 'function') {
      try {
        const settings = videoTrack.getSettings() as MediaTrackSettingsWithZoom;
        if (typeof settings.zoom === 'number' && Number.isFinite(settings.zoom) && settings.zoom >= 1) {
          setTrackZoomRatio(settings.zoom);
        } else {
          setTrackZoomRatio(1);
        }
      } catch {
        setTrackZoomRatio(1);
      }
    }
  }, []);

  // Track preview container dimensions across resize & orientation changes
  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(0, Math.round(rect.width));
      const h = Math.max(0, Math.round(rect.height));
      setContainerSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      syncVideoMetrics();
    };

    updateSize();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        updateSize();
      });
      ro.observe(el);
    }
    window.addEventListener('resize', updateSize);
    window.addEventListener('orientationchange', updateSize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('orientationchange', updateSize);
    };
  }, [syncVideoMetrics]);

  // Keep overlay canvas backing store synced to actual visible preview aspect ratio
  useEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay || containerSize.width <= 0 || containerSize.height <= 0) return;
    const maxEdge = 1280;
    const scale =
      Math.max(containerSize.width, containerSize.height) > maxEdge
        ? maxEdge / Math.max(containerSize.width, containerSize.height)
        : 1;
    const targetW = Math.max(1, Math.round(containerSize.width * scale));
    const targetH = Math.max(1, Math.round(containerSize.height * scale));
    if (overlay.width !== targetW || overlay.height !== targetH) {
      overlay.width = targetW;
      overlay.height = targetH;
    }
  }, [containerSize.width, containerSize.height]);

  // Bulletproof hardware camera cleanup helper
  const stopCameraHardware = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setVideoSize({ width: 0, height: 0 });
    setTrackZoomRatio(1);
  }, []);

  // Safe Phase 03/03.1 capability + Camera2 intrinsics probe (never starts an AR session)
  const onCapabilitiesLoadedRef = useRef(onCapabilitiesLoaded);
  onCapabilitiesLoadedRef.current = onCapabilitiesLoaded;
  const quantumCapsRef = useRef<QuantumHardwareCapabilities | null>(null);

  useEffect(() => {
    const caps = getQuantumCapabilities();
    quantumCapsRef.current = caps;
    setQuantumCaps(caps);
    onCapabilitiesLoadedRef.current?.(caps);

    if (caps.platform === 'android' && caps.camera2Status === 'supported') {
      const intrinsics = getQuantumCameraIntrinsics(caps.primaryBackCameraId ?? undefined);
      setCameraIntrinsics(intrinsics);
    } else {
      setCameraIntrinsics(null);
    }

    const onCapsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<unknown>).detail;
      if (detail && typeof detail === 'object') {
        const parsed = parseQuantumCapabilitiesResponse(JSON.stringify(detail));
        quantumCapsRef.current = parsed;
        setQuantumCaps(parsed);
        onCapabilitiesLoadedRef.current?.(parsed);
      }
    };
    window.addEventListener('jarvis-quantum-capabilities', onCapsUpdated);
    return () => {
      window.removeEventListener('jarvis-quantum-capabilities', onCapsUpdated);
    };
  }, []);

  // Listen for native Android pause/resume sensor lifecycle events
  useEffect(() => {
    return subscribeQuantumSensorStateEvents((ev) => {
      if (!ev.streaming && ev.reason === 'paused') {
        setSensorLive(false);
        gyroRateRef.current = null;
        if (activeTool === 'speed') {
          setSpeedStatus('PAUSED');
        }
      }
    });
  }, [activeTool]);

  // Acquire rear camera stream only while QuantumArHud is mounted
  useEffect(() => {
    let cancelled = false;
    setCameraStatus('initializing');
    setCameraError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('unavailable');
      setCameraError('Camera API unavailable in this browser. Calibration sliders & image upload remain active.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch {
            // Autoplay may wait briefly
          }
        }
        syncVideoMetrics();
        setCameraStatus('live');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraStatus('denied');
          setCameraError('Camera permission denied. Allow camera access or use Upload / Sensor sliders.');
        } else {
          setCameraStatus('unavailable');
          setCameraError('No active camera detected. Use Upload Image for Math OCR or manual sensor controls.');
        }
      });

    return () => {
      cancelled = true;
      stopCameraHardware();
    };
  }, [retryToken, stopCameraHardware, syncVideoMetrics]);

  // Native Android TYPE_ROTATION_VECTOR stream when Tilt Ground Plane is in Sensor mode
  useEffect(() => {
    const nativeHasRotation =
      quantumCaps?.platform === 'android' && quantumCaps.availableSensors.rotationVector.available;
    const shouldStreamRotation =
      activeTool === 'distance' &&
      distanceMethod === 'tilt' &&
      tiltControlMode === 'sensor' &&
      nativeHasRotation;

    if (!shouldStreamRotation) {
      if (nativeStreamOwnerRef.current === 'tilt') {
        stopQuantumSensorStream();
        nativeStreamOwnerRef.current = 'none';
      }
      setNativeTiltResult(null);
      return;
    }

    const res = startQuantumSensorStream({ intervalMs: 50, sensors: ['rotationVector'] });
    if (!res.ok || !res.streaming) {
      setNativeTiltResult(null);
      return;
    }
    nativeStreamOwnerRef.current = 'tilt';
    setSensorSourceLabel('rotationVector');

    const unsubscribe = subscribeQuantumSensorEvents((ev) => {
      if (ev.sensor !== 'rotationVector') return;
      if (tiltControlModeRef.current !== 'sensor') return;

      lastNativeRotationRef.current = ev.values;
      lastNativeRotationAccuracyRef.current = ev.accuracyLabel;
      if (ev.accuracyLabel === 'unreliable') {
        setSensorLive(false);
        setNativeTiltResult({
          distanceM: null,
          depressionAngleDeg: null,
          rollDeg: null,
          status: 'UNAVAILABLE',
          source: 'native_rotation_vector',
          reason: 'Rotation vector reports unreliable accuracy.',
        });
        return;
      }

      const computed = computeTiltGroundDistanceFromRotationVector({
        rotationVector: ev.values,
        cameraHeightMeters: cameraHeightMRef.current,
      });
      lastSensorSampleMsRef.current = Date.now();
      setSensorLive(true);
      setNativeTiltResult(computed);
      if (computed.depressionAngleDeg !== null) {
        setTiltBeta(Math.max(0, Math.min(90, 90 - computed.depressionAngleDeg)));
      }
      if (computed.rollDeg !== null) {
        setTiltGamma(computed.rollDeg);
      }
    });

    return () => {
      unsubscribe();
      if (nativeStreamOwnerRef.current === 'tilt') {
        stopQuantumSensorStream();
        nativeStreamOwnerRef.current = 'none';
      }
    };
  }, [activeTool, distanceMethod, tiltControlMode, quantumCaps]);

  // Native Android gyroscope listener ONLY for flagging CAMERA_MOVING_UNCOMPENSATED in Speed mode
  // (No rotational flow subtraction — strictly Phase 03.1 honest warning.)
  useEffect(() => {
    const nativeHasGyro =
      quantumCaps?.platform === 'android' && quantumCaps.availableSensors.gyroscope.available;
    const shouldStreamGyro =
      activeTool === 'speed' && cameraStatus === 'live' && !trackingPaused && nativeHasGyro;

    if (!shouldStreamGyro) {
      gyroRateRef.current = null;
      if (nativeStreamOwnerRef.current === 'speed') {
        stopQuantumSensorStream();
        nativeStreamOwnerRef.current = 'none';
      }
      return;
    }

    const res = startQuantumSensorStream({ intervalMs: 50, sensors: ['gyroscope'] });
    if (!res.ok || !res.streaming) {
      gyroRateRef.current = null;
      return;
    }
    nativeStreamOwnerRef.current = 'speed';

    const unsubscribe = subscribeQuantumSensorEvents((ev) => {
      if (ev.sensor !== 'gyroscope' || ev.values.length < 3) return;
      if (ev.accuracyLabel === 'unreliable') {
        gyroRateRef.current = null;
        return;
      }
      const mag = Math.hypot(ev.values[0], ev.values[1], ev.values[2]);
      gyroRateRef.current = Number.isFinite(mag)
        ? { magRadPerSec: mag, timestampMs: Date.now() }
        : null;
    });

    return () => {
      unsubscribe();
      gyroRateRef.current = null;
      if (nativeStreamOwnerRef.current === 'speed') {
        stopQuantumSensorStream();
        nativeStreamOwnerRef.current = 'none';
      }
    };
  }, [activeTool, cameraStatus, trackingPaused, quantumCaps]);

  // Recompute native tilt distance cleanly when camera height slider moves in sensor mode
  useEffect(() => {
    if (tiltControlMode !== 'sensor' || !lastNativeRotationRef.current) return;
    if (lastNativeRotationAccuracyRef.current === 'unreliable') return;
    if (sensorSourceLabel !== 'rotationVector') return;
    setNativeTiltResult(
      computeTiltGroundDistanceFromRotationVector({
        rotationVector: lastNativeRotationRef.current,
        cameraHeightMeters: cameraHeightM,
      }),
    );
  }, [cameraHeightM, tiltControlMode, sensorSourceLabel]);

  // Web DeviceOrientationEvent fallback (only active when Sensor mode is selected & native rotationVector is unavailable)
  const attachWebOrientationListener = useCallback(() => {
    const onOrientation = (ev: DeviceOrientationEvent) => {
      if (tiltControlModeRef.current !== 'sensor') return;
      let received = false;
      if (typeof ev.beta === 'number' && Number.isFinite(ev.beta)) {
        setTiltBeta(ev.beta);
        received = true;
      }
      if (typeof ev.gamma === 'number' && Number.isFinite(ev.gamma)) {
        setTiltGamma(ev.gamma);
        received = true;
      }
      if (received) {
        lastSensorSampleMsRef.current = Date.now();
        setSensorSourceLabel('deviceOrientation');
        setSensorLive(true);
      }
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, []);

  useEffect(() => {
    const nativeHasRotation =
      quantumCaps?.platform === 'android' && quantumCaps.availableSensors.rotationVector.available;
    if (nativeHasRotation || tiltControlMode !== 'sensor') return;
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return;
    const ctor = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof ctor.requestPermission === 'function') {
      setNeedsIosSensorPermission(true);
      return;
    }
    return attachWebOrientationListener();
  }, [quantumCaps, tiltControlMode, attachWebOrientationListener]);

  // Sensor staleness watchdog (> 2000 ms marks live sensor as unavailable)
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (
        lastSensorSampleMsRef.current > 0 &&
        Date.now() - lastSensorSampleMsRef.current > SENSOR_STALE_TIMEOUT_MS
      ) {
        setSensorLive(false);
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, []);

  const requestIosMotionPermission = async () => {
    const ctor = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof ctor?.requestPermission !== 'function') return;
    try {
      const status = await ctor.requestPermission();
      if (status === 'granted') {
        setNeedsIosSensorPermission(false);
        setTiltControlMode('sensor');
        onToast('Tilt sensor enabled');
      }
    } catch {
      onToast('Tilt permission declined');
    }
  };

  // Real-time Cropped Optical Baseline Speed Loop (Phase 03.1)
  useEffect(() => {
    if (activeTool !== 'speed' || cameraStatus !== 'live' || trackingPaused) {
      prevFrameRef.current = null;
      prevCentroidVisualRef.current = null;
      motionTrackerRef.current.reset();
      setMotionEnergy(0);
      setLiveSpeedMps(0);
      setSpeedStatus(
        trackingPaused
          ? 'PAUSED'
          : cameraStatus === 'live'
            ? 'WAITING_FOR_FRAMES'
            : 'UNAVAILABLE',
      );
      return;
    }

    if (!analysisCanvasRef.current) {
      analysisCanvasRef.current = document.createElement('canvas');
    }
    const aCanvas = analysisCanvasRef.current;
    const aCtx = aCanvas.getContext('2d', { willReadFrequently: true });
    if (!aCtx) {
      setSpeedStatus('UNAVAILABLE');
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let rvfcId = 0;
    let lastFallbackVideoTime = -1;
    let lastAnalysisW = 0;
    let lastAnalysisH = 0;
    const tracker = motionTrackerRef.current;
    tracker.reset();
    prevFrameRef.current = null;
    prevCentroidVisualRef.current = null;
    setSpeedStatus('WAITING_FOR_FRAMES');

    const processVideoFrame = (frameTimeMs: number, frameKey: number) => {
      if (cancelled) return;
      const video = videoRef.current;
      const crop = coverCropRef.current;
      if (!video || video.readyState < 2 || !crop) {
        setSpeedStatus('WAITING_FOR_FRAMES');
        return;
      }

      const analysisSize = computeAnalysisDimensions(crop, 160);
      if (analysisSize.width !== lastAnalysisW || analysisSize.height !== lastAnalysisH) {
        lastAnalysisW = analysisSize.width;
        lastAnalysisH = analysisSize.height;
        aCanvas.width = analysisSize.width;
        aCanvas.height = analysisSize.height;
        // Frame buffer dimensions changed; reset baselines cleanly to avoid mismatch
        prevFrameRef.current = null;
        prevCentroidVisualRef.current = null;
        tracker.reset();
      }

      try {
        // Draw ONLY the exact visible CSS object-cover crop region
        aCtx.drawImage(
          video,
          crop.sx,
          crop.sy,
          crop.sWidth,
          crop.sHeight,
          0,
          0,
          analysisSize.width,
          analysisSize.height,
        );
        const imageData = aCtx.getImageData(0, 0, analysisSize.width, analysisSize.height);
        const curr = imageData.data;

        if (prevFrameRef.current && prevFrameRef.current.length === curr.length) {
          const analysis = computeFrameMotionDelta(
            prevFrameRef.current,
            curr,
            analysisSize.width,
            analysisSize.height,
            26,
          );
          setMotionEnergy(analysis.motionEnergy);

          const fov = previewFovRef.current;
          const gyroSample = gyroRateRef.current;
          const gyroFresh =
            gyroSample !== null && Date.now() - gyroSample.timestampMs <= 400
              ? gyroSample.magRadPerSec
              : null;

          const update = tracker.processSample({
            frameTimeMs,
            frameKey,
            motionEnergy: analysis.motionEnergy,
            centroidX: analysis.centroidX,
            centroidY: analysis.centroidY,
            hasValidMotion: analysis.hasValidMotion,
            planeDistanceM: planeDistanceRef.current,
            horizontalFovDeg: fov.horizontalFovDeg,
            verticalFovDeg: fov.verticalFovDeg,
            aspectRatio: crop.previewAspect,
            gyroAngularRateRadPerSec: gyroFresh,
          });

          if (update.accepted) {
            setSpeedStatus(update.status);
            setLiveSpeedMps(update.smoothedMps);
            if (update.status === 'ESTIMATED' && update.smoothedMps > 0.15) {
              setPeakSpeedMps((p) => Math.max(p, update.smoothedMps));
            }
          }

          // Render crosshair onto overlay canvas mapped 1:1 from visible analysis crop
          const overlay = overlayCanvasRef.current;
          if (overlay) {
            const ow = overlay.width;
            const oh = overlay.height;
            const oCtx = overlay.getContext('2d');
            if (oCtx) {
              oCtx.clearRect(0, 0, ow, oh);
              if (analysis.hasValidMotion && analysis.motionEnergy >= 0.012) {
                const mapped = mapAnalysisToOverlay(
                  analysis.centroidX * analysisSize.width,
                  analysis.centroidY * analysisSize.height,
                  analysisSize,
                  ow,
                  oh,
                );
                if (mapped) {
                  const strokeColor =
                    update.status === 'CAMERA_MOVING_UNCOMPENSATED'
                      ? '#f59e0b'
                      : themeHexRef.current;
                  oCtx.strokeStyle = strokeColor;
                  oCtx.lineWidth = 2;
                  oCtx.beginPath();
                  oCtx.arc(mapped.x, mapped.y, 18 + analysis.motionEnergy * 42, 0, Math.PI * 2);
                  oCtx.stroke();

                  const prevVis = prevCentroidVisualRef.current;
                  if (prevVis) {
                    oCtx.beginPath();
                    oCtx.moveTo(prevVis.x * ow, prevVis.y * oh);
                    oCtx.lineTo(mapped.x, mapped.y);
                    oCtx.stroke();
                  }

                  oCtx.fillStyle = strokeColor;
                  oCtx.beginPath();
                  oCtx.arc(mapped.x, mapped.y, 4, 0, Math.PI * 2);
                  oCtx.fill();

                  prevCentroidVisualRef.current = { x: analysis.centroidX, y: analysis.centroidY };
                }
              } else {
                prevCentroidVisualRef.current = null;
              }
            }
          }
        }

        if (!prevFrameRef.current || prevFrameRef.current.length !== curr.length) {
          prevFrameRef.current = new Uint8ClampedArray(curr);
        } else {
          prevFrameRef.current.set(curr);
        }
      } catch {
        // Ignore transient video draw frames
      }
    };

    const videoEl: VideoWithOptionalRvfc | null = videoRef.current;
    const useRvfc = Boolean(videoEl && typeof videoEl.requestVideoFrameCallback === 'function');

    if (useRvfc && videoEl) {
      const onVideoFrame = (nowMs: number, metadata: VideoFrameCallbackMetadataLike) => {
        if (cancelled) return;
        const frameTimeMs =
          typeof metadata.mediaTime === 'number' && Number.isFinite(metadata.mediaTime)
            ? metadata.mediaTime * 1000
            : nowMs;
        const frameKey =
          typeof metadata.presentedFrames === 'number' && Number.isFinite(metadata.presentedFrames)
            ? metadata.presentedFrames
            : frameTimeMs;
        processVideoFrame(frameTimeMs, frameKey);
        if (!cancelled && typeof videoEl.requestVideoFrameCallback === 'function') {
          rvfcId = videoEl.requestVideoFrameCallback(onVideoFrame);
        }
      };
      rvfcId = videoEl.requestVideoFrameCallback!(onVideoFrame);
    } else {
      const onRaf = (nowMs: number) => {
        if (cancelled) return;
        rafId = window.requestAnimationFrame(onRaf);
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        const mediaTimeSec = video.currentTime;
        // Reject duplicate video frames when rAF ticks faster than the camera frame rate
        if (!Number.isFinite(mediaTimeSec) || mediaTimeSec === lastFallbackVideoTime) {
          return;
        }
        lastFallbackVideoTime = mediaTimeSec;
        const frameTimeMs = mediaTimeSec > 0 ? mediaTimeSec * 1000 : nowMs;
        processVideoFrame(frameTimeMs, frameTimeMs);
      };
      rafId = window.requestAnimationFrame(onRaf);
    }

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (rvfcId && videoEl && typeof videoEl.cancelVideoFrameCallback === 'function') {
        videoEl.cancelVideoFrameCallback(rvfcId);
      }
      const oCtx = overlayCanvasRef.current?.getContext('2d');
      if (oCtx && overlayCanvasRef.current) {
        oCtx.clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
      }
    };
  }, [activeTool, cameraStatus, trackingPaused]);

  // Derived distance measurements (explicitly tracking calibration status)
  const activePreset = useMemo(
    () => AR_REFERENCE_PRESETS.find((p) => p.id === presetId) ?? AR_REFERENCE_PRESETS[3],
    [presetId],
  );
  const realHeightCm =
    presetId === 'custom' ? Math.max(0.5, Number(customHeightCm) || 20) : activePreset.heightCm;

  const tiltEvaluation = useMemo<TiltGroundDistanceResult>(() => {
    if (tiltControlMode === 'manual') {
      return computeTiltGroundDistanceFromEuler({
        cameraHeightMeters: cameraHeightM,
        betaDeg: tiltBeta,
        gammaDeg: tiltGamma,
        source: 'manual_slider',
      });
    }
    if (!sensorLive) {
      return {
        distanceM: null,
        depressionAngleDeg: null,
        rollDeg: null,
        status: 'UNAVAILABLE',
        source: 'none',
        reason: 'Live orientation sensor unavailable or stale. Switch to Manual mode to adjust tilt.',
      };
    }
    if (sensorSourceLabel === 'rotationVector' && nativeTiltResult) {
      return nativeTiltResult;
    }
    return computeTiltGroundDistanceFromEuler({
      cameraHeightMeters: cameraHeightM,
      betaDeg: tiltBeta,
      gammaDeg: tiltGamma,
      source: 'device_orientation',
    });
  }, [tiltControlMode, sensorLive, sensorSourceLabel, nativeTiltResult, cameraHeightM, tiltBeta, tiltGamma]);

  const liveDistanceM = useMemo(() => {
    if (distanceMethod === 'tilt') {
      return tiltEvaluation.distanceM;
    }
    const vFovForPinhole =
      previewFov.verticalFovDeg !== null
        ? previewFov.verticalFovDeg
        : MANUAL_PINHOLE_FALLBACK_VFOV_DEG;
    return estimateDistanceFromPinholeMeters({
      realHeightCm,
      apparentFraction: bracketPercent / 100,
      verticalFovDeg: vFovForPinhole,
    });
  }, [distanceMethod, tiltEvaluation.distanceM, previewFov.verticalFovDeg, realHeightCm, bracketPercent]);

  const distanceCalibrationStatus: MeasurementCalibrationStatus =
    distanceMethod === 'tilt'
      ? tiltEvaluation.status
      : previewFov.verticalFovDeg !== null
        ? previewFov.status
        : 'APPROXIMATE';

  const effectiveDistanceM = lockedDistanceM ?? liveDistanceM;
  const effectiveSpeedMps = cameraStatus === 'live' ? liveSpeedMps : manualSpeedMps;
  const activeDistanceUnitDef =
    DISTANCE_UNITS.find((u) => u.id === distanceUnit) ?? DISTANCE_UNITS[0];
  const activeSpeedUnitDef = SPEED_UNITS.find((u) => u.id === speedUnit) ?? SPEED_UNITS[0];

  const handleLockDistance = () => {
    const dM = effectiveDistanceM;
    if (dM === null) {
      soundEngine.playError();
      onToast('No valid distance reading');
      return;
    }
    soundEngine.playArLockBeep();
    setLockedDistanceM(dM);
    const converted = convertDistanceFromMeters(dM, distanceUnit);
    const formatted = formatQuantumNumber(Number(converted.toFixed(distanceUnit === 'cm' || distanceUnit === 'in' ? 1 : 2)));
    onSendValueToCalc({
      expression: `AR_DIST(${formatted}${activeDistanceUnitDef.symbol})`,
      result: formatted,
      label: `Distance locked: ${formatted} ${activeDistanceUnitDef.symbol}`,
      switchToCalc: false,
      addToHistory: true,
    });
  };

  const handleCaptureSpeed = () => {
    soundEngine.playSpeedCapture();
    const converted = convertSpeedFromMps(effectiveSpeedMps, speedUnit);
    const formatted = formatQuantumNumber(Number(converted.toFixed(2)));
    onSendValueToCalc({
      expression: `AR_SPEED(${formatted}${activeSpeedUnitDef.symbol})`,
      result: formatted,
      label: `Speed captured: ${formatted} ${activeSpeedUnitDef.symbol}`,
      switchToCalc: true,
      addToHistory: true,
    });
  };

  const handleSendKineticEnergy = () => {
    const massKg = Number(massKgInput);
    const ke = computeKineticEnergyJoules(massKg, effectiveSpeedMps);
    if (ke === null) {
      soundEngine.playError();
      onToast('Enter a valid mass (kg)');
      return;
    }
    soundEngine.playEquals();
    const speedRounded = Number(effectiveSpeedMps.toFixed(2));
    const formattedKe = formatQuantumNumber(Number(ke.toFixed(2)));
    onSendValueToCalc({
      expression: `0.5×${massKg}×${speedRounded}^2`,
      result: formattedKe,
      label: `Kinetic energy sent: ${formattedKe} J`,
      switchToCalc: true,
      addToHistory: true,
    });
  };

  // AI Math OCR submission helper
  const runMathOcrOnDataUrl = async (dataUrl: string) => {
    soundEngine.playLaserSweep();
    setOcrPreviewUrl(dataUrl);
    setOcrError(null);
    setOcrResult(null);
    setOcrScanning(true);

    try {
      const response = await fetch(resolveApiUrl('/api/jarvis/math-ocr'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: dataUrl, angleMode }),
      });
      const payload = (await response.json()) as Partial<MathOcrResult> & { error?: string };
      if (!response.ok) {
        soundEngine.playError();
        setOcrError(payload.error || `OCR request failed (HTTP ${response.status}).`);
        return;
      }

      const parsed: MathOcrResult = {
        expression: String(payload.expression || '').trim(),
        result: String(payload.result || '').trim(),
        steps: Array.isArray(payload.steps) ? payload.steps : [],
        latex: payload.latex,
        summary: String(payload.summary || 'Scan complete.'),
        confidence:
          payload.confidence === 'high' || payload.confidence === 'medium' || payload.confidence === 'low'
            ? payload.confidence
            : 'medium',
      };
      setOcrResult(parsed);

      if (parsed.expression && parsed.result) {
        soundEngine.playArLockBeep();
        onSendValueToCalc({
          expression: parsed.expression,
          result: parsed.result,
          label: `OCR solved: ${parsed.expression} = ${parsed.result}`,
          switchToCalc: false,
          addToHistory: true,
        });
      } else {
        soundEngine.playError();
        setOcrError(parsed.summary || 'No readable equation found in frame.');
      }
    } catch {
      soundEngine.playError();
      setOcrError('Network error reaching AI Math OCR server.');
    } finally {
      setOcrScanning(false);
    }
  };

  const handleScanLiveFrame = () => {
    const video = videoRef.current;
    if (cameraStatus !== 'live' || !video || video.readyState < 2) {
      // Guide user smoothly to Upload Image when live camera isn't active
      fileInputRef.current?.click();
      return;
    }
    const maxW = 1280;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(320, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(240, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    void runMathOcrOnDataUrl(dataUrl);
  };

  const handleUploadOcrImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void runMathOcrOnDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Speedometer gauge arc math (220° sweep)
  const displayedSpeedVal = convertSpeedFromMps(effectiveSpeedMps, speedUnit);
  const maxGaugeVal = speedUnit === 'ms' ? 30 : speedUnit === 'mph' ? 65 : 100;
  const speedPct = Math.min(1, displayedSpeedVal / maxGaugeVal);
  const gaugeRadius = 70;
  const gaugeArcLen = (220 / 360) * 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeArcLen * (1 - speedPct);

  return (
    <div data-testid="quantum-ar-hud" className="cq-glass-accent cq-panel-enter rounded-3xl p-4 sm:p-6 space-y-5">
      {/* AR Sub-Tool Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-950/70 border border-slate-800/80">
          {(
            [
              { id: 'distance', label: 'Distance', full: 'Spatial Caliper', icon: Crosshair },
              { id: 'speed', label: 'Speed', full: 'Velocity HUD', icon: Gauge },
              { id: 'ocr', label: 'Math OCR', full: 'AI Math OCR', icon: ScanLine },
            ] as const
          ).map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                data-testid={`ar-tool-${tool.id}`}
                onClick={() => {
                  soundEngine.playClick();
                  onChangeTool(tool.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-all ${
                  active ? 'text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
                }`}
                style={
                  active
                    ? { background: theme.hex, boxShadow: `0 0 16px rgba(${theme.rgb}, 0.42)` }
                    : undefined
                }
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="sm:hidden">{tool.label}</span>
                <span className="hidden sm:inline">{tool.full}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
              cameraStatus === 'live'
                ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-400/35 bg-amber-500/10 text-amber-200'
            }`}
          >
            {cameraStatus === 'live' ? (
              <>
                <Camera className="w-3 h-3" aria-hidden="true" />
                <span>CAM LIVE</span>
              </>
            ) : (
              <>
                <CameraOff className="w-3 h-3" aria-hidden="true" />
                <span>{cameraStatus === 'initializing' ? 'INIT...' : 'SENSOR SIM'}</span>
              </>
            )}
          </span>
          {cameraStatus !== 'live' && cameraStatus !== 'initializing' && (
            <button
              type="button"
              onClick={() => setRetryToken((t) => t + 1)}
              className="cq-glass inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-slate-300 hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Holographic Viewfinder */}
      <div
        ref={previewContainerRef}
        className="relative w-full aspect-[16/10] sm:aspect-[16/9] max-h-[420px] rounded-2xl overflow-hidden bg-[#02050b] border border-slate-700/70"
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={syncVideoMetrics}
          onResize={syncVideoMetrics}
          className={`w-full h-full object-cover ${cameraStatus === 'live' ? 'opacity-90' : 'opacity-0'}`}
        />

        {/* Optical flow tracking canvas */}
        <canvas
          ref={overlayCanvasRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 w-full h-full ${
            activeTool === 'speed' ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Fallback holographic grid backdrop when camera is unavailable */}
        {cameraStatus !== 'live' && (
          <div className="absolute inset-0 cq-hud-grid opacity-95">
            {ocrPreviewUrl && activeTool === 'ocr' ? (
              <img
                src={ocrPreviewUrl}
                alt="Captured math equation preview"
                className="absolute inset-0 w-full h-full object-contain bg-black/80"
              />
            ) : (
              <div
                className={`pointer-events-none absolute rounded-lg bg-slate-950/75 border border-slate-800/80 px-2.5 py-1 backdrop-blur-md ${
                  activeTool === 'speed'
                    ? 'top-4 left-1/2 -translate-x-1/2'
                    : 'bottom-4 right-4'
                }`}
              >
                <p className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
                  {cameraStatus === 'initializing' ? 'Sensor Init' : 'Standby · Sim Active'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Holographic Corner Brackets */}
        <div className="pointer-events-none absolute inset-3" aria-hidden="true">
          <div className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 rounded-tl-md" style={{ borderColor: theme.hex }} />
          <div className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 rounded-tr-md" style={{ borderColor: theme.hex }} />
          <div className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 rounded-bl-md" style={{ borderColor: theme.hex }} />
          <div className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 rounded-br-md" style={{ borderColor: theme.hex }} />
        </div>

        {/* Tool 1 Overlay: Spatial Caliper Reticle & Pitch Horizon */}
        {activeTool === 'distance' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {/* Horizon tilt bar */}
            <div
              className="absolute w-48 sm:w-64 h-px opacity-55 transition-transform duration-100"
              style={{
                background: theme.hex,
                transform: `rotate(${Math.max(-28, Math.min(28, tiltGamma))}deg)`,
              }}
            />
            {/* Dynamic caliper brackets synced to bracketPercent */}
            <div
              className="cq-reticle-pulse relative w-32 sm:w-44 border-y-2 transition-all duration-100 flex items-center justify-center"
              style={{
                height: `${Math.max(12, Math.min(90, bracketPercent))}%`,
                borderColor: lockedDistanceM !== null ? '#10b981' : theme.hex,
                boxShadow: `0 0 24px rgba(${theme.rgb}, 0.25)`,
              }}
            >
              <Crosshair
                className="w-6 h-6 opacity-90"
                style={{ color: lockedDistanceM !== null ? '#10b981' : theme.hex }}
                aria-hidden="true"
              />
            </div>

            {/* Live HUD readout pill */}
            <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-xl bg-slate-950/85 border border-slate-700/80 backdrop-blur-md flex items-center gap-2 font-mono tabular-nums">
              <span className="text-lg sm:text-xl font-bold" style={{ color: lockedDistanceM !== null ? '#34d399' : theme.hex }}>
                {formatDistanceFromMeters(effectiveDistanceM, distanceUnit)} {activeDistanceUnitDef.symbol}
              </span>
              {lockedDistanceM !== null && (
                <Lock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              )}
            </div>

            {/* Pitch telemetry badge */}
            <div className="absolute bottom-4 left-4 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800 text-[10px] font-mono text-slate-300 flex items-center gap-1.5">
              <Compass className="w-3 h-3" style={{ color: theme.hex }} aria-hidden="true" />
              <span>PITCH {tiltBeta.toFixed(1)}°</span>
              {tiltControlMode === 'manual' ? (
                <span className="text-amber-300">· MANUAL</span>
              ) : sensorLive ? (
                <span className="text-emerald-400">· LIVE</span>
              ) : (
                <span className="text-slate-400">· STALE</span>
              )}
            </div>

            {/* Calibration status badge */}
            <div className="absolute bottom-4 right-4 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800 text-[10px] font-mono">
              <span
                className={
                  distanceCalibrationStatus === 'CALIBRATED'
                    ? 'text-emerald-400'
                    : distanceCalibrationStatus === 'APPROXIMATE'
                      ? 'text-amber-300'
                      : 'text-rose-300'
                }
              >
                {formatCalibrationBadge(distanceCalibrationStatus)}
              </span>
            </div>
          </div>
        )}

        {/* Tool 2 Overlay: Optical Velocity Telemetry */}
        {activeTool === 'speed' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-200">
              <span className="px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800">
                FLOW ENERGY {(motionEnergy * 100).toFixed(0)}%
              </span>
              <span
                data-testid="ar-speed-status-badge"
                className={`px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800 ${
                  speedStatus === 'ESTIMATED'
                    ? 'text-emerald-400'
                    : speedStatus === 'CAMERA_MOVING_UNCOMPENSATED' ||
                        speedStatus === 'UNCALIBRATED' ||
                        speedStatus === 'LOW_CONFIDENCE'
                      ? 'text-amber-300'
                      : 'text-slate-300'
                }`}
              >
                {formatSpeedStatusLabel(speedStatus)}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800">
                PLANE {planeDistanceM.toFixed(1)} m
              </span>
            </div>
            <div className="self-center text-center px-5 py-2 rounded-2xl bg-slate-950/82 border border-slate-700/80 backdrop-blur-md">
              <p className="font-mono tabular-nums text-3xl sm:text-4xl font-bold" style={{ color: theme.hex }}>
                {formatSpeedFromMps(effectiveSpeedMps, speedUnit)}
                <span className="text-xs sm:text-sm font-medium text-slate-300 ml-1.5">
                  {activeSpeedUnitDef.symbol}
                </span>
              </p>
            </div>
          </div>
        )}

        {/* Tool 3 Overlay: AI Math OCR Laser Scan Beam */}
        {activeTool === 'ocr' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-5">
            <div
              className="relative w-full max-w-md h-3/5 rounded-xl border border-dashed"
              style={{ borderColor: `rgba(${theme.rgb}, 0.7)` }}
            >
              <div
                className={`${ocrScanning ? 'cq-laser-scan' : ''} absolute left-2 right-2 h-0.5 rounded-full`}
                style={{
                  top: ocrScanning ? undefined : '50%',
                  background: theme.hex,
                  boxShadow: `0 0 18px ${theme.hex}, 0 0 36px ${theme.hex}`,
                }}
              />
              <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-mono uppercase tracking-wider text-slate-300">
                {ocrScanning ? 'Analyzing equation via Gemini Vision...' : 'Align formula inside scanning window'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* ================= TOOL 1 CONTROLS: SPATIAL CALIPER ================= */}
      {activeTool === 'distance' && (
        <div data-testid="ar-panel-distance" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-slate-950/75 border border-slate-800 p-0.5">
              {(['pinhole', 'tilt'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setLockedDistanceM(null);
                    setDistanceMethod(m);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-all ${
                    distanceMethod === m ? 'text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                  style={distanceMethod === m ? { background: theme.hex } : undefined}
                >
                  {m === 'pinhole' ? 'Pinhole Caliper' : 'Tilt Ground Plane'}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg bg-slate-950/75 border border-slate-800 p-0.5">
              {DISTANCE_UNITS.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  data-testid={`ar-dist-unit-${u.id}`}
                  onClick={() => {
                    soundEngine.playClick();
                    setDistanceUnit(u.id);
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono cursor-pointer ${
                    distanceUnit === u.id ? 'text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                  style={distanceUnit === u.id ? { background: theme.hex } : undefined}
                >
                  {u.symbol}
                </button>
              ))}
            </div>
          </div>

          {distanceMethod === 'pinhole' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3 space-y-1.5 block">
                <span className="text-[11px] text-slate-400">Reference Target</span>
                <select
                  value={presetId}
                  onChange={(e) => {
                    setLockedDistanceM(null);
                    setPresetId(e.target.value);
                  }}
                  aria-label="Reference object preset"
                  className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none"
                >
                  {AR_REFERENCE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} ({p.heightCm} cm)
                    </option>
                  ))}
                </select>
                {presetId === 'custom' && (
                  <input
                    type="number"
                    min="0.5"
                    step="0.1"
                    value={customHeightCm}
                    onChange={(e) => {
                      setLockedDistanceM(null);
                      setCustomHeightCm(e.target.value);
                    }}
                    placeholder="Height in cm"
                    className="w-full mt-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-xs text-slate-100"
                  />
                )}
              </label>

              <label className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3 space-y-2 block">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Bracket Height Match</span>
                  <span className="font-mono text-slate-100">{bracketPercent}% of frame</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={88}
                  value={bracketPercent}
                  data-testid="ar-bracket-slider"
                  onChange={(e) => {
                    setLockedDistanceM(null);
                    setBracketPercent(Number(e.target.value));
                  }}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
                <p className="text-[10px] text-slate-500">
                  {previewFov.verticalFovDeg !== null
                    ? `Keep target upright & parallel to camera (${previewFov.status}, vFOV ${previewFov.verticalFovDeg.toFixed(1)}°).`
                    : 'Approximate estimate (uncalibrated preview FOV). Keep target upright & parallel to camera.'}
                </p>
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3 space-y-2 block">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Camera Height (above ground)</span>
                  <span className="font-mono text-slate-100">{cameraHeightM.toFixed(2)} m</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.2}
                  step={0.05}
                  value={cameraHeightM}
                  onChange={(e) => {
                    setLockedDistanceM(null);
                    setCameraHeightM(Number(e.target.value));
                  }}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
                {tiltEvaluation.reason && (
                  <p className="text-[10px] text-amber-300/90">{tiltEvaluation.reason}</p>
                )}
              </label>

              <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-400">Tilt Angle (Beta)</span>
                  <div className="inline-flex items-center gap-1.5">
                    <div className="inline-flex rounded-md bg-slate-900 border border-slate-700 p-0.5 text-[10px] font-mono">
                      {(['sensor', 'manual'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          data-testid={`ar-tilt-mode-${mode}`}
                          onClick={() => {
                            soundEngine.playClick();
                            setLockedDistanceM(null);
                            if (mode === 'manual') {
                              setTiltGamma(0);
                            }
                            setTiltControlMode(mode);
                          }}
                          className={`px-1.5 py-0.5 rounded cursor-pointer ${
                            tiltControlMode === mode
                              ? 'text-slate-950 font-bold'
                              : 'text-slate-400 hover:text-white'
                          }`}
                          style={tiltControlMode === mode ? { background: theme.hex } : undefined}
                        >
                          {mode === 'sensor' ? 'Sensor' : 'Manual'}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono text-slate-100">{tiltBeta.toFixed(1)}°</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={8}
                  max={84}
                  step={0.5}
                  value={tiltBeta}
                  aria-label="Tilt angle beta degrees"
                  onChange={(e) => {
                    setLockedDistanceM(null);
                    setTiltControlMode('manual');
                    setTiltGamma(0);
                    setTiltBeta(Number(e.target.value));
                  }}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
                {needsIosSensorPermission && (
                  <button
                    type="button"
                    onClick={() => void requestIosMotionPermission()}
                    className="mt-1 px-2.5 py-1 rounded-lg bg-slate-800 text-[10px] font-medium text-cyan-300 cursor-pointer"
                  >
                    Enable iOS Tilt Sensor
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-testid="ar-lock-distance-btn"
              onClick={handleLockDistance}
              className="cq-accent-btn flex-1 min-w-0 sm:min-w-[160px] py-2.5 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Lock Distance ({formatDistanceFromMeters(effectiveDistanceM, distanceUnit)}{' '}
                {activeDistanceUnitDef.symbol})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (effectiveDistanceM === null) return;
                const val = Number(convertDistanceFromMeters(effectiveDistanceM, distanceUnit).toFixed(2));
                soundEngine.playArLockBeep();
                onSendValueToMemory(val, `Saved ${val} ${activeDistanceUnitDef.symbol} to Memory`);
              }}
              className="cq-glass py-2.5 px-4 rounded-xl text-xs font-mono font-semibold text-slate-200 hover:text-white cursor-pointer"
            >
              → M+
            </button>
            {lockedDistanceM !== null && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setLockedDistanceM(null);
                }}
                className="cq-glass py-2.5 px-3 rounded-xl text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                Unlock
              </button>
            )}
          </div>
        </div>
      )}

      {/* ================= TOOL 2 CONTROLS: OPTICAL VELOCITY HUD ================= */}
      {activeTool === 'speed' && (
        <div data-testid="ar-panel-speed" className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4 items-center">
          {/* Digital Speedometer Arc Gauge */}
          <div className="relative mx-auto w-[176px] h-[156px] flex items-center justify-center">
            <svg width="176" height="156" viewBox="0 0 176 156" className="overflow-visible">
              <circle
                cx="88"
                cy="92"
                r={gaugeRadius}
                fill="none"
                stroke="rgba(148,163,184,0.18)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${gaugeArcLen} 600`}
                transform="rotate(160 88 92)"
              />
              <circle
                cx="88"
                cy="92"
                r={gaugeRadius}
                fill="none"
                stroke={theme.hex}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${gaugeArcLen} 600`}
                strokeDashoffset={gaugeOffset}
                transform="rotate(160 88 92)"
                style={{ filter: `drop-shadow(0 0 8px rgba(${theme.rgb}, 0.7))`, transition: 'stroke-dashoffset 120ms linear' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pt-5">
              <span className="font-mono tabular-nums text-3xl font-bold text-slate-50">
                {formatSpeedFromMps(effectiveSpeedMps, speedUnit)}
              </span>
              <span className="text-[11px] font-mono" style={{ color: theme.hex }}>
                {activeSpeedUnitDef.symbol}
              </span>
              <span className="mt-1 text-[10px] font-mono text-slate-400">
                PEAK {formatSpeedFromMps(peakSpeedMps, speedUnit)}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-slate-950/75 border border-slate-800 p-0.5">
                {SPEED_UNITS.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    data-testid={`ar-speed-unit-${u.id}`}
                    onClick={() => {
                      soundEngine.playClick();
                      setSpeedUnit(u.id);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-mono cursor-pointer ${
                      speedUnit === u.id ? 'text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                    }`}
                    style={speedUnit === u.id ? { background: theme.hex } : undefined}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setTrackingPaused((p) => !p);
                  soundEngine.playToggle(trackingPaused);
                }}
                className="cq-glass px-3 py-1.5 rounded-lg text-[11px] font-medium text-slate-200 hover:text-white cursor-pointer"
              >
                {trackingPaused ? 'Resume Tracking' : 'Pause Tracking'}
              </button>
            </div>

            <label className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3 space-y-1.5 block">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Target Plane Distance</span>
                <span className="font-mono text-slate-100">{planeDistanceM.toFixed(1)} m</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={25}
                step={0.5}
                value={planeDistanceM}
                onChange={(e) => setPlaneDistanceM(Number(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </label>

            {cameraStatus !== 'live' && (
              <label className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3 space-y-1.5 block">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Simulated Optical Velocity (No Camera)</span>
                  <span className="font-mono text-slate-100">
                    {formatSpeedFromMps(manualSpeedMps, speedUnit)} {activeSpeedUnitDef.symbol}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={28}
                  step={0.2}
                  value={manualSpeedMps}
                  data-testid="ar-manual-speed-slider"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setManualSpeedMps(v);
                    setPeakSpeedMps((p) => Math.max(p, v));
                  }}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </label>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="ar-capture-speed-btn"
                onClick={handleCaptureSpeed}
                className="cq-accent-btn flex-1 min-w-0 sm:min-w-[140px] py-2.5 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Capture Speed</span>
              </button>
              <div className="inline-flex items-center gap-1.5 cq-glass rounded-xl px-2.5 py-1.5">
                <span className="text-[10px] font-mono text-slate-400">m(kg)</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.1"
                  value={massKgInput}
                  onChange={(e) => setMassKgInput(e.target.value)}
                  aria-label="Mass in kilograms for kinetic energy"
                  className="w-12 bg-transparent font-mono text-xs text-slate-100 focus:outline-none text-right"
                />
                <button
                  type="button"
                  onClick={handleSendKineticEnergy}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono cursor-pointer"
                  style={{ color: theme.hex }}
                >
                  <Zap className="w-3 h-3" aria-hidden="true" />
                  <span>KE</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setPeakSpeedMps(0);
                  setManualSpeedMps(0);
                }}
                className="cq-glass py-2.5 px-3 rounded-xl text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= TOOL 3 CONTROLS: AI MATH OCR SCANNER ================= */}
      {activeTool === 'ocr' && (
        <div data-testid="ar-panel-ocr" className="space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleUploadOcrImage}
          />
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-testid="ar-ocr-scan-btn"
              disabled={ocrScanning}
              onClick={handleScanLiveFrame}
              className="cq-accent-btn flex-1 min-w-0 sm:min-w-[160px] py-3 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {ocrScanning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Scanning &amp; Solving...</span>
                </>
              ) : (
                <>
                  <ScanLine className="w-4 h-4" aria-hidden="true" />
                  <span>{cameraStatus === 'live' ? 'Scan & Solve' : 'Upload & Solve Equation'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              data-testid="ar-ocr-upload-btn"
              disabled={ocrScanning}
              onClick={() => fileInputRef.current?.click()}
              className="cq-glass py-3 px-4 rounded-xl text-xs font-medium text-slate-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload Photo</span>
            </button>
          </div>

          {ocrError && (
            <div className="rounded-xl bg-rose-500/12 border border-rose-500/40 px-4 py-3 text-xs text-rose-200">
              {ocrError}
            </div>
          )}

          {ocrResult && (
            <div
              data-testid="ar-ocr-result-card"
              className="rounded-2xl bg-slate-950/80 border border-slate-700/70 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Extracted Formula · {ocrResult.confidence.toUpperCase()} Confidence
                  </p>
                  <p className="font-mono text-sm sm:text-base text-slate-100 break-all">
                    {ocrResult.expression}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-mono text-slate-400">Result</p>
                  <p className="font-mono text-2xl font-bold tabular-nums" style={{ color: theme.hex }}>
                    {ocrResult.result}
                  </p>
                </div>
              </div>

              {ocrResult.steps.length > 0 && (
                <ol className="space-y-1 border-t border-slate-800 pt-2.5 text-xs text-slate-300 list-decimal list-inside">
                  {ocrResult.steps.map((step, i) => (
                    <li key={i} className="leading-relaxed">
                      {step}
                    </li>
                  ))}
                </ol>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    onSendValueToCalc({
                      expression: ocrResult.expression,
                      result: ocrResult.result,
                      label: 'Imported into Quantum Calc',
                      switchToCalc: true,
                      addToHistory: false,
                    })
                  }
                  className="cq-accent-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open in Calculator</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

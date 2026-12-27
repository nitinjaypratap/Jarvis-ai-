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
import { formatQuantumNumber } from './quantumMath';
import { soundEngine } from './soundEngine';
import { resolveApiUrl } from '../lib/api';
import {
  getQuantumCapabilities,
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
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const prevCentroidRef = useRef<{ x: number; y: number; timeMs: number } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('initializing');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Spatial Caliper (Distance) state
  const [distanceMethod, setDistanceMethod] = useState<'pinhole' | 'tilt'>('pinhole');
  const [presetId, setPresetId] = useState<string>('a4');
  const [customHeightCm, setCustomHeightCm] = useState<string>('29.7');
  const [bracketPercent, setBracketPercent] = useState<number>(36); // apparent % of viewfinder height
  const [cameraHeightM, setCameraHeightM] = useState<number>(1.35);
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnitId>('m');
  const [tiltBeta, setTiltBeta] = useState<number>(48);
  const [tiltGamma, setTiltGamma] = useState<number>(0);
  const [sensorLive, setSensorLive] = useState<boolean>(false);
  const [needsIosSensorPermission, setNeedsIosSensorPermission] = useState<boolean>(false);
  const [lockedDistanceM, setLockedDistanceM] = useState<number | null>(null);

  // Optical Velocity (Speed) state
  const [speedUnit, setSpeedUnit] = useState<SpeedUnitId>('kmh');
  const [planeDistanceM, setPlaneDistanceM] = useState<number>(3.0);
  const [liveSpeedMps, setLiveSpeedMps] = useState<number>(0);
  const [peakSpeedMps, setPeakSpeedMps] = useState<number>(0);
  const [motionEnergy, setMotionEnergy] = useState<number>(0);
  const [manualSpeedMps, setManualSpeedMps] = useState<number>(0);
  const [massKgInput, setMassKgInput] = useState<string>('1.5');
  const [trackingPaused, setTrackingPaused] = useState<boolean>(false);

  // AI Math OCR Scanner state
  const [ocrScanning, setOcrScanning] = useState<boolean>(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<MathOcrResult | null>(null);
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState<string | null>(null);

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
  }, []);

  // Safe Phase 03 capability probe (never starts an AR session or touches the camera stream)
  const onCapabilitiesLoadedRef = useRef(onCapabilitiesLoaded);
  onCapabilitiesLoadedRef.current = onCapabilitiesLoaded;
  const quantumCapsRef = useRef<QuantumHardwareCapabilities | null>(null);

  useEffect(() => {
    const caps = getQuantumCapabilities();
    quantumCapsRef.current = caps;
    onCapabilitiesLoadedRef.current?.(caps);
  }, []);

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
  }, [retryToken, stopCameraHardware]);

  // DeviceOrientation tilt sensor listener (for Spatial Caliper)
  useEffect(() => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return;
    const ctor = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof ctor.requestPermission === 'function') {
      setNeedsIosSensorPermission(true);
      return;
    }

    const onOrientation = (ev: DeviceOrientationEvent) => {
      if (typeof ev.beta === 'number' && Number.isFinite(ev.beta)) {
        setTiltBeta(ev.beta);
        setSensorLive(true);
      }
      if (typeof ev.gamma === 'number' && Number.isFinite(ev.gamma)) {
        setTiltGamma(ev.gamma);
      }
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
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
        const onOrientation = (ev: DeviceOrientationEvent) => {
          if (typeof ev.beta === 'number') {
            setTiltBeta(ev.beta);
            setSensorLive(true);
          }
          if (typeof ev.gamma === 'number') setTiltGamma(ev.gamma);
        };
        window.addEventListener('deviceorientation', onOrientation);
        onToast('Tilt sensor enabled');
      }
    } catch {
      onToast('Tilt permission declined');
    }
  };

  // Real-time Optical Flow / Delta-Pixel Speed Tracking Loop
  useEffect(() => {
    if (activeTool !== 'speed' || cameraStatus !== 'live' || trackingPaused) {
      prevFrameRef.current = null;
      prevCentroidRef.current = null;
      return;
    }

    const analysisW = 128;
    const analysisH = 72;
    if (!analysisCanvasRef.current) {
      analysisCanvasRef.current = document.createElement('canvas');
    }
    const aCanvas = analysisCanvasRef.current;
    aCanvas.width = analysisW;
    aCanvas.height = analysisH;
    const aCtx = aCanvas.getContext('2d', { willReadFrequently: true });
    if (!aCtx) return;

    let rafId = 0;
    let lastSampleMs = 0;
    let smoothSpeed = 0;

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (nowMs - lastSampleMs < 85) return; // ~12 Hz optical flow sampling for cool low CPU
      lastSampleMs = nowMs;

      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      try {
        aCtx.drawImage(video, 0, 0, analysisW, analysisH);
        const imageData = aCtx.getImageData(0, 0, analysisW, analysisH);
        const curr = imageData.data;

        if (prevFrameRef.current) {
          const analysis = computeFrameMotionDelta(prevFrameRef.current, curr, analysisW, analysisH, 26);
          setMotionEnergy(analysis.motionEnergy);

          const prevC = prevCentroidRef.current;
          let instantaneousMps = 0;
          if (prevC && analysis.motionEnergy >= 0.012) {
            const dt = (nowMs - prevC.timeMs) / 1000;
            instantaneousMps = estimateVelocityMps({
              deltaNormX: analysis.centroidX - prevC.x,
              deltaNormY: analysis.centroidY - prevC.y,
              deltaSec: dt,
              planeDistanceM,
              motionEnergy: analysis.motionEnergy,
            });
          }

          smoothSpeed = smoothSpeed * 0.62 + instantaneousMps * 0.38;
          if (smoothSpeed < 0.04) smoothSpeed = 0;
          setLiveSpeedMps(smoothSpeed);
          if (smoothSpeed > 0.15) {
            setPeakSpeedMps((p) => Math.max(p, smoothSpeed));
          }

          // Draw tracking crosshair onto overlay canvas
          const overlay = overlayCanvasRef.current;
          if (overlay) {
            const ow = overlay.width;
            const oh = overlay.height;
            const oCtx = overlay.getContext('2d');
            if (oCtx) {
              oCtx.clearRect(0, 0, ow, oh);
              if (analysis.motionEnergy >= 0.012) {
                const cx = analysis.centroidX * ow;
                const cy = analysis.centroidY * oh;
                oCtx.strokeStyle = theme.hex;
                oCtx.lineWidth = 2;
                oCtx.beginPath();
                oCtx.arc(cx, cy, 18 + analysis.motionEnergy * 42, 0, Math.PI * 2);
                oCtx.stroke();

                if (prevC) {
                  oCtx.beginPath();
                  oCtx.moveTo(prevC.x * ow, prevC.y * oh);
                  oCtx.lineTo(cx, cy);
                  oCtx.stroke();
                }

                oCtx.fillStyle = theme.hex;
                oCtx.beginPath();
                oCtx.arc(cx, cy, 4, 0, Math.PI * 2);
                oCtx.fill();
              }
            }
          }

          prevCentroidRef.current = {
            x: analysis.centroidX,
            y: analysis.centroidY,
            timeMs: nowMs,
          };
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

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      const oCtx = overlayCanvasRef.current?.getContext('2d');
      if (oCtx && overlayCanvasRef.current) {
        oCtx.clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
      }
    };
  }, [activeTool, cameraStatus, planeDistanceM, theme.hex, trackingPaused]);

  // Derived distance measurements
  const activePreset = useMemo(
    () => AR_REFERENCE_PRESETS.find((p) => p.id === presetId) ?? AR_REFERENCE_PRESETS[3],
    [presetId],
  );
  const realHeightCm =
    presetId === 'custom' ? Math.max(0.5, Number(customHeightCm) || 20) : activePreset.heightCm;

  const liveDistanceM = useMemo(() => {
    if (distanceMethod === 'tilt') {
      return estimateDistanceFromTiltMeters({ cameraHeightMeters: cameraHeightM, betaDeg: tiltBeta });
    }
    return estimateDistanceFromPinholeMeters({
      realHeightCm,
      apparentFraction: bracketPercent / 100,
    });
  }, [distanceMethod, cameraHeightM, tiltBeta, realHeightCm, bracketPercent]);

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
      <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] max-h-[420px] rounded-2xl overflow-hidden bg-[#02050b] border border-slate-700/70">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${cameraStatus === 'live' ? 'opacity-90' : 'opacity-0'}`}
        />

        {/* Optical flow tracking canvas */}
        <canvas
          ref={overlayCanvasRef}
          width={640}
          height={360}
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
              {sensorLive && <span className="text-emerald-400">· LIVE</span>}
            </div>
          </div>
        )}

        {/* Tool 2 Overlay: Optical Velocity Telemetry */}
        {activeTool === 'speed' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-200">
              <span className="px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800">
                FLOW ENERGY {(motionEnergy * 100).toFixed(0)}%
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
                  Match the glowing caliper brackets to the top and bottom of your target.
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
              </label>

              <label className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3 space-y-2 block">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Tilt Angle (Beta)</span>
                  <span className="font-mono text-slate-100">{tiltBeta.toFixed(1)}°</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={84}
                  step={0.5}
                  value={tiltBeta}
                  onChange={(e) => {
                    setLockedDistanceM(null);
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
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-testid="ar-lock-distance-btn"
              onClick={handleLockDistance}
              className="cq-accent-btn flex-1 min-w-[160px] py-2.5 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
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
                className="cq-accent-btn flex-1 min-w-[140px] py-2.5 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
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
              className="cq-accent-btn flex-1 min-w-[160px] py-3 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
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

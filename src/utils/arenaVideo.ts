import type {
  ArenaProviderSummary,
  ArenaVideoAspectRatio,
  ArenaVideoCameraPreset,
  ArenaVideoDuration,
  ArenaVideoFps,
  ArenaVideoResolution,
  ArenaVideoShot,
  ArenaVideoStudioState,
} from '../types/arena';

export const VIDEO_STUDIO_STORAGE_KEY = 'jarvis_arena_video_studio_v1';

export const VIDEO_ASPECT_RATIOS: Array<{ id: ArenaVideoAspectRatio; label: string }> = [
  { id: '16:9', label: '16:9 Widescreen' },
  { id: '9:16', label: '9:16 Vertical' },
  { id: '1:1', label: '1:1 Square' },
  { id: '21:9', label: '21:9 Anamorphic' },
];

export const VIDEO_DURATIONS: Array<{ id: ArenaVideoDuration; seconds: number }> = [
  { id: '4s', seconds: 4 },
  { id: '8s', seconds: 8 },
  { id: '12s', seconds: 12 },
  { id: '15s', seconds: 15 },
];

export const VIDEO_RESOLUTIONS: ArenaVideoResolution[] = ['720p', '1080p', '4K'];

export const VIDEO_FPS_OPTIONS: ArenaVideoFps[] = ['24fps', '30fps', '60fps'];

export const VIDEO_CAMERA_PRESETS: Array<{
  id: ArenaVideoCameraPreset;
  label: string;
  hint: string;
}> = [
  { id: 'cinematic_dolly', label: 'Cinematic Dolly', hint: 'Smooth motorized push/pull track' },
  { id: 'fpv_drone', label: 'FPV Drone Flythrough', hint: 'Dynamic banking aerial sweep' },
  { id: 'orbital_track', label: 'Orbital Tracking', hint: '180° arc around hero subject' },
  { id: 'static_tripod', label: 'Static Locked', hint: 'Clean architectural framing' },
  { id: 'handheld_doc', label: 'Handheld Doc', hint: 'Organic micro-motion realism' },
  { id: 'macro_push', label: 'Macro Push-In', hint: 'Tight detail reveal with shallow DOF' },
];

export const VIDEO_STUDIO_STARTERS: Array<{
  id: string;
  label: string;
  aspectRatio: ArenaVideoAspectRatio;
  duration: ArenaVideoDuration;
  cameraPreset: ArenaVideoCameraPreset;
  audioDirection: string;
  prompt: string;
  seedShots: Array<Omit<ArenaVideoShot, 'id'>>;
}> = [
  {
    id: 'cyber-car',
    label: 'Cybernetic Car Reveal',
    aspectRatio: '16:9',
    duration: '8s',
    cameraPreset: 'fpv_drone',
    audioDirection: 'Low turbine hum building into crisp electronic swell, rain hiss',
    prompt:
      'Jarvis ek matte-black autonomous electric sports car ki night neon rain mein cinematic video storyboard aur shot breakdown banao.',
    seedShots: [
      {
        title: 'Establishing Rain Sweep',
        durationSec: 3,
        cameraMove: 'fpv_drone',
        visualPrompt:
          'Low glide across wet obsidian asphalt reflecting cyan streetlights toward a silhouette in mist.',
        audioCue: 'Distant thunder + rain patter',
      },
      {
        title: 'Headlight Ignition Arc',
        durationSec: 3,
        cameraMove: 'orbital_track',
        visualPrompt:
          'Razor-thin LED lightbar sweeps awake across matte-carbon hood as droplets scatter off fenders.',
        audioCue: 'Harmonic turbine power-up chime',
      },
      {
        title: 'Rear Quarter Launch',
        durationSec: 2,
        cameraMove: 'cinematic_dolly',
        visualPrompt:
          'Rear diffuser glow cuts through steam trail as vehicle accelerates smoothly down avenue.',
        audioCue: 'Sub-bass whoosh',
      },
    ],
  },
  {
    id: 'jarvis-lab',
    label: 'JARVIS Command Lab Intro',
    aspectRatio: '16:9',
    duration: '12s',
    cameraPreset: 'orbital_track',
    audioDirection: 'Warm analog synth pad + subtle holographic glass clicks',
    prompt:
      'Create a 3-shot sci-fi product intro inside a dark glass laboratory where holographic HUD telemetry wraps around a glowing core.',
    seedShots: [
      {
        title: 'Core Awakening',
        durationSec: 4,
        cameraMove: 'macro_push',
        visualPrompt:
          'Tight push into concentric cyan glass rings rotating silently over brushed aluminum console.',
        audioCue: 'Soft resonant chime',
      },
      {
        title: 'Telemetry Unfold',
        durationSec: 4,
        cameraMove: 'orbital_track',
        visualPrompt:
          'Floating crisp vector graphs orbit the desk while soft rim lighting traces the curved display.',
        audioCue: 'Crisp UI tick sequence',
      },
      {
        title: 'Full Console Reveal',
        durationSec: 4,
        cameraMove: 'cinematic_dolly',
        visualPrompt:
          'Pull back to wide 16:9 studio desk showing dual workspace monitors locked in sync.',
        audioCue: 'Warm synth resolution',
      },
    ],
  },
  {
    id: 'vertical-reel',
    label: 'Vertical Product Teaser (9:16)',
    aspectRatio: '9:16',
    duration: '8s',
    cameraPreset: 'macro_push',
    audioDirection: 'Tight percussive beat with crisp foley clicks',
    prompt:
      'Build a 9:16 vertical reel storyboard showcasing anodized titanium wireless earbuds on dark slate.',
    seedShots: [
      {
        title: 'Magnetic Case Snap',
        durationSec: 4,
        cameraMove: 'macro_push',
        visualPrompt:
          'Top-down tight push as matte titanium lid lifts slowly under directional studio key light.',
        audioCue: 'Crisp metallic latch click',
      },
      {
        title: 'Zero-G Float Profile',
        durationSec: 4,
        cameraMove: 'orbital_track',
        visualPrompt:
          'Single sculpted earbud rotates smoothly in frame catching sharp silver rim highlights.',
        audioCue: 'Deep bass drop',
      },
    ],
  },
];

export const DEFAULT_VIDEO_STUDIO_STATE: ArenaVideoStudioState = {
  actionMode: 'storyboard',
  aspectRatio: '16:9',
  duration: '8s',
  resolution: '1080p',
  fps: '24fps',
  cameraPreset: 'cinematic_dolly',
  audioDirection: '',
  shots: [],
};

export interface VideoCapabilitySummary {
  canSynthesizeDirectly: boolean;
  recommendedAction: 'storyboard' | 'generate';
  headline: string;
  reason: string;
}

export function evaluateVideoGenerationCapability(
  serverProviders: ArenaProviderSummary[],
  localOnly: boolean,
): VideoCapabilitySummary {
  if (localOnly) {
    return {
      canSynthesizeDirectly: false,
      recommendedAction: 'storyboard',
      headline: 'Local-Only Privacy Mode Active',
      reason:
        'Cloud video synthesis is blocked by Local-Only mode. Use Storyboard Breakdown with a local Ollama/LM Studio model or attach reference frames locally.',
    };
  }

  const videoProvider = serverProviders.find(
    (p) => p.configured && p.capabilities.videoGeneration,
  );
  if (videoProvider) {
    return {
      canSynthesizeDirectly: true,
      recommendedAction: 'generate',
      headline: `${videoProvider.label} Video Ready`,
      reason: `Direct video synthesis is enabled via ${videoProvider.label}, alongside Storyboard & Shot Breakdown mode.`,
    };
  }

  return {
    canSynthesizeDirectly: false,
    recommendedAction: 'storyboard',
    headline: 'Storyboard Breakdown Mode Active',
    reason:
      'Direct Gemini Omni video generation requires a paid Gemini API key (setup was declined) and Grok does not synthesize raster video. Use Storyboard Breakdown to generate multi-shot timelines, camera blocking, and audio cues with your connected models.',
  };
}

export function createVideoShotId(): string {
  return `shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function buildVideoStoryboardInstructionPrompt(opts: {
  prompt: string;
  aspectRatio: ArenaVideoAspectRatio;
  duration: ArenaVideoDuration;
  resolution: ArenaVideoResolution;
  fps: ArenaVideoFps;
  cameraPreset: ArenaVideoCameraPreset;
  audioDirection: string;
  referenceImageTitle?: string;
}): string {
  const camMeta =
    VIDEO_CAMERA_PRESETS.find((c) => c.id === opts.cameraPreset) ?? VIDEO_CAMERA_PRESETS[0];

  const lines = [
    '[JARVIS Video Studio — Director Storyboard Breakdown]',
    `Target Format: ${opts.aspectRatio} | Total Duration: ${opts.duration} | Resolution: ${opts.resolution} @ ${opts.fps}`,
    `Primary Camera Style: ${camMeta.label} (${camMeta.hint})`,
  ];
  if (opts.audioDirection.trim()) {
    lines.push(`Audio / Soundscape Direction: ${opts.audioDirection.trim()}`);
  }
  if (opts.referenceImageTitle) {
    lines.push(`Key Visual Reference Frame: ${opts.referenceImageTitle}`);
  }
  lines.push(
    'Output Format Instruction: Break the sequence into 3 to 5 numbered shots formatted strictly as `1. **Shot Title** (3s): visual action description | Camera: ... | Audio: ...` so each shot can be imported directly into the timeline.',
    `Concept Brief: ${opts.prompt.trim()}`,
  );
  return lines.join('\n');
}

export function extractStoryboardShots(
  markdown: string,
  defaultCamera: ArenaVideoCameraPreset = 'cinematic_dolly',
): ArenaVideoShot[] {
  const normalized = (markdown || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const shots: ArenaVideoShot[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const numbered = line.match(/^(?:\d+[.)]|[-*])\s+\*{0,2}([^:*(\n]+?)\*{0,2}(?:\s*\((\d+)\s*s(?:ec)?\))?\s*[:\-–]\s*(.+)$/i);
    if (!numbered) continue;

    const rawTitle = numbered[1].replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
    if (!rawTitle || rawTitle.length > 72) continue;
    const durationSec = numbered[2] ? Math.max(1, Math.min(30, Number(numbered[2]))) : 4;
    const body = numbered[3].trim();

    const audioMatch = body.match(/\|\s*Audio:\s*([^|]+)$/i);
    const visualPrompt = body
      .replace(/\|\s*Camera:\s*[^|]+/i, '')
      .replace(/\|\s*Audio:\s*[^|]+/i, '')
      .trim();

    shots.push({
      id: createVideoShotId(),
      title: rawTitle,
      durationSec,
      cameraMove: defaultCamera,
      visualPrompt: visualPrompt || body,
      audioCue: audioMatch ? audioMatch[1].trim() : undefined,
    });
    if (shots.length >= 8) break;
  }

  return shots;
}

export function formatStoryboardMarkdown(
  shots: ArenaVideoShot[],
  state: Pick<
    ArenaVideoStudioState,
    'aspectRatio' | 'duration' | 'resolution' | 'fps' | 'audioDirection'
  >,
): string {
  const totalSec = shots.reduce((acc, s) => acc + s.durationSec, 0);
  const header = [
    '# JARVIS Video Studio — Production Shot Sheet',
    `Format: ${state.aspectRatio} · ${state.resolution} · ${state.fps} · Planned Runtime: ${totalSec}s (Target: ${state.duration})`,
  ];
  if (state.audioDirection.trim()) {
    header.push(`Soundtrack / Ambience: ${state.audioDirection.trim()}`);
  }

  let cursor = 0;
  const rows = shots.map((shot, idx) => {
    const start = cursor;
    cursor += shot.durationSec;
    const camLabel =
      VIDEO_CAMERA_PRESETS.find((c) => c.id === shot.cameraMove)?.label ?? shot.cameraMove;
    const lines = [
      `## ${idx + 1}. ${shot.title} (${start}s–${cursor}s · ${shot.durationSec}s)`,
      `- Camera: ${camLabel}`,
      `- Visual: ${shot.visualPrompt}`,
    ];
    if (shot.audioCue) {
      lines.push(`- Audio: ${shot.audioCue}`);
    }
    return lines.join('\n');
  });

  return [...header, '', ...rows].join('\n');
}

export function loadPersistedVideoStudio(): ArenaVideoStudioState {
  if (typeof localStorage === 'undefined') return DEFAULT_VIDEO_STUDIO_STATE;
  try {
    const raw = localStorage.getItem(VIDEO_STUDIO_STORAGE_KEY);
    if (!raw) return DEFAULT_VIDEO_STUDIO_STATE;
    const parsed = JSON.parse(raw) as Partial<ArenaVideoStudioState>;
    return {
      actionMode: parsed.actionMode === 'generate' ? 'generate' : 'storyboard',
      aspectRatio: VIDEO_ASPECT_RATIOS.some((r) => r.id === parsed.aspectRatio)
        ? (parsed.aspectRatio as ArenaVideoAspectRatio)
        : '16:9',
      duration: VIDEO_DURATIONS.some((d) => d.id === parsed.duration)
        ? (parsed.duration as ArenaVideoDuration)
        : '8s',
      resolution: VIDEO_RESOLUTIONS.includes(parsed.resolution as ArenaVideoResolution)
        ? (parsed.resolution as ArenaVideoResolution)
        : '1080p',
      fps: VIDEO_FPS_OPTIONS.includes(parsed.fps as ArenaVideoFps)
        ? (parsed.fps as ArenaVideoFps)
        : '24fps',
      cameraPreset: VIDEO_CAMERA_PRESETS.some((c) => c.id === parsed.cameraPreset)
        ? (parsed.cameraPreset as ArenaVideoCameraPreset)
        : 'cinematic_dolly',
      audioDirection: typeof parsed.audioDirection === 'string' ? parsed.audioDirection : '',
      referenceImageTitle:
        typeof parsed.referenceImageTitle === 'string' ? parsed.referenceImageTitle : undefined,
      referenceImageDataUrl:
        typeof parsed.referenceImageDataUrl === 'string' ? parsed.referenceImageDataUrl : undefined,
      shots: Array.isArray(parsed.shots)
        ? parsed.shots
            .filter((s) => s && typeof s.id === 'string' && typeof s.title === 'string')
            .slice(0, 20)
        : [],
    };
  } catch {
    return DEFAULT_VIDEO_STUDIO_STATE;
  }
}

export function savePersistedVideoStudio(state: ArenaVideoStudioState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const safeRefUrl =
      state.referenceImageDataUrl && state.referenceImageDataUrl.length <= 750_000
        ? state.referenceImageDataUrl
        : undefined;
    const capped: ArenaVideoStudioState = {
      ...state,
      referenceImageDataUrl: safeRefUrl,
      shots: state.shots.slice(0, 20),
    };
    localStorage.setItem(VIDEO_STUDIO_STORAGE_KEY, JSON.stringify(capped));
  } catch {
    // Ignore storage quota errors
  }
}

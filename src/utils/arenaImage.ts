import type {
  ArenaAttachment,
  ArenaImageAspectRatio,
  ArenaImageAsset,
  ArenaImageResolution,
  ArenaImageStylePreset,
  ArenaProviderSummary,
} from '../types/arena';

export const IMAGE_ASSETS_STORAGE_KEY = 'jarvis_arena_image_assets_v1';
const MAX_STORED_IMAGE_ASSETS = 18;
const MAX_STORED_DATA_URL_LENGTH = 900_000;

export const IMAGE_ASPECT_RATIOS: Array<{
  id: ArenaImageAspectRatio;
  label: string;
  dimensionsHint: string;
}> = [
  { id: '1:1', label: '1:1 Square', dimensionsHint: '1024×1024' },
  { id: '16:9', label: '16:9 Widescreen', dimensionsHint: '1792×1024' },
  { id: '9:16', label: '9:16 Vertical', dimensionsHint: '1024×1792' },
  { id: '4:3', label: '4:3 Landscape', dimensionsHint: '1365×1024' },
  { id: '3:4', label: '3:4 Portrait', dimensionsHint: '1024×1365' },
];

export const IMAGE_STYLE_PRESETS: Array<{
  id: ArenaImageStylePreset;
  label: string;
  directive: string;
}> = [
  {
    id: 'photorealistic',
    label: 'Photorealistic',
    directive: 'natural cinematic lighting, 50mm lens depth of field, high micro-texture realism',
  },
  {
    id: 'cybernetic_hud',
    label: 'Cybernetic HUD',
    directive: 'matte obsidian surfaces, precision cyan telemetry lighting, aerospace industrial finish',
  },
  {
    id: 'product_studio',
    label: 'Product Studio',
    directive: 'clean tabletop studio sweep, crisp directional rim light, commercial macro focus',
  },
  {
    id: 'architectural',
    label: 'Architectural',
    directive: 'wide architectural photography, balanced natural daylight, clean structural lines',
  },
  {
    id: 'concept_art',
    label: 'Concept Art',
    directive: 'atmospheric matte painting, dramatic scale, rich color grading and silhouette clarity',
  },
  {
    id: 'minimal_vector',
    label: 'Minimal Vector',
    directive: 'clean geometric shapes, sharp contrast, flat vector precision, uncluttered framing',
  },
];

export const IMAGE_RESOLUTIONS: Array<{
  id: ArenaImageResolution;
  label: string;
}> = [
  { id: '1K', label: '1K Standard' },
  { id: '2K', label: '2K High' },
  { id: '4K', label: '4K Ultra' },
];

export const IMAGE_STUDIO_STARTERS: Array<{
  id: string;
  label: string;
  prompt: string;
  aspectRatio: ArenaImageAspectRatio;
  stylePreset: ArenaImageStylePreset;
}> = [
  {
    id: 'img-car',
    label: 'Futuristic EV Concept',
    prompt: 'Ek futuristic electric hypercar dark obsidian garage mein, glowing cyan rim light aur wet concrete reflections',
    aspectRatio: '16:9',
    stylePreset: 'cybernetic_hud',
  },
  {
    id: 'img-product',
    label: 'Hardware Desk Setup',
    prompt: 'Minimal titanium workstation with dual curved telemetry monitors, mechanical keyboard, warm key light',
    aspectRatio: '4:3',
    stylePreset: 'product_studio',
  },
  {
    id: 'img-arch',
    label: 'Glass Cliff Pavilion',
    prompt: 'Modern cantilevered glass and concrete pavilion overlooking misty pine mountains at twilight',
    aspectRatio: '16:9',
    stylePreset: 'architectural',
  },
  {
    id: 'img-emblem',
    label: 'Minimal Geometric Emblem',
    prompt: 'Precision circular core emblem with concentric orbital rings on deep navy slate background',
    aspectRatio: '1:1',
    stylePreset: 'minimal_vector',
  },
];

export interface ImageCapabilityEvaluation {
  canGenerateViaOpenAI: boolean;
  geminiPaidKeyDeclined: boolean;
  availableImageProviders: ArenaProviderSummary[];
  reason: string;
}

export function evaluateImageGenerationCapability(
  providers: ArenaProviderSummary[],
  localOnly: boolean,
): ImageCapabilityEvaluation {
  if (localOnly) {
    return {
      canGenerateViaOpenAI: false,
      geminiPaidKeyDeclined: false,
      availableImageProviders: [],
      reason:
        'Local-only privacy mode is active. Cloud image generation is blocked; you can still import local images or craft structured visual briefs with local models.',
    };
  }

  const openai = providers.find((p) => p.id === 'chatgpt' && p.configured && p.capabilities.imageGeneration);
  const available = openai ? [openai] : [];

  if (openai) {
    return {
      canGenerateViaOpenAI: true,
      geminiPaidKeyDeclined: true,
      availableImageProviders: available,
      reason:
        'ChatGPT / OpenAI image generation is available. Gemini paid image models remain disabled because paid API key setup was declined.',
    };
  }

  return {
    canGenerateViaOpenAI: false,
    geminiPaidKeyDeclined: true,
    availableImageProviders: [],
    reason:
      'No billing-enabled image synthesis endpoint is active (Gemini paid API key setup was declined and OPENAI_API_KEY is not configured). Use Visual Brief Mode with your connected text model or import local reference images into the gallery.',
  };
}

export function buildImagePromptSpec(params: {
  prompt: string;
  aspectRatio: ArenaImageAspectRatio;
  stylePreset: ArenaImageStylePreset;
  resolution: ArenaImageResolution;
  negativePrompt?: string;
}): string {
  const style = IMAGE_STYLE_PRESETS.find((s) => s.id === params.stylePreset);
  const base = params.prompt.trim();
  const segments = [
    base,
    style ? `Style: ${style.label} (${style.directive}).` : '',
    `Framing: ${params.aspectRatio} aspect ratio, ${params.resolution} target detail.`,
  ];

  if (params.negativePrompt && params.negativePrompt.trim()) {
    segments.push(`Avoid: ${params.negativePrompt.trim()}.`);
  }

  return segments.filter(Boolean).join(' ');
}

export function buildVisualBriefInstructionPrompt(params: {
  prompt: string;
  aspectRatio: ArenaImageAspectRatio;
  stylePreset: ArenaImageStylePreset;
  resolution: ArenaImageResolution;
  negativePrompt?: string;
}): string {
  const spec = buildImagePromptSpec(params);
  return [
    'Create a production-ready Image Studio Art Direction & Prompt Brief based on the user idea below.',
    'Respond in clear Markdown with sections:',
    '1. **Refined Visual Prompt** (ready to paste into any image model)',
    '2. **Camera, Lens & Lighting Breakdown**',
    '3. **Color Palette & Material Notes**',
    '4. **Negative Prompt / Avoid List**',
    '',
    `Specification: ${spec}`,
  ].join('\n');
}

export function createImageAssetId(prefix = 'img'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function deriveImageAssetTitle(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Untitled Visual Asset';
  return cleaned.length > 44 ? `${cleaned.slice(0, 41)}...` : cleaned;
}

export function imageAssetToComposerAttachment(asset: ArenaImageAsset): ArenaAttachment {
  const commaIdx = asset.dataUrl.indexOf(',');
  const base64Data = commaIdx >= 0 ? asset.dataUrl.slice(commaIdx + 1) : undefined;
  return {
    id: createImageAssetId('att'),
    name: `${asset.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32) || 'studio_asset'}.png`,
    mimeType: asset.mimeType || 'image/png',
    sizeBytes: base64Data ? Math.round((base64Data.length * 3) / 4) : 0,
    kind: 'image',
    previewUrl: asset.dataUrl,
    base64Data,
    source: 'picker',
    addedAt: asset.createdAt,
  };
}

export function sanitizeImageAssetsForStorage(assets: ArenaImageAsset[]): ArenaImageAsset[] {
  return assets
    .filter((a) => Boolean(a && a.id && a.dataUrl && a.dataUrl.length <= MAX_STORED_DATA_URL_LENGTH))
    .slice(0, MAX_STORED_IMAGE_ASSETS);
}

export function loadPersistedImageAssets(): ArenaImageAsset[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(IMAGE_ASSETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ArenaImageAsset =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as ArenaImageAsset).id === 'string' &&
            typeof (item as ArenaImageAsset).dataUrl === 'string',
        ),
    );
  } catch {
    return [];
  }
}

export function savePersistedImageAssets(assets: ArenaImageAsset[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const sanitized = sanitizeImageAssetsForStorage(assets);
    window.localStorage.setItem(IMAGE_ASSETS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

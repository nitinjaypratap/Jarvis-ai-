import {
  DEFAULT_FAST_VOICE_GEMINI_MODEL,
  generateDirectGeminiText,
  getSavedGeminiKeyStatus,
} from '../lib/directGemini';

export type VoiceMoodEffectId =
  | 'happy'
  | 'laughing'
  | 'excited'
  | 'surprised'
  | 'calm'
  | 'focused'
  | 'sad'
  | 'angry'
  | 'thinking';

export interface VoiceMoodEffectMeta {
  id: VoiceMoodEffectId;
  label: string;
  shortLabel: string;
  emoji: string;
  secondaryEmoji: string;
  gradientClass: string;
  borderClass: string;
  badgeClass: string;
  waveActiveClass: string;
  animClass: string;
}

export const VOICE_MOOD_EFFECTS: VoiceMoodEffectMeta[] = [
  {
    id: 'happy',
    label: 'Happy (Hearts)',
    shortLabel: 'Happy',
    emoji: '💖',
    secondaryEmoji: '💕',
    gradientClass: 'from-rose-500/30 via-pink-500/20 to-fuchsia-500/25',
    borderClass: 'border-rose-400/50',
    badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
    waveActiveClass: 'bg-rose-400',
    animClass: 'mood-anim-float',
  },
  {
    id: 'laughing',
    label: 'Laughing',
    shortLabel: 'Laughing',
    emoji: '😂',
    secondaryEmoji: '✨',
    gradientClass: 'from-amber-500/30 via-yellow-500/20 to-orange-500/25',
    borderClass: 'border-amber-400/50',
    badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
    waveActiveClass: 'bg-amber-400',
    animClass: 'mood-anim-bounce',
  },
  {
    id: 'excited',
    label: 'Excited / Party',
    shortLabel: 'Excited',
    emoji: '🥳',
    secondaryEmoji: '🎉',
    gradientClass: 'from-fuchsia-500/30 via-purple-500/25 to-cyan-500/25',
    borderClass: 'border-fuchsia-400/55',
    badgeClass: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/40',
    waveActiveClass: 'bg-fuchsia-400',
    animClass: 'mood-anim-party',
  },
  {
    id: 'surprised',
    label: 'Surprised',
    shortLabel: 'Surprised',
    emoji: '😮',
    secondaryEmoji: '⚡',
    gradientClass: 'from-cyan-500/30 via-sky-500/20 to-indigo-500/25',
    borderClass: 'border-cyan-400/55',
    badgeClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40',
    waveActiveClass: 'bg-cyan-400',
    animClass: 'mood-anim-pop',
  },
  {
    id: 'calm',
    label: 'Calm',
    shortLabel: 'Calm',
    emoji: '😌',
    secondaryEmoji: '🌊',
    gradientClass: 'from-emerald-500/25 via-teal-500/20 to-cyan-500/20',
    borderClass: 'border-emerald-400/45',
    badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    waveActiveClass: 'bg-emerald-400',
    animClass: 'mood-anim-breathe',
  },
  {
    id: 'focused',
    label: 'Focused',
    shortLabel: 'Focused',
    emoji: '🎯',
    secondaryEmoji: '🔹',
    gradientClass: 'from-sky-500/30 via-blue-600/20 to-indigo-500/25',
    borderClass: 'border-sky-400/55',
    badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    waveActiveClass: 'bg-sky-400',
    animClass: 'mood-anim-pulse',
  },
  {
    id: 'sad',
    label: 'Sad / Crying',
    shortLabel: 'Sad',
    emoji: '😢',
    secondaryEmoji: '💧',
    gradientClass: 'from-slate-600/35 via-blue-900/30 to-indigo-950/35',
    borderClass: 'border-blue-400/40',
    badgeClass: 'bg-blue-500/20 text-blue-200 border-blue-400/35',
    waveActiveClass: 'bg-blue-400',
    animClass: 'mood-anim-drop',
  },
  {
    id: 'angry',
    label: 'Angry',
    shortLabel: 'Angry',
    emoji: '😠',
    secondaryEmoji: '🔥',
    gradientClass: 'from-red-600/35 via-orange-600/25 to-rose-700/30',
    borderClass: 'border-red-400/55',
    badgeClass: 'bg-red-500/20 text-red-200 border-red-400/40',
    waveActiveClass: 'bg-red-400',
    animClass: 'mood-anim-shake',
  },
  {
    id: 'thinking',
    label: 'Thinking',
    shortLabel: 'Thinking',
    emoji: '🤔',
    secondaryEmoji: '💭',
    gradientClass: 'from-violet-500/30 via-indigo-500/20 to-cyan-500/20',
    borderClass: 'border-violet-400/50',
    badgeClass: 'bg-violet-500/20 text-violet-200 border-violet-400/40',
    waveActiveClass: 'bg-violet-400',
    animClass: 'mood-anim-tilt',
  },
];

export function getVoiceMoodEffect(id?: string | null): VoiceMoodEffectMeta {
  const match = VOICE_MOOD_EFFECTS.find((item) => item.id === id);
  return match || VOICE_MOOD_EFFECTS[5]; // Default: Focused
}

export function isValidVoiceMoodId(id: string): id is VoiceMoodEffectId {
  return VOICE_MOOD_EFFECTS.some((m) => m.id === id);
}

export function formatVoiceDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function buildSyntheticWaveform(bars = 28, seedText = ''): number[] {
  const out: number[] = [];
  let acc = seedText.split('').reduce((s, ch) => s + ch.charCodeAt(0), 17);
  for (let i = 0; i < bars; i += 1) {
    acc = (acc * 1103515245 + 12345) & 0x7fffffff;
    const norm = 0.25 + ((acc % 70) / 100);
    out.push(Number(norm.toFixed(2)));
  }
  return out;
}

export function downsampleWaveform(samples: number[], targetBars = 28): number[] {
  if (!Array.isArray(samples) || samples.length === 0) {
    return buildSyntheticWaveform(targetBars);
  }
  if (samples.length === targetBars) {
    return samples.map((v) => Math.max(0.18, Math.min(1, Number(v.toFixed(2)))));
  }
  const out: number[] = [];
  const step = samples.length / targetBars;
  for (let i = 0; i < targetBars; i += 1) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end && j < samples.length; j += 1) {
      sum += samples[j];
      count += 1;
    }
    const avg = count > 0 ? sum / count : 0.35;
    out.push(Number(Math.max(0.18, Math.min(1, avg)).toFixed(2)));
  }
  return out;
}

export function detectMoodLocallyFromTranscript(transcript: string): VoiceMoodEffectId {
  const t = String(transcript || '').toLowerCase().trim();
  if (!t) return 'calm';

  if (/\b(haha|hehe|lol|lmao|funny|joke|hilarious|laugh)\b|😂|🤣/.test(t)) return 'laughing';
  if (/\b(party|woohoo|awesome|amazing|yay|congrats|celebrate|win|won|excited|hyped)\b|🥳|🎉/.test(t)) {
    return 'excited';
  }
  if (/\b(love|heart|miss you|thank you|thanks|happy|great|sweet|glad|wonderful)\b|💖|❤️|🥰/.test(t)) {
    return 'happy';
  }
  if (/\b(what|wow|whoa|omg|seriously|really|unbelievable|shocked|surprised|no way)\b|😮|😲/.test(t)) {
    return 'surprised';
  }
  if (/\b(sad|cry|crying|sorry|hurt|lonely|upset|miss|pain|heartbroken|depressed)\b|😢|😭/.test(t)) {
    return 'sad';
  }
  if (/\b(angry|mad|furious|hate|annoyed|stupid|worst|irritated|frustrated|stop it)\b|😠|😡/.test(t)) {
    return 'angry';
  }
  if (/\b(hmm|maybe|wonder|think|how|why|should|question|plan|consider|compare)\b|🤔/.test(t)) {
    return 'thinking';
  }
  if (/\b(focus|deploy|task|build|ship|code|deadline|meeting|schedule|check|run)\b/.test(t)) {
    return 'focused';
  }
  return 'calm';
}

export async function detectVoiceMoodWithGemini(
  transcript: string,
): Promise<{ moodId: VoiceMoodEffectId; usedGemini: boolean }> {
  const clean = String(transcript || '').trim();
  const localGuess = detectMoodLocallyFromTranscript(clean);
  if (!clean) {
    return { moodId: localGuess, usedGemini: false };
  }

  const keyStatus = getSavedGeminiKeyStatus();
  if (!keyStatus.hasKey) {
    return { moodId: localGuess, usedGemini: false };
  }

  try {
    const res = await generateDirectGeminiText({
      requestId: `mood_${Date.now()}`,
      model: DEFAULT_FAST_VOICE_GEMINI_MODEL,
      systemInstruction:
        'Classify the emotion of this short voice transcript into EXACTLY ONE lowercase word from this list: happy, laughing, excited, surprised, calm, focused, sad, angry, thinking. Reply with ONLY that single word.',
      prompt: clean.slice(0, 600),
    });
    const normalized = res.text.trim().toLowerCase().replace(/[^a-z]/g, '');
    if (isValidVoiceMoodId(normalized)) {
      return { moodId: normalized, usedGemini: true };
    }
  } catch {
    // Graceful offline / API fallback
  }

  return { moodId: localGuess, usedGemini: false };
}

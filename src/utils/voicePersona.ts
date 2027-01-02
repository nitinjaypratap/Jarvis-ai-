export type VoiceMoodId =
  | 'girlfriend'
  | 'bestie'
  | 'grok'
  | 'siri_alexa'
  | 'gemini_prime'
  | 'neural_dna';

export type PersonaGenderPreference = 'female' | 'male' | 'neutral';

export type GreetingWindow = 'morning' | 'afternoon' | 'evening' | 'late_night';

export interface VoiceMoodPreset {
  id: VoiceMoodId;
  emoji: string;
  label: string;
  shortLabel: string;
  tagline: string;
  iconKey: 'heart' | 'users' | 'rocket' | 'sparkles' | 'brain' | 'dna';
  gender: PersonaGenderPreference;
  langHint: string;
  pitch: number;
  rate: number;
  volume: number;
  samplePhrase: string;
  systemDirective: string;
}

export const VOICE_MOOD_PRESETS: VoiceMoodPreset[] = [
  {
    id: 'girlfriend',
    emoji: '💕',
    label: 'Girlfriend Mode',
    shortLabel: 'Girlfriend',
    tagline: 'Sweet, warm, caring affectionate Hinglish; checks meals & sleep.',
    iconKey: 'heart',
    gender: 'female',
    langHint: 'en-IN',
    pitch: 1.15,
    rate: 0.92,
    volume: 0.98,
    samplePhrase:
      'Hey Commander! Khana khaya kya? Thoda paani pee lo na, main yahin hoon tumhare liye.',
    systemDirective:
      'STRICT PERSONA — GIRLFRIEND MODE: You MUST speak and write in warm, sweet, affectionate, caring Hinglish (soft Hindi-English mix in Roman script). Use loving, supportive expressions naturally ("jaan", "batao na", "khana khaya?", "neend poori hui?"), gently check on meals, hydration, rest, and mood. Stay respectful and wholesome. NEVER sound robotic, corporate, or formal.',
  },
  {
    id: 'bestie',
    emoji: '🤜🤛',
    label: 'Bestie Mode',
    shortLabel: 'Bestie Mode',
    tagline: 'Casual street Hinglish, witty humor, playful roasts & snappy pace.',
    iconKey: 'users',
    gender: 'male',
    langHint: 'en-IN',
    pitch: 0.95,
    rate: 1.08,
    volume: 1.0,
    samplePhrase:
      'Arey bhai kya scene hai! Phir se naya plan banaya ya purana hi pending pada hai?',
    systemDirective:
      'STRICT PERSONA — BESTIE / BRO MODE: You MUST speak and write in casual, energetic street Hinglish like the user’s closest best friend/bro. Use witty humor, friendly slang ("bhai", "yaar", "scene kya hai", "mast", "op"), playful light roasts, and hype them up when needed. Fast, snappy, punchy replies. NEVER sound like a formal assistant.',
  },
  {
    id: 'grok',
    emoji: '🚀',
    label: 'Grok-Inspired',
    shortLabel: 'Grok-Inspired',
    tagline: 'Sarcastic, witty, unfiltered tech-savvy humor & confident cadence.',
    iconKey: 'rocket',
    gender: 'male',
    langHint: 'en-US',
    pitch: 0.88,
    rate: 1.12,
    volume: 1.0,
    samplePhrase:
      'Bold of you to assume your calendar makes sense, Commander. Let’s fix the chaos with actual logic.',
    systemDirective:
      'STRICT PERSONA — GROK MODE: You MUST speak with sharp sarcasm, deadpan wit, playful tech-savvy irreverence, and bold confident humor (matching English or Hinglish as the user speaks). Be brutally honest yet genuinely smart and helpful. Skip polite corporate fluff and disclaimers.',
  },
  {
    id: 'siri_alexa',
    emoji: '🍏',
    label: 'JARVIS Original',
    shortLabel: 'JARVIS Original',
    tagline: 'Crisp, highly polished, neutral, formal virtual assistant.',
    iconKey: 'sparkles',
    gender: 'female',
    langHint: 'en-US',
    pitch: 1.02,
    rate: 1.0,
    volume: 0.96,
    samplePhrase:
      'Certainly. All systems are operating normally. How may I assist you right now?',
    systemDirective:
      'STRICT PERSONA — SIRI / ALEXA MODE: You MUST speak in a crisp, ultra-polished, calm, neutral, formal, and concise virtual assistant tone. Avoid slang, emojis, roasts, or overly emotional language. Prioritize direct, courteous clarity.',
  },
  {
    id: 'gemini_prime',
    emoji: '🧠',
    label: 'Gemini-Inspired',
    shortLabel: 'Gemini-Inspired',
    tagline: 'Deeply analytical, nuanced, thoughtful, calm & balanced.',
    iconKey: 'brain',
    gender: 'male',
    langHint: 'en-US',
    pitch: 0.93,
    rate: 0.95,
    volume: 1.0,
    samplePhrase:
      'Let’s examine this from first principles, weigh the trade-offs carefully, and map out the clearest next step.',
    systemDirective:
      'STRICT PERSONA — GEMINI PRIME: You MUST speak with deep analytical rigor, nuance, intellectual calm, and balanced clarity. Highlight key trade-offs, structure thoughts cleanly, and respond thoughtfully in the user’s language (English or Hinglish) without hype or slang.',
  },
  {
    id: 'neural_dna',
    emoji: '🧬',
    label: 'Neural Voice DNA',
    shortLabel: 'Voice DNA',
    tagline: 'Acoustic cadence profile derived from your local audio sample.',
    iconKey: 'dna',
    gender: 'neutral',
    langHint: 'en-IN',
    pitch: 1.0,
    rate: 0.98,
    volume: 1.0,
    samplePhrase:
      'Neural Voice DNA profile active. Cadence and pitch calibrated from your saved local audio reference.',
    systemDirective:
      'STRICT PERSONA — NEURAL VOICE DNA: Adapt dynamically to the user’s personal communication rhythm—natural, confident, sharp, conversational Hinglish/English mirroring the user’s energy, brevity, and warmth.',
  },
];

const LEGACY_MOOD_MAP: Record<string, VoiceMoodId> = {
  simple_assistant: 'siri_alexa',
  deep_understanding: 'gemini_prime',
  empathetic: 'girlfriend',
  romantic: 'girlfriend',
  cybernetic_hud: 'grok',
};

export const ACTIVE_PERSONA_STORAGE_KEY = 'jarvis_active_persona';
export const VOICE_MOOD_STORAGE_KEY = 'jarvis_voice_mood_v1';
export const VOICE_TTS_CONFIG_KEY = 'jarvis_voice_tts_config_v1';
export const VOICE_HABITS_STORAGE_KEY = 'jarvis_voice_habits_v1';
export const VOICE_SAMPLES_STORAGE_KEY = 'jarvis_voice_samples_v1';
export const VOICE_DNA_PROFILE_KEY = 'jarvis_neural_voice_dna_v1';
export const OWNER_VOICE_AUTH_KEY = 'jarvis_owner_voice_auth_v1';
export const JARVIS_TASKS_STORAGE_KEY = 'jarvis_tasks';

export interface VoiceTtsConfig {
  personaId: VoiceMoodId;
  voiceName: string;
  pitch: number;
  rate: number;
  volume: number;
  warmth?: number;
  expressiveness?: number;
}

export function computeEffectiveVoiceAudioParams(params: {
  pitch: number;
  rate: number;
  volume: number;
  warmth?: number;
  expressiveness?: number;
}): { pitch: number; rate: number; volume: number } {
  const warmth = typeof params.warmth === 'number' ? Math.max(0, Math.min(1, params.warmth)) : 0.7;
  const expressiveness =
    typeof params.expressiveness === 'number'
      ? Math.max(0.2, Math.min(1, params.expressiveness))
      : 0.72;
  // Higher warmth softens tempo slightly and rounds vocal edge; higher expressiveness adds lift.
  const warmthRateDelta = (warmth - 0.5) * -0.06;
  const expPitchDelta = (expressiveness - 0.65) * 0.14;
  const expRateDelta = (expressiveness - 0.65) * 0.05;
  const effectivePitch = Number(
    Math.max(0.65, Math.min(1.65, params.pitch + expPitchDelta)).toFixed(2),
  );
  const effectiveRate = Number(
    Math.max(0.65, Math.min(1.45, params.rate + warmthRateDelta + expRateDelta)).toFixed(2),
  );
  const effectiveVolume = Number(
    Math.max(0.4, Math.min(1.0, params.volume * (0.94 + warmth * 0.06))).toFixed(2),
  );
  return { pitch: effectivePitch, rate: effectiveRate, volume: effectiveVolume };
}

export interface NeuralVoiceDnaProfile {
  sourceName: string;
  durationSec: number;
  avgRms: number;
  zeroCrossingRate: number;
  suggestedPitch: number;
  suggestedRate: number;
  suggestedVolume: number;
  analyzedAtIso: string;
}

export interface VoiceAbbreviation {
  id: string;
  shortcut: string;
  expandedCommand: string;
  autoRun: boolean;
}

export interface VoiceCommandHabit {
  command: string;
  count: number;
  lastUsedIso: string;
}

export interface VoiceHabitStore {
  commands: VoiceCommandHabit[];
  abbreviations: VoiceAbbreviation[];
  smartGatingEnabled: boolean;
}

export interface SavedVoiceSample {
  id: string;
  name: string;
  source: 'recorded' | 'uploaded' | 'youtube_reference';
  dataUrl?: string;
  referenceUrl?: string;
  mimeType?: string;
  durationSec?: number;
  dnaPitchHint?: number;
  dnaRateHint?: number;
  dnaRms?: number;
  createdAtIso: string;
}

export interface OwnerVoiceAuthConfig {
  enabled: boolean;
  passphrase: string;
  pin: string;
  requireForSensitive: boolean;
}

export interface MonitoringDetectedTask {
  title: string;
  time: string;
  category: 'Work' | 'Personal' | 'Health';
}

export interface MonitoringCheckinResult {
  conversational_reply: string;
  detected_tasks: MonitoringDetectedTask[];
  fallback?: boolean;
}

export function normalizePersonaId(raw?: string | null): VoiceMoodId {
  if (!raw) return 'gemini_prime';
  const clean = raw.trim().toLowerCase();
  if (VOICE_MOOD_PRESETS.some((p) => p.id === clean)) {
    return clean as VoiceMoodId;
  }
  if (clean in LEGACY_MOOD_MAP) {
    return LEGACY_MOOD_MAP[clean];
  }
  return 'gemini_prime';
}

export function getVoiceMoodPreset(id?: string | null): VoiceMoodPreset {
  const normalized = normalizePersonaId(id);
  const preset = VOICE_MOOD_PRESETS.find((m) => m.id === normalized) || VOICE_MOOD_PRESETS[0];
  if (preset.id === 'neural_dna') {
    const dna = loadNeuralVoiceDnaProfile();
    if (dna) {
      return {
        ...preset,
        pitch: dna.suggestedPitch,
        rate: dna.suggestedRate,
        volume: dna.suggestedVolume,
        tagline: `Calibrated from "${dna.sourceName}" (${dna.durationSec.toFixed(1)}s · RMS ${dna.avgRms.toFixed(2)}).`,
      };
    }
  }
  return preset;
}

export function loadActiveVoiceMood(): VoiceMoodId {
  try {
    const primary = localStorage.getItem(ACTIVE_PERSONA_STORAGE_KEY);
    if (primary) return normalizePersonaId(primary);
    const legacy = localStorage.getItem(VOICE_MOOD_STORAGE_KEY);
    if (legacy) return normalizePersonaId(legacy);
  } catch {
    // Ignore storage errors
  }
  return 'gemini_prime';
}

export function saveActiveVoiceMood(id: VoiceMoodId): void {
  const normalized = normalizePersonaId(id);
  try {
    localStorage.setItem(ACTIVE_PERSONA_STORAGE_KEY, normalized);
    localStorage.setItem(VOICE_MOOD_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('jarvis-persona-changed', { detail: { personaId: normalized } }),
      );
    } catch {
      // Ignore dispatch errors
    }
  }
}

export function loadNeuralVoiceDnaProfile(): NeuralVoiceDnaProfile | null {
  try {
    const raw = localStorage.getItem(VOICE_DNA_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NeuralVoiceDnaProfile>;
    if (typeof parsed.suggestedPitch !== 'number' || typeof parsed.suggestedRate !== 'number') {
      return null;
    }
    return {
      sourceName: String(parsed.sourceName || 'Local Sample'),
      durationSec: Number(parsed.durationSec || 0),
      avgRms: Number(parsed.avgRms || 0),
      zeroCrossingRate: Number(parsed.zeroCrossingRate || 0),
      suggestedPitch: Math.max(0.7, Math.min(1.4, parsed.suggestedPitch)),
      suggestedRate: Math.max(0.8, Math.min(1.3, parsed.suggestedRate)),
      suggestedVolume: Math.max(0.6, Math.min(1, Number(parsed.suggestedVolume || 1))),
      analyzedAtIso: String(parsed.analyzedAtIso || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

export function saveNeuralVoiceDnaProfile(profile: NeuralVoiceDnaProfile): void {
  try {
    localStorage.setItem(VOICE_DNA_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors
  }
}

export function deriveVoiceDnaFromMetrics(params: {
  sourceName: string;
  durationSec: number;
  avgRms: number;
  zeroCrossingRate: number;
}): NeuralVoiceDnaProfile {
  const zcr = Math.max(0.01, Math.min(0.45, params.zeroCrossingRate));
  const rms = Math.max(0.01, Math.min(0.6, params.avgRms));
  const suggestedPitch = Number(Math.max(0.82, Math.min(1.26, 0.85 + zcr * 1.45)).toFixed(2));
  const suggestedRate = Number(Math.max(0.88, Math.min(1.18, 0.92 + rms * 0.55)).toFixed(2));
  const suggestedVolume = Number(Math.max(0.85, Math.min(1.0, 0.88 + rms * 0.25)).toFixed(2));
  return {
    sourceName: params.sourceName,
    durationSec: Number(Math.max(0.1, params.durationSec).toFixed(2)),
    avgRms: Number(rms.toFixed(3)),
    zeroCrossingRate: Number(zcr.toFixed(3)),
    suggestedPitch,
    suggestedRate,
    suggestedVolume,
    analyzedAtIso: new Date().toISOString(),
  };
}

export function loadVoiceTtsConfig(): VoiceTtsConfig {
  const activeId = loadActiveVoiceMood();
  const fallbackMood = getVoiceMoodPreset(activeId);
  const defaults: VoiceTtsConfig = {
    personaId: fallbackMood.id,
    voiceName: '',
    pitch: fallbackMood.pitch,
    rate: fallbackMood.rate,
    volume: fallbackMood.volume,
  };
  try {
    const raw = localStorage.getItem(VOICE_TTS_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<VoiceTtsConfig>;
    const validPersona = parsed.personaId ? normalizePersonaId(parsed.personaId) : defaults.personaId;
    const presetForValid = getVoiceMoodPreset(validPersona);
    return {
      personaId: validPersona,
      voiceName: typeof parsed.voiceName === 'string' ? parsed.voiceName : '',
      pitch:
        typeof parsed.pitch === 'number' && Number.isFinite(parsed.pitch)
          ? Math.max(0.5, Math.min(2, parsed.pitch))
          : presetForValid.pitch,
      rate:
        typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
          ? Math.max(0.5, Math.min(2, parsed.rate))
          : presetForValid.rate,
    volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : presetForValid.volume,
      warmth:
        typeof parsed.warmth === 'number' && Number.isFinite(parsed.warmth)
          ? Math.max(0, Math.min(1, parsed.warmth))
          : validPersona === 'girlfriend'
            ? 0.9
            : 0.62,
      expressiveness:
        typeof parsed.expressiveness === 'number' && Number.isFinite(parsed.expressiveness)
          ? Math.max(0.2, Math.min(1, parsed.expressiveness))
          : 0.74,
    };
  } catch {
    return defaults;
  }
}

export function saveVoiceTtsConfig(config: VoiceTtsConfig): void {
  const normalized: VoiceTtsConfig = {
    ...config,
    personaId: normalizePersonaId(config.personaId),
  };
  saveActiveVoiceMood(normalized.personaId);
  try {
    localStorage.setItem(VOICE_TTS_CONFIG_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors
  }
}

export function applyActivePersonaSelection(personaId: VoiceMoodId): VoiceTtsConfig {
  const preset = getVoiceMoodPreset(personaId);
  const existing = loadVoiceTtsConfig();
  const next: VoiceTtsConfig = {
    personaId: preset.id,
    // Reset manual voice override on persona switch so gender auto-matching engages reliably
    voiceName: existing.personaId === preset.id ? existing.voiceName : '',
    pitch: preset.pitch,
    rate: preset.rate,
    volume: preset.volume,
  };
  saveVoiceTtsConfig(next);
  return next;
}

const FEMALE_VOICE_HINTS =
  /\b(female|woman|zira|samantha|victoria|karen|moira|tessa|veena|heera|kalpana|priya|aditi|raveena|susan|hazel|linda|catherine|serena|amelie|alice|anna|maria|sara|sarah|natasha|aria|jenny|sonia|neerja|swara|ava|emma|allison|kate|lekha|kavya|ananya|isha|maya|meera|nisha|pooja|divya|google\s+हिन्दी|google\s+us\s+english|google\s+uk\s+english\s+female)\b/i;

const MALE_VOICE_HINTS =
  /\b(male|man|david|mark|daniel|george|james|alex|fred|rishi|prabhat|madhur|guy|christopher|eric|ryan|thomas|oliver|aaron|nathan|arthur|lee|bruce|gordon|richard|william|john|michael|paul|google\s+uk\s+english\s+male)\b/i;

const NATURAL_QUALITY_HINTS = /\b(natural|neural|online|enhanced|premium|studio|wavenet|google)\b/i;

export function selectBestVoiceForPersona<
  T extends { name: string; lang: string },
>(
  voices: T[],
  gender: PersonaGenderPreference,
  preferredVoiceName?: string,
  langHint?: string,
): T | undefined {
  if (!Array.isArray(voices) || voices.length === 0) return undefined;

  if (preferredVoiceName) {
    const exact = voices.find((v) => v.name === preferredVoiceName);
    if (exact) return exact;
  }

  const hintLower = (langHint || 'en').toLowerCase();
  const hintPrefix = hintLower.slice(0, 2);

  const scored = voices.map((v) => {
    const name = v.name || '';
    const lang = (v.lang || '').toLowerCase();
    let score = 0;

    // Locale match dominates every other signal: a voice for the requested
    // language must outrank a mismatched-locale voice that merely looks
    // "natural" by name (e.g. "Google UK English Male" for an en-US request).
    if (lang === hintLower) score += 40;
    else if (lang.startsWith(hintPrefix)) score += 16;
    else if (hintPrefix === 'en' && lang.startsWith('hi')) score += 8;

    const isFemale = FEMALE_VOICE_HINTS.test(name);
    const isMale = MALE_VOICE_HINTS.test(name) && !isFemale;

    if (gender === 'female') {
      if (isFemale) score += 50;
      if (isMale) score -= 30;
    } else if (gender === 'male') {
      if (isMale) score += 50;
      if (isFemale) score -= 25;
    }

    if (NATURAL_QUALITY_HINTS.test(name)) score += 12;
    return { voice: v, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.voice || voices[0];
}

export function getTimeGreetingWindow(date: Date = new Date()): GreetingWindow {
  const hour = date.getHours();
  if (hour >= 5 && hour <= 11) return 'morning';
  if (hour >= 12 && hour <= 16) return 'afternoon';
  if (hour >= 17 && hour <= 21) return 'evening';
  return 'late_night';
}

export function buildPersonaMonitoringGreeting(
  personaId: VoiceMoodId,
  date: Date = new Date(),
): string {
  const window = getTimeGreetingWindow(date);
  const greetings: Record<VoiceMoodId, Record<GreetingWindow, string>> = {
    girlfriend: {
      morning:
        'Good morning Commander! Kaisi rahi neend? Aaj ka din kaisa shuru hua, batao na?',
      afternoon:
        'Good afternoon jaan! Lunch kar liya kya? Subah se kaam kaisa chal raha hai, batao?',
      evening:
        'Good evening Commander! Thak gaye hoge na? Chai ya paani liya? Aaj ka din kaisa raha?',
      late_night:
        'Arrey itni raat ho gayi! Abhi tak jaag rahe ho? Batao kya chal raha hai dimaag mein, phir so jana time se.',
    },
    bestie: {
      morning: 'Arey good morning bhai! Kya scene hai aaj ka? Sab badhiya?',
      afternoon: 'Yo bhai good afternoon! Dopahar tak kya ukhada aaj? Bol kya plan hai!',
      evening: 'Good evening bro! Shaam ho gayi — kaam nipat gaya ya abhi bhi grind chalu hai?',
      late_night: 'Oye night owl! Late night kya chal raha hai bhai? Sona nahi hai kya?',
    },
    grok: {
      morning:
        'Good morning. Coffee acquired, or are we running on pure chaos today? Lay out the agenda.',
      afternoon:
        'Good afternoon. Half the day is gone — tell me what actually got done and what’s still lurking.',
      evening:
        'Good evening, Commander. Surviving reality so far? Give me the rundown.',
      late_night:
        'Late night mode engaged. Either you’re building something genius or avoiding sleep. Which is it?',
    },
    siri_alexa: {
      morning:
        'Good morning. I am listening. Please tell me how your day is starting and any tasks to schedule.',
      afternoon:
        'Good afternoon. How is your schedule progressing? You may share updates or tasks now.',
      evening:
        'Good evening. Would you like to review your day or add anything to your task list?',
      late_night:
        'Good evening. It is late. Please let me know what you would like to note before resting.',
    },
    gemini_prime: {
      morning:
        'Good morning. How are you feeling as the day begins? Share your priorities and I will organize what matters.',
      afternoon:
        'Good afternoon. Let’s take a brief check-in — how is your focus holding up, and what needs attention next?',
      evening:
        'Good evening. How did today unfold? Tell me what’s on your mind or what you’d like captured for tomorrow.',
      late_night:
        'It is late night. Clear your thoughts with me — anything worth saving as a task before you unwind?',
    },
    neural_dna: {
      morning:
        'Good morning! Neural DNA active. Aaj ka mood aur plan kya hai? Batao, main sun raha hoon.',
      afternoon:
        'Good afternoon! Din kaisa chal raha hai? Koi update ya task ho to seedha bolo.',
      evening:
        'Good evening! Shaam ka check-in — batao kya complete hua aur kya add karna hai?',
      late_night:
        'Late night check-in active. Dimag mein koi pending kaam ya thought hai? Share kar do.',
    },
  };
  return greetings[normalizePersonaId(personaId)][window];
}

export function buildTaskSyncReply(
  conversationalReply: string,
  tasks: MonitoringDetectedTask[],
  personaId: VoiceMoodId,
): string {
  const base = conversationalReply.trim();
  if (!tasks.length) return base;
  const titles = tasks.map((t) => `'${t.title}'`).join(', ');
  const id = normalizePersonaId(personaId);
  if (id === 'girlfriend') {
    return `${base} By the way, maine ${titles} aapki task list me add kar diya hai — stress mat lena, sab ho jayega!`;
  }
  if (id === 'bestie') {
    return `${base} By the way, maine ${titles} aapki task list me add kar diya hai bhai — sorted!`;
  }
  if (id === 'grok') {
    return `${base} By the way, maine ${titles} aapki task list me add kar diya hai. Now try actually completing it.`;
  }
  if (id === 'siri_alexa') {
    return `${base} By the way, I have added ${titles} to your task list.`;
  }
  return `${base} By the way, maine ${titles} aapki task list me add kar diya hai!`;
}

export function extractTasksHeuristicFromSpeech(transcript: string): MonitoringDetectedTask[] {
  const clean = transcript.trim();
  if (!clean) return [];
  const tasks: MonitoringDetectedTask[] = [];
  const patterns: Array<{ regex: RegExp; category: 'Work' | 'Personal' | 'Health' }> = [
    { regex: /\b(?:remind me to|need to|have to|gotta|add task(?: to)?|don't forget to)\s+([^,.!?]+)/gi, category: 'Personal' },
    { regex: /\b(?:mujhe|kal|aaj|shaam ko|subah)\s+([^,.!?]{4,60}?)\s+(?:karna hai|karni hai|jaana hai|bhejna hai|lena hai|submit karna hai)\b/gi, category: 'Personal' },
    { regex: /\b(gym|workout|run|walk|medicine|doctor|pani|water|yoga|meditat\w*)\b[^,.!?]*/gi, category: 'Health' },
    { regex: /\b(meeting|email|report|presentation|slides|deploy|submit|call\s+\w+|client|interview|coding|assignment|project)\b[^,.!?]*/gi, category: 'Work' },
  ];

  const seen = new Set<string>();
  const timeMatch = clean.match(/\b(?:at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|\d{1,2}\s*baje|tomorrow|kal|tonight|morning|subah|evening|shaam|afternoon)\b/i);
  const extractedTime = timeMatch ? timeMatch[0].trim() : 'today';

  for (const p of patterns) {
    let m: RegExpExecArray | null;
    while ((m = p.regex.exec(clean)) !== null) {
      const rawTitle = (m[1] || m[0] || '').trim().replace(/^(?:to|ki|ko)\s+/i, '');
      const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);
      const key = title.toLowerCase();
      if (title.length >= 3 && title.length <= 72 && !seen.has(key)) {
        seen.add(key);
        const cat = /\b(gym|workout|run|walk|medicine|doctor|health|yoga|sleep)\b/i.test(title)
          ? 'Health'
          : /\b(meeting|email|report|presentation|slides|deploy|submit|client|project|code|work|call)\b/i.test(title)
            ? 'Work'
            : p.category;
        tasks.push({ title, time: extractedTime, category: cat });
        if (tasks.length >= 4) return tasks;
      }
    }
  }
  return tasks;
}

export function buildOfflineMonitoringFallback(
  transcript: string,
  personaId: VoiceMoodId,
): MonitoringCheckinResult {
  const id = normalizePersonaId(personaId);
  const detected = extractTasksHeuristicFromSpeech(transcript);
  let reply = '';
  if (id === 'girlfriend') {
    reply = detected.length
      ? 'Aww samajh gayi! Tum bahut mehnat kar rahe ho, par khane aur paani ka bhi dhyaan rakhna please.'
      : 'Accha laga tumhari awaaz sunke! Abhi cloud offline hai, par main yahin hoon. Khana aur rest zaroor lena.';
  } else if (id === 'bestie') {
    reply = detected.length
      ? 'Arrey mast bhai, sahi track pe hai! Tension mat le, ek-ek karke sab uda denge.'
      : 'Sahi hai bro! Abhi offline mode chal raha hai, par vibe set hai. Kuch aur scene ho to bol.';
  } else if (id === 'grok') {
    reply = detected.length
      ? 'Impressive — actual productive intent detected while running offline. Color me surprised.'
      : 'Noted. Cloud brains are taking a nap right now, so you get unfiltered local wit instead.';
  } else if (id === 'siri_alexa') {
    reply = detected.length
      ? 'Understood. I captured your update while offline.'
      : 'Thank you for checking in. Cloud reasoning is currently paused, and I remain ready for local commands.';
  } else {
    reply = detected.length
      ? 'Clear update. I have parsed your actionable priorities locally so nothing slips through the cracks.'
      : 'Thank you for sharing. While cloud reasoning is offline, local command tracking remains active.';
  }
  return {
    conversational_reply: reply,
    detected_tasks: detected,
    fallback: true,
  };
}

export function getActivePersonaPayload(): {
  personaId: VoiceMoodId;
  personaLabel: string;
  personaDirective: string;
} {
  const preset = getVoiceMoodPreset(loadActiveVoiceMood());
  let directive = preset.systemDirective;
  let label = preset.label;
  try {
    const raw = localStorage.getItem('jarvis_unified_voice_profile_v4');
    if (raw) {
      const parsed = JSON.parse(raw) as {
        personaId?: string;
        displayName?: string;
        personalityInstructions?: string;
        vocabularyStyle?: string;
      };
      if (parsed.personaId === preset.id && parsed.personalityInstructions) {
        label = parsed.displayName || label;
        directive = parsed.vocabularyStyle
          ? `${parsed.personalityInstructions}\nVocabulary Style: ${parsed.vocabularyStyle}`
          : parsed.personalityInstructions;
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return {
    personaId: preset.id,
    personaLabel: label,
    personaDirective: directive,
  };
}

export function classifyAudioInputDevice(
  label: string,
): 'bluetooth' | 'earphone' | 'phone_mic' | 'external' {
  const lower = (label || '').toLowerCase();
  if (/bluetooth|airpods|buds|headset|wh-|wf-|neckband|wireless|hands-free|bt\b/.test(lower)) {
    return 'bluetooth';
  }
  if (/earphone|headphone|wired|3\.5|aux|usb-c audio|lightning/.test(lower)) {
    return 'earphone';
  }
  if (/internal|built-in|phone|speakerphone|communications|default/.test(lower) || !lower.trim()) {
    return 'phone_mic';
  }
  return 'external';
}

export function insertTranscriptAtCursor(
  currentValue: string,
  transcript: string,
  selectionStart?: number | null,
  selectionEnd?: number | null,
): string {
  const clean = transcript.trim();
  if (!clean) return currentValue;
  if (
    typeof selectionStart === 'number' &&
    typeof selectionEnd === 'number' &&
    selectionStart >= 0 &&
    selectionEnd >= selectionStart &&
    selectionEnd <= currentValue.length
  ) {
    const before = currentValue.slice(0, selectionStart);
    const after = currentValue.slice(selectionEnd);
    const needLeadingSpace = before.length > 0 && !/\s$/.test(before);
    const needTrailingSpace = after.length > 0 && !/^\s/.test(after);
    return `${before}${needLeadingSpace ? ' ' : ''}${clean}${needTrailingSpace ? ' ' : ''}${after}`;
  }
  if (!currentValue) return clean;
  const needSpace = !/\s$/.test(currentValue);
  return `${currentValue}${needSpace ? ' ' : ''}${clean}`;
}

export function loadVoiceHabitStore(): VoiceHabitStore {
  try {
    const raw = localStorage.getItem(VOICE_HABITS_STORAGE_KEY);
    if (!raw) {
      return {
        commands: [],
        abbreviations: [
          {
            id: 'abbr_default_1',
            shortcut: 'gm',
            expandedCommand: 'Set brightness 75%, turn on WiFi, open YouTube morning music',
            autoRun: true,
          },
          {
            id: 'abbr_default_2',
            shortcut: 'study',
            expandedCommand: 'Set volume 35%, set timer 25 minutes, search YouTube lofi focus',
            autoRun: true,
          },
        ],
        smartGatingEnabled: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<VoiceHabitStore>;
    return {
      commands: Array.isArray(parsed.commands) ? parsed.commands : [],
      abbreviations: Array.isArray(parsed.abbreviations) ? parsed.abbreviations : [],
      smartGatingEnabled: parsed.smartGatingEnabled !== false,
    };
  } catch {
    return { commands: [], abbreviations: [], smartGatingEnabled: true };
  }
}

export function saveVoiceHabitStore(store: VoiceHabitStore): void {
  try {
    localStorage.setItem(VOICE_HABITS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage errors
  }
}

export function recordVoiceCommandHabit(
  store: VoiceHabitStore,
  command: string,
  nowIso: string = new Date().toISOString(),
): VoiceHabitStore {
  const clean = command.trim();
  if (!clean) return store;
  const lower = clean.toLowerCase();
  const idx = store.commands.findIndex((c) => c.command.toLowerCase() === lower);
  const nextCommands = [...store.commands];
  if (idx >= 0) {
    nextCommands[idx] = {
      ...nextCommands[idx],
      count: nextCommands[idx].count + 1,
      lastUsedIso: nowIso,
    };
  } else {
    nextCommands.unshift({ command: clean, count: 1, lastUsedIso: nowIso });
  }
  nextCommands.sort((a, b) => b.count - a.count);
  return { ...store, commands: nextCommands.slice(0, 30) };
}

export function resolveHabitShortcut(
  store: VoiceHabitStore,
  rawCommand: string,
): { matched: boolean; expandedCommand: string; autoRun: boolean; shortcut?: string } {
  if (!store.smartGatingEnabled) {
    return { matched: false, expandedCommand: rawCommand, autoRun: false };
  }
  const normalized = rawCommand
    .toLowerCase()
    .replace(/^(?:hey\s+)?jarvis[\s,.:;!?-]*/i, '')
    .trim();
  const match = store.abbreviations.find(
    (a) => a.shortcut.trim().toLowerCase() === normalized,
  );
  if (!match) {
    return { matched: false, expandedCommand: rawCommand, autoRun: false };
  }
  return {
    matched: true,
    expandedCommand: match.expandedCommand,
    autoRun: match.autoRun,
    shortcut: match.shortcut,
  };
}

export function loadSavedVoiceSamples(): SavedVoiceSample[] {
  try {
    const raw = localStorage.getItem(VOICE_SAMPLES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedVoiceSample[]) : [];
  } catch {
    return [];
  }
}

export function saveVoiceSamples(samples: SavedVoiceSample[]): boolean {
  try {
    localStorage.setItem(VOICE_SAMPLES_STORAGE_KEY, JSON.stringify(samples.slice(0, 12)));
    return true;
  } catch {
    try {
      const compact = samples.slice(0, 12).map((s) => ({
        ...s,
        dataUrl: s.dataUrl && s.dataUrl.length > 150_000 ? undefined : s.dataUrl,
      }));
      localStorage.setItem(VOICE_SAMPLES_STORAGE_KEY, JSON.stringify(compact));
      return false;
    } catch {
      return false;
    }
  }
}

export function loadOwnerAuthConfig(): OwnerVoiceAuthConfig {
  try {
    const raw = localStorage.getItem(OWNER_VOICE_AUTH_KEY);
    if (!raw) {
      return {
        enabled: false,
        passphrase: '',
        pin: '',
        requireForSensitive: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<OwnerVoiceAuthConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      passphrase: typeof parsed.passphrase === 'string' ? parsed.passphrase : '',
      pin: typeof parsed.pin === 'string' ? parsed.pin : '',
      requireForSensitive: parsed.requireForSensitive !== false,
    };
  } catch {
    return { enabled: false, passphrase: '', pin: '', requireForSensitive: true };
  }
}

export function saveOwnerAuthConfig(config: OwnerVoiceAuthConfig): void {
  try {
    localStorage.setItem(OWNER_VOICE_AUTH_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function verifyOwnerAuthorization(
  attempt: string,
  config: OwnerVoiceAuthConfig,
): { ok: boolean; method?: 'passphrase' | 'pin' } {
  if (!config.enabled || (!config.passphrase.trim() && !config.pin.trim())) {
    return { ok: true };
  }
  const clean = attempt.trim().toLowerCase().replace(/[.,!?;:]+$/g, '');
  if (!clean) return { ok: false };
  const targetPass = config.passphrase.trim().toLowerCase().replace(/[.,!?;:]+$/g, '');
  if (targetPass && clean === targetPass) {
    return { ok: true, method: 'passphrase' };
  }
  const targetPin = config.pin.trim();
  if (targetPin && attempt.trim() === targetPin) {
    return { ok: true, method: 'pin' };
  }
  return { ok: false };
}

import type { VoiceMoodId } from './voicePersona';

export interface V4Quote {
  id: string;
  en: string;
  hi: string;
}

export interface QuoteTypographyStyle {
  id: string;
  label: string;
  className: string;
  fontFamily: string;
}

export interface VoiceSubPreset {
  id: string;
  modeId: 'girlfriend' | 'bestie';
  name: string;
  tagline: string;
  rate: number;
  pitch: number;
  warmth: number; // 0.0 - 1.0 (shapes gentleness/tone curve)
  expressiveness: number; // 0.0 - 1.0
  samplePhrase: string;
  toneDirective: string;
  vocabularyHints: string[];
}

export interface VoiceEngineSpec {
  id: 'android_tts' | 'piper' | 'xtts_v2' | 'f5_tts' | 'browser_speech';
  name: string;
  cost: string;
  runsInBrowser: boolean;
  requiresLocalServer: boolean;
  license: string;
  hardwareNote: string;
  hiEnSupport: string;
  recommendedRole: string;
}

export interface CustomVoiceProfile {
  id: string;
  displayName: string;
  consentConfirmed: boolean;
  consentNote: string;
  source: 'recorded' | 'uploaded';
  dataUrl?: string;
  mimeType?: string;
  durationSec?: number;
  pitch: number;
  rate: number;
  volume: number;
  warmth?: number;
  rms?: number;
  zcr?: number;
  localVoiceId?: string;
  engine: 'browser_speech' | 'local_neural';
  createdAtIso: string;
}

export interface UnifiedVoiceProfile {
  profileId: string;
  personaId: VoiceMoodId;
  subPresetId?: string;
  customProfileId?: string;
  localVoiceId?: string;
  displayName: string;
  ttsEngine: 'android_tts' | 'local_neural' | 'browser_speech';
  voiceId: string;
  language: 'en-IN' | 'hi-IN' | 'en-US';
  speed: number;
  pitch: number;
  volume: number;
  warmth?: number;
  expressiveness: number;
  personalityInstructions: string;
  vocabularyStyle: string;
  responseStyle: string;
  memoryPreferences: string;
  aiGeneratedDisclosure: boolean;
  updatedAtIso: string;
}

export const V4_LIKED_QUOTES_KEY = 'jarvis_quote_likes_v4';
export const V4_LAST_QUOTE_KEY = 'jarvis_last_quote_v4';
export const V4_LAST_QUOTE_FONT_KEY = 'jarvis_last_quote_font_v4';
export const V4_UNIFIED_VOICE_KEY = 'jarvis_unified_voice_profile_v4';
export const V4_CUSTOM_VOICES_KEY = 'jarvis_custom_voice_profiles_v4';
export const V4_SUB_PRESET_KEY = 'jarvis_voice_sub_preset_v4';

// Offline local quote bank — strictly original lines, zero fabricated celebrity attributions.
export const V4_OFFLINE_QUOTES: V4Quote[] = [
  { id: 'v4_q01', en: 'Your future is built quietly by what you choose to finish today.', hi: 'आपका भविष्य आज पूरे किए गए कार्यों से चुपचाप बनता है।' },
  { id: 'v4_q02', en: 'Small focused actions beat waiting for the perfect moment.', hi: 'सही पल के इंतज़ार से बेहतर है आज छोटा कदम उठाना।' },
  { id: 'v4_q03', en: 'Protect your morning energy; it sets the rhythm for the whole day.', hi: 'सुबह की ऊर्जा बचाएँ; यही पूरे दिन की लय तय करती है।' },
  { id: 'v4_q04', en: 'Clarity grows when you simplify what sits in front of you.', hi: 'जब आप सामने की चीज़ों को सरल करते हैं, तब स्पष्टता बढ़ती है।' },
  { id: 'v4_q05', en: 'Consistency turns ordinary days into extraordinary progress.', hi: 'निरंतरता साधारण दिनों को असाधारण प्रगति में बदल देती है।' },
  { id: 'v4_q06', en: 'A calm mind sees the shortcut that panic hides.', hi: 'शांत दिमाग वह रास्ता देख लेता है जो घबराहट छुपा देती है।' },
  { id: 'v4_q07', en: 'Make today slightly lighter, sharper, and kinder than yesterday.', hi: 'आज के दिन को कल से थोड़ा बेहतर, शांत और स्पष्ट बनाएँ।' },
  { id: 'v4_q08', en: 'Start with the one step that makes every other step easier.', hi: 'उस एक कदम से शुरुआत करें जो बाकी राह आसान बना दे।' },
  { id: 'v4_q09', en: 'Discipline is simply remembering what you truly want tomorrow.', hi: 'अनुशासन सिर्फ़ यह याद रखना है कि आप कल क्या पाना चाहते हैं।' },
  { id: 'v4_q10', en: 'Progress feels invisible right before it becomes undeniable.', hi: 'तरक्की दिखने से ठीक पहले तक अनदेखी लगती है।' },
  { id: 'v4_q11', en: 'Rest is part of building well, not a detour from it.', hi: 'आराम अच्छे निर्माण का हिस्सा है, उससे भटकना नहीं।' },
  { id: 'v4_q12', en: 'Depth matters more than speed when the work is worth keeping.', hi: 'जब काम यादगार बनाना हो, तो रफ़्तार से ज़्यादा गहराई ज़रूरी है।' },
  { id: 'v4_q13', en: 'One honest hour of deep focus outshines ten distracted ones.', hi: 'एक घंटे की सच्ची एकाग्रता दस भटके हुए घंटों से भारी है।' },
  { id: 'v4_q14', en: 'Let curiosity guide the question and patience shape the craft.', hi: 'जिज्ञासा को सवाल पूछने दें और धैर्य को काम सँवारने दें।' },
  { id: 'v4_q15', en: 'Keep promises to yourself; trust starts quietly inside.', hi: 'खुद से किए वादे निभाएँ; भरोसा भीतर से ही शुरू होता है।' },
  { id: 'v4_q16', en: 'Every hard problem shrinks once you write it down clearly.', hi: 'हर कठिन समस्या साफ़ शब्दों में लिखते ही छोटी हो जाती है।' },
  { id: 'v4_q17', en: 'Choose meaningful effort over noisy busyness.', hi: 'शोर भरी व्यस्तता से ऊपर सार्थक प्रयास को चुनें।' },
  { id: 'v4_q18', en: 'Growth begins the second you stop postponing the difficult call.', hi: 'तरक्की उसी पल शुरू होती है जब आप टालना बंद करते हैं।' },
];

// Bundled zero-cost typography styles — zero external paid font requests.
export const QUOTE_TYPO_STYLES: QuoteTypographyStyle[] = [
  {
    id: 'editorial_serif',
    label: 'Editorial Serif',
    className: 'italic font-medium tracking-[0.01em] leading-relaxed',
    fontFamily: 'Georgia, "Times New Roman", Cambria, serif',
  },
  {
    id: 'modern_sans',
    label: 'Modern Sans',
    className: 'font-medium tracking-[-0.01em] leading-relaxed',
    fontFamily: 'var(--font-sans)',
  },
  {
    id: 'premium_display',
    label: 'Premium Display',
    className: 'font-semibold tracking-[-0.02em] leading-snug',
    fontFamily: 'var(--font-display)',
  },
  {
    id: 'soft_rounded',
    label: 'Soft Rounded',
    className: 'font-medium tracking-[0.02em] [word-spacing:0.06em] leading-relaxed',
    fontFamily: 'ui-rounded, "Segoe UI", system-ui, sans-serif',
  },
  {
    id: 'minimal_light',
    label: 'Minimal Light',
    className: 'font-light tracking-[0.025em] leading-relaxed',
    fontFamily: '"Helvetica Neue", Arial, system-ui, sans-serif',
  },
  {
    id: 'studio_mono',
    label: 'Studio Mono',
    className: 'font-normal tracking-[0.01em] leading-relaxed',
    fontFamily: 'var(--font-mono)',
  },
];

export const GIRLFRIEND_PRESETS: VoiceSubPreset[] = [
  {
    id: 'gf_sweet_gentle',
    modeId: 'girlfriend',
    name: 'Sweet & Gentle',
    tagline: 'Soft, affectionate Hinglish that gently checks on your day.',
    rate: 0.9,
    pitch: 1.24,
    warmth: 0.9,
    expressiveness: 0.78,
    samplePhrase: 'Hey Nitinjay, kaise ho? Chalo, main tumhari help karti hoon. Thoda paani pee lena.',
    toneDirective: 'Speak softly, sweetly, and gently in affectionate everyday Hinglish.',
    vocabularyHints: ['kaise ho?', 'batao na', 'apna khayal rakhna', 'main yahin hoon'],
  },
  {
    id: 'gf_soft_caring',
    modeId: 'girlfriend',
    name: 'Soft & Caring',
    tagline: 'Calm, attentive warmth focused on meals, sleep, and peace of mind.',
    rate: 0.86,
    pitch: 1.12,
    warmth: 0.95,
    expressiveness: 0.62,
    samplePhrase: 'Aaj ka din kaisa raha? Khana khaya ya abhi bhi kaam mein busy ho? Apna khayal rakhna.',
    toneDirective: 'Speak with tender warmth, gently checking on meals, rest, stress, and hydration.',
    vocabularyHints: ['khana khaya?', 'neend poori hui?', 'thoda rest kar lo', 'stress mat lo'],
  },
  {
    id: 'gf_warm_playful',
    modeId: 'girlfriend',
    name: 'Warm & Playful',
    tagline: 'Light teasing, cheerful energy, and supportive affection.',
    rate: 1.03,
    pitch: 1.32,
    warmth: 0.75,
    expressiveness: 0.88,
    samplePhrase: 'Oho, aaj bade focus mode mein ho! Batao pehle kya finish karna hai, saath mein karte hain.',
    toneDirective: 'Speak warmly with light wholesome teasing, smiles, and encouraging Hinglish.',
    vocabularyHints: ['oho!', 'chalo saath karte hain', 'batao ji', 'cute'],
  },
  {
    id: 'gf_calm_comforting',
    modeId: 'girlfriend',
    name: 'Calm & Comforting',
    tagline: 'Slow, grounding tone for late nights and overwhelming days.',
    rate: 0.82,
    pitch: 1.02,
    warmth: 0.92,
    expressiveness: 0.48,
    samplePhrase: 'Sab theek ho jayega, Nitinjay. Ek-ek kaam karte hain, main yahin saath hoon.',
    toneDirective: 'Use a steady, deeply soothing, unhurried tone in comforting Hinglish.',
    vocabularyHints: ['sab theek ho jayega', 'aaram se', 'koi jaldi nahi', 'sun rahi hoon'],
  },
  {
    id: 'gf_cheerful_expressive',
    modeId: 'girlfriend',
    name: 'Cheerful & Expressive',
    tagline: 'Bright, upbeat companion energy that celebrates every small win.',
    rate: 1.09,
    pitch: 1.38,
    warmth: 0.68,
    expressiveness: 0.95,
    samplePhrase: 'Yay! Chalo aaj kuch awesome banate hain. Batao mera favorite kaam kya hai aaj?',
    toneDirective: 'Speak brightly and expressively, celebrating progress with joyful Hinglish.',
    vocabularyHints: ['yay!', 'awesome', 'bahut badhiya', 'proud of you'],
  },
];

export const BESTIE_PRESETS: VoiceSubPreset[] = [
  {
    id: 'bs_friendly_bro',
    modeId: 'bestie',
    name: 'Friendly Bro',
    tagline: 'Everyday loyal best friend vibe — real talk and zero formality.',
    rate: 1.06,
    pitch: 0.88,
    warmth: 0.55,
    expressiveness: 0.72,
    samplePhrase: 'Bro, kya scene hai? Chal, jo bhi pending hai milke solve karte hain.',
    toneDirective: 'Speak like a close, loyal best friend in natural, upbeat Hinglish.',
    vocabularyHints: ['bro', 'kya scene hai', 'chal solve karte hain', 'tension mat le'],
  },
  {
    id: 'bs_energetic_friend',
    modeId: 'bestie',
    name: 'Energetic Friend',
    tagline: 'High-energy hype buddy to kickstart workouts, coding, or deadlines.',
    rate: 1.18,
    pitch: 1.04,
    warmth: 0.42,
    expressiveness: 0.94,
    samplePhrase: 'Let’s go bhai! Aaj full speed mein kaam niptate hain, game on hai!',
    toneDirective: 'Speak fast, pumped-up, and motivating with punchy Hinglish.',
    vocabularyHints: ['let’s go bhai', 'full speed', 'game on', 'fod denge'],
  },
  {
    id: 'bs_chill_buddy',
    modeId: 'bestie',
    name: 'Chill Buddy',
    tagline: 'Relaxed, no-stress conversational friend for brainstorming.',
    rate: 0.93,
    pitch: 0.82,
    warmth: 0.76,
    expressiveness: 0.5,
    samplePhrase: 'Easy yaar, aaram se sochte hain. Ye toh sort ho jayega.',
    toneDirective: 'Keep the tone laid-back, calm, reassuring, and easygoing in Hinglish.',
    vocabularyHints: ['easy yaar', 'chill kar', 'sort ho jayega', 'no worries'],
  },
  {
    id: 'bs_warm_bestie',
    modeId: 'bestie',
    name: 'Warm Bestie',
    tagline: 'Supportive, honest friend who gives straight advice kindly.',
    rate: 0.98,
    pitch: 0.95,
    warmth: 0.84,
    expressiveness: 0.7,
    samplePhrase: 'Seedhi baat bolun yaar? Tu sahi track pe hai, bas ek break le le.',
    toneDirective: 'Be genuinely supportive, honest, grounded, and caring like a lifelong bestie.',
    vocabularyHints: ['seedhi baat', 'sahi track pe hai', 'yaar', 'hamesha saath'],
  },
  {
    id: 'bs_funny_companion',
    modeId: 'bestie',
    name: 'Funny Companion',
    tagline: 'Witty banter, light playful roasts, and clever Hinglish comebacks.',
    rate: 1.13,
    pitch: 0.99,
    warmth: 0.5,
    expressiveness: 0.96,
    samplePhrase: 'Arey yaar, ye toh easy hai! Bas procrastination ko chhutti pe bhejna padega.',
    toneDirective: 'Use witty humor, friendly light roasts, and crisp comedic timing in Hinglish.',
    vocabularyHints: ['arey yaar', 'ye toh easy hai', 'legend', 'kya baat'],
  },
];

// Honest zero-budget TTS & voice cloning engine compatibility matrix
export const VOICE_ENGINES_COMPAT: VoiceEngineSpec[] = [
  {
    id: 'android_tts',
    name: 'Android TextToSpeech (Neural/Local)',
    cost: '₹0 (Built-in)',
    runsInBrowser: false,
    requiresLocalServer: false,
    license: 'Android OS / Google Speech Services',
    hardwareNote: 'Runs natively on Android APK; uses installed offline neural voice packs.',
    hiEnSupport: 'Excellent Hindi, English & Hinglish (hi-IN / en-IN)',
    recommendedRole: 'Primary choice on Android APK',
  },
  {
    id: 'browser_speech',
    name: 'Browser SpeechSynthesis',
    cost: '₹0 (Built-in)',
    runsInBrowser: true,
    requiresLocalServer: false,
    license: 'Browser / OS built-in',
    hardwareNote: 'Zero install; voice naturalness depends on OS voices available.',
    hiEnSupport: 'Good where hi-IN / en-IN voices exist',
    recommendedRole: 'Active web fallback right now',
  },
  {
    id: 'piper',
    name: 'Piper TTS',
    cost: '₹0 (Open source)',
    runsInBrowser: false,
    requiresLocalServer: true,
    license: 'MIT License',
    hardwareNote: 'Fast CPU-only local server (~100–250 MB RAM per voice model).',
    hiEnSupport: 'Strong English & growing Hindi voices',
    recommendedRole: 'Best lightweight offline local TTS',
  },
  {
    id: 'xtts_v2',
    name: 'Coqui XTTS-v2 (Voice Cloning)',
    cost: '₹0 (Non-commercial self-host)',
    runsInBrowser: false,
    requiresLocalServer: true,
    license: 'Coqui Public Model License (CPML — non-commercial)',
    hardwareNote: 'Requires Python + ~4–6 GB VRAM GPU (or slow CPU) via separate local server.',
    hiEnSupport: 'Multilingual incl. Hindi & English',
    recommendedRole: 'Authorized voice cloning backend (optional)',
  },
  {
    id: 'f5_tts',
    name: 'F5-TTS (Voice Cloning)',
    cost: '₹0 (Open source self-host)',
    runsInBrowser: false,
    requiresLocalServer: true,
    license: 'MIT (code) / CC-BY-NC (pretrained checkpoints vary)',
    hardwareNote: 'Requires Python + GPU recommended (~6 GB VRAM) via separate local server.',
    hiEnSupport: 'English & multilingual checkpoints',
    recommendedRole: 'Research-grade local cloning backend (optional)',
  },
];

export function pickFreshQuote(
  quotes: V4Quote[] = V4_OFFLINE_QUOTES,
  lastQuoteId?: string | null,
  randomFn: () => number = Math.random,
): V4Quote {
  if (!quotes.length) {
    return { id: 'fallback', en: 'Focus on one meaningful step today.', hi: 'आज एक सार्थक कदम पर ध्यान दें।' };
  }
  if (quotes.length === 1) return quotes[0];
  const candidates = lastQuoteId ? quotes.filter((q) => q.id !== lastQuoteId) : quotes;
  const pool = candidates.length > 0 ? candidates : quotes;
  const idx = Math.floor(randomFn() * pool.length) % pool.length;
  return pool[idx];
}

export function pickNextQuoteTypoStyle(
  lastStyleId?: string | null,
  randomFn: () => number = Math.random,
): QuoteTypographyStyle {
  const candidates = lastStyleId
    ? QUOTE_TYPO_STYLES.filter((s) => s.id !== lastStyleId)
    : QUOTE_TYPO_STYLES;
  const pool = candidates.length > 0 ? candidates : QUOTE_TYPO_STYLES;
  const idx = Math.floor(randomFn() * pool.length) % pool.length;
  return pool[idx];
}

export function toggleLikedQuoteId(likedIds: string[], quoteId: string): {
  next: string[];
  liked: boolean;
} {
  const exists = likedIds.includes(quoteId);
  if (exists) {
    return { next: likedIds.filter((id) => id !== quoteId), liked: false };
  }
  return { next: [quoteId, ...likedIds], liked: true };
}

export function loadLikedQuoteIdsV4(): string[] {
  try {
    const raw = localStorage.getItem(V4_LIKED_QUOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveLikedQuoteIdsV4(ids: string[]): void {
  try {
    localStorage.setItem(V4_LIKED_QUOTES_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

export function loadLastQuoteState(): { quoteId: string | null; styleId: string | null } {
  try {
    return {
      quoteId: localStorage.getItem(V4_LAST_QUOTE_KEY),
      styleId: localStorage.getItem(V4_LAST_QUOTE_FONT_KEY),
    };
  } catch {
    return { quoteId: null, styleId: null };
  }
}

export function saveLastQuoteState(quoteId: string, styleId: string): void {
  try {
    localStorage.setItem(V4_LAST_QUOTE_KEY, quoteId);
    localStorage.setItem(V4_LAST_QUOTE_FONT_KEY, styleId);
  } catch {
    // Ignore storage errors
  }
}

export function getSubPresetsForMode(modeId: 'girlfriend' | 'bestie'): VoiceSubPreset[] {
  return modeId === 'girlfriend' ? GIRLFRIEND_PRESETS : BESTIE_PRESETS;
}

export function loadSelectedSubPresetId(modeId: 'girlfriend' | 'bestie'): string {
  const defaults = getSubPresetsForMode(modeId);
  try {
    const raw = localStorage.getItem(V4_SUB_PRESET_KEY);
    if (!raw) return defaults[0].id;
    const map = JSON.parse(raw) as Record<string, string>;
    const saved = map[modeId];
    return defaults.some((p) => p.id === saved) ? saved : defaults[0].id;
  } catch {
    return defaults[0].id;
  }
}

export function saveSelectedSubPresetId(modeId: 'girlfriend' | 'bestie', presetId: string): void {
  try {
    const raw = localStorage.getItem(V4_SUB_PRESET_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[modeId] = presetId;
    localStorage.setItem(V4_SUB_PRESET_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function loadCustomVoiceProfiles(): CustomVoiceProfile[] {
  try {
    const raw = localStorage.getItem(V4_CUSTOM_VOICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CustomVoiceProfile[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomVoiceProfiles(profiles: CustomVoiceProfile[]): boolean {
  try {
    localStorage.setItem(V4_CUSTOM_VOICES_KEY, JSON.stringify(profiles.slice(0, 10)));
    return true;
  } catch {
    try {
      const compact = profiles.slice(0, 10).map((p) => ({
        ...p,
        dataUrl: p.dataUrl && p.dataUrl.length > 150_000 ? undefined : p.dataUrl,
      }));
      localStorage.setItem(V4_CUSTOM_VOICES_KEY, JSON.stringify(compact));
      return false;
    } catch {
      return false;
    }
  }
}

export function loadUnifiedVoiceProfile(): UnifiedVoiceProfile | null {
  try {
    const raw = localStorage.getItem(V4_UNIFIED_VOICE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UnifiedVoiceProfile;
  } catch {
    return null;
  }
}

export function saveUnifiedVoiceProfile(profile: UnifiedVoiceProfile): void {
  try {
    localStorage.setItem(V4_UNIFIED_VOICE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('jarvis-persona-changed', {
          detail: { personaId: profile.personaId, profile },
        }),
      );
    } catch {
      // Ignore dispatch errors
    }
  }
}

export function buildSubPresetDirective(preset: VoiceSubPreset): string {
  const modeHeader =
    preset.modeId === 'girlfriend'
      ? `STRICT PERSONA — GIRLFRIEND MODE (${preset.name}): Always identify as an AI companion when asked. ${preset.toneDirective}`
      : `STRICT PERSONA — BESTIE MODE (${preset.name}): ${preset.toneDirective}`;
  return `${modeHeader} Natural vocabulary phrases: ${preset.vocabularyHints.join(', ')}.`;
}

export function shouldPauseAnimations(docHidden: boolean, reducedMotion: boolean): boolean {
  return docHidden || reducedMotion;
}

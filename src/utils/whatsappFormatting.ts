/**
 * Phase 13.5 — XSS-Safe WhatsApp Rich Markdown Parser, Inline Translation & Draft Rewrite
 * ---------------------------------------------------------------------------
 * Tokenizes WhatsApp formatting (*bold*, _italic_, ~strike~, `code`, ```codeblock```)
 * purely into typed AST tokens for safe React rendering (ZERO dangerouslySetInnerHTML).
 */

export type WaFormattedToken =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'bold'; readonly text: string }
  | { readonly type: 'italic'; readonly text: string }
  | { readonly type: 'strike'; readonly text: string }
  | { readonly type: 'code'; readonly text: string }
  | { readonly type: 'codeblock'; readonly text: string };

/**
 * Tokenizes WhatsApp formatting safely. Unclosed delimiters remain plain text.
 * HTML characters such as `<script>` remain literal text tokens.
 */
export function parseWhatsAppMarkdown(input: string): WaFormattedToken[] {
  if (!input) return [];

  const tokens: WaFormattedToken[] = [];
  // First split fenced triple-backtick blocks cleanly
  const fenceRegex = /```([\s\S]*?)```/g;
  let lastIdx = 0;
  let fenceMatch: RegExpExecArray | null;

  while ((fenceMatch = fenceRegex.exec(input)) !== null) {
    if (fenceMatch.index > lastIdx) {
      tokens.push(...parseInlineMarkdown(input.slice(lastIdx, fenceMatch.index)));
    }
    const codeBody = fenceMatch[1].replace(/^\r?\n|\r?\n$/g, '');
    if (codeBody.length > 0) {
      tokens.push({ type: 'codeblock', text: codeBody });
    } else {
      tokens.push({ type: 'text', text: fenceMatch[0] });
    }
    lastIdx = fenceMatch.index + fenceMatch[0].length;
  }

  if (lastIdx < input.length) {
    tokens.push(...parseInlineMarkdown(input.slice(lastIdx)));
  }

  return tokens;
}

function parseInlineMarkdown(segment: string): WaFormattedToken[] {
  if (!segment) return [];
  const out: WaFormattedToken[] = [];
  // Match inline code, *bold*, _italic_, ~strike~ with non-space inner boundaries
  const inlineRegex =
    /`([^`\r\n]+)`|\*([^\s*](?:[^*\r\n]*[^\s*])?)\*|_([^\s_](?:[^_\r\n]*[^\s_])?)_|~([^\s~](?:[^~\r\n]*[^\s~])?)~/g;

  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = inlineRegex.exec(segment)) !== null) {
    if (match.index > cursor) {
      out.push({ type: 'text', text: segment.slice(cursor, match.index) });
    }
    if (match[1] !== undefined) {
      out.push({ type: 'code', text: match[1] });
    } else if (match[2] !== undefined) {
      out.push({ type: 'bold', text: match[2] });
    } else if (match[3] !== undefined) {
      out.push({ type: 'italic', text: match[3] });
    } else if (match[4] !== undefined) {
      out.push({ type: 'strike', text: match[4] });
    }
    cursor = match.index + match[0].length;
  }

  if (cursor < segment.length) {
    out.push({ type: 'text', text: segment.slice(cursor) });
  }

  return out;
}

export type WaDraftRewriteTone = 'casual' | 'formal' | 'short';

/**
 * Rewrites an existing composer draft cleanly into Casual, Formal, or Short tone.
 * Safe, instant, offline-ready text refinement.
 */
export function rewriteDraftTone(raw: string, tone: WaDraftRewriteTone): string {
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (!clean) return '';

  const noFiller = clean
    .replace(/^(hey+|hi+|hello+|please+|pls+|kindly+|bro+|bhai+)\s*,?\s*/i, '')
    .trim();
  const base = noFiller || clean;

  if (tone === 'short') {
    const firstSentence = base.split(/(?<=[.!?])\s+/)[0] || base;
    const words = firstSentence.split(/\s+/);
    const trimmed = words.length > 10 ? `${words.slice(0, 10).join(' ')}…` : firstSentence;
    return trimmed
      .replace(/\bi am\b/gi, "I'm")
      .replace(/\bwill reach\b/gi, 'reaching')
      .replace(/\bminutes\b/gi, 'mins');
  }

  if (tone === 'formal') {
    const capitalized = base.charAt(0).toUpperCase() + base.slice(1);
    const punctuated = /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
    if (/^(could|would|please|kindly|hello|hi|thank)/i.test(punctuated)) {
      return punctuated;
    }
    return `Hi, ${punctuated.charAt(0).toLowerCase()}${punctuated.slice(1)}`;
  }

  // casual
  const lowerStart = base.charAt(0).toLowerCase() + base.slice(1);
  const casualBody = lowerStart.replace(/[.]+$/, '');
  return /^hey\b/i.test(clean) ? clean : `Hey! ${casualBody}`;
}

const HI_EN_PHRASE_PAIRS: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/\bkitni der mein pahunch raha hai\??/i, 'kitni der mein pahunch raha hai?', 'How long until you arrive?'],
  [/\bmain pahunch gaya\b/i, 'main pahunch gaya', 'I have arrived'],
  [/\bmain aa raha hoon\b/i, 'main aa raha hoon', 'I am coming now'],
  [/\bon my way\b/i, 'on my way', 'Main raste mein hoon'],
  [/\b5 min mein\b/i, '5 min mein', 'In 5 minutes'],
  [/\bcall karta hoon\b/i, 'call karta hoon', 'I will call you'],
  [/\bnika?l raha hoon abhi\b/i, 'nikal raha hoon abhi', 'Leaving right now'],
  [/\bkhana time pe kha lena\b/i, 'khana time pe kha lena', 'Have your meal on time'],
  [/\bcan you confirm\b/i, 'can you confirm', 'Kya aap confirm kar sakte hain'],
  [/\bok done\b/i, 'ok done', 'Theek hai, ho gaya'],
  [/\bcall me later\b/i, 'call me later', 'Baad mein call karna'],
  [/\bpahunch/i, 'pahunch', 'reach / arrive'],
  [/\bkal milte hain\b/i, 'kal milte hain', 'See you tomorrow'],
];

const HI_TO_EN_WORDS: Record<string, string> = {
  bhai: 'brother',
  abhi: 'right now',
  haan: 'yes',
  nahi: 'no',
  thoda: 'a bit',
  baje: "o'clock",
  beta: 'dear',
  shukriya: 'thank you',
  dhanyawad: 'thank you',
  namaste: 'hello',
  kal: 'tomorrow',
  aaj: 'today',
  ghar: 'home',
  office: 'office',
};

const EN_TO_HI_WORDS: Record<string, string> = {
  hello: 'Namaste',
  thanks: 'Shukriya',
  thank: 'Dhanyawad',
  sorry: 'Maaf kijiye',
  yes: 'Haan',
  no: 'Nahi',
  tomorrow: 'Kal',
  today: 'Aaj',
  reached: 'pahunch gaya',
  confirm: 'confirm karein',
  meeting: 'meeting',
  safely: 'surakshit',
  morning: 'subah',
  evening: 'shaam',
};

/**
 * Instant local Hindi / Hinglish <-> English gloss & phrase translation toggle.
 * Clearly labeled as local offline translation in the UI.
 */
export function translateSimpleHiEn(text: string): {
  translated: string;
  direction: 'hi->en' | 'en->hi';
} {
  const clean = text.trim();
  if (!clean) return { translated: '', direction: 'hi->en' };

  const looksHindi =
    /[\u0900-\u097F]/.test(clean) ||
    /\b(bhai|haan|nahi|pahunch|kitni|der|mein|karo|bhejo|hoon|hai|hain|kal|abhi|thoda|khana|baje|karta|shukriya|namaste|kya)\b/i.test(
      clean,
    );

  const direction: 'hi->en' | 'en->hi' = looksHindi ? 'hi->en' : 'en->hi';

  for (const [pattern, _src, target] of HI_EN_PHRASE_PAIRS) {
    if (pattern.test(clean)) {
      if (direction === 'hi->en' && target && !/\b(main|theek|kya|baad)\b/i.test(target)) {
        return { translated: target, direction };
      }
      if (direction === 'en->hi' && /\b(main|theek|kya|raste|hoon|baad)\b/i.test(target)) {
        return { translated: target, direction };
      }
    }
  }

  const dict = direction === 'hi->en' ? HI_TO_EN_WORDS : EN_TO_HI_WORDS;
  const words = clean.split(/(\s+)/);
  let hits = 0;
  const mapped = words.map((tok) => {
    const bare = tok.toLowerCase().replace(/[^a-z']/g, '');
    if (bare && dict[bare]) {
      hits += 1;
      return tok.replace(new RegExp(bare, 'i'), dict[bare]);
    }
    return tok;
  });

  if (hits > 0) {
    return { translated: mapped.join(''), direction };
  }

  return {
    translated:
      direction === 'hi->en'
        ? `[EN local] ${clean}`
        : `[HI local] ${clean}`,
    direction,
  };
}

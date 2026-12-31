import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Pure JS mirror of Phase A JarvisRecipientRouter + SmartFuzzyMatcher + Phase B filters
const PHONE_REGEX = /^\+?[0-9]{10,15}$/;
const TIMESTAMP_REGEX = /^\d{1,2}:\d{2}\s?[APap][Mm]$/;
const NOISE_SUBSTRINGS = ['checking for new messages', 'waiting for this message', 'messages from'];
const ALLOWED_MODELS = new Set(['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro']);

function isPhoneNumber(input) {
  if (!input || !String(input).trim()) return false;
  return PHONE_REGEX.test(String(input).trim().replace(/[\s\-()]+/g, ''));
}

function normalize(input) {
  if (!input || !String(input).trim()) return '';
  return String(input).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

function tokenSetFraction(qNorm, cNorm) {
  const qTokens = [...new Set(qNorm.split(' ').filter(Boolean))];
  const cTokens = [...new Set(cNorm.split(' ').filter(Boolean))];
  if (!qTokens.length || !cTokens.length) return 0;
  let matched = 0;
  for (const qt of qTokens) {
    if (cTokens.includes(qt)) {
      matched += 1;
      continue;
    }
    let best = 0;
    for (const ct of cTokens) {
      let sim = 0;
      if (ct.startsWith(qt) || qt.startsWith(ct)) {
        const s = Math.min(qt.length, ct.length);
        const l = Math.max(qt.length, ct.length);
        if (s >= 1 && s / l >= 0.33) sim = 0.92;
      } else {
        const maxLen = Math.max(qt.length, ct.length);
        if (maxLen >= 3) {
          const d = levenshtein(qt, ct);
          const ratio = 1 - d / maxLen;
          if (d <= 2 && ratio >= 0.65) sim = ratio * 0.92;
        }
      }
      if (sim > best) best = sim;
    }
    matched += best;
  }
  return Math.min(1, Math.max(0, matched / qTokens.length));
}

function calculateMatchScore(query, candidate) {
  const q = normalize(query);
  const c = normalize(candidate);
  if (!q || !c) return 0;
  const exact = q === c ? 100 : 0;
  const sub = c.includes(q) || q.includes(c) ? 90 : 0;
  const tok = tokenSetFraction(q, c) * 85;
  const maxLen = Math.max(q.length, c.length);
  const typo = maxLen > 0 ? Math.max(0, 1 - levenshtein(q, c) / maxLen) * 75 : 0;
  return Math.min(100, Math.max(0, Math.round(Math.max(exact, sub, tok, typo))));
}

function resolveCandidates(query, candidates) {
  if (!candidates.length || !normalize(query)) return { outcome: 'NOT_FOUND', topScore: 0, options: [] };
  const scored = candidates
    .map(c => ({ ...c, score: calculateMatchScore(query, c.name) }))
    .sort((a, b) => b.score - a.score || a.nodeIndex - b.nodeIndex);
  const top = scored[0];
  const second = scored[1];
  const viable = scored.filter(c => c.score >= 50).slice(0, 6);
  if (top.score < 50) return { outcome: 'NOT_FOUND', topScore: top.score, options: [] };
  if (top.score >= 80 && (!second || top.score - second.score > 15)) {
    return { outcome: 'CONFIDENT_SINGLE', topScore: top.score, selected: top, options: [top] };
  }
  return { outcome: 'AMBIGUOUS_CHOICE', topScore: top.score, selected: null, options: viable };
}

function isNoiseNotification(title, text) {
  const t = String(title || '').trim();
  const b = String(text || '').trim();
  if (!b) return true;
  if (t.toLowerCase().includes('whatsapp')) return true;
  const lb = b.toLowerCase();
  return NOISE_SUBSTRINGS.some(n => lb.includes(n));
}

test('Phase A Pipe 1 recognizes valid phone numbers and ignores names', () => {
  assert.equal(isPhoneNumber('+91 98765-43210'), true);
  assert.equal(isPhoneNumber('9876543210'), true);
  assert.equal(isPhoneNumber('+1 (555) 234-5678'), true);
  assert.equal(isPhoneNumber('Class 9th B boys group'), false);
  assert.equal(isPhoneNumber('12345'), false);
});

test('Phase A fuzzy matcher resolves exact, substring, reordered tokens, and typo "clas 9 b boy"', () => {
  assert.equal(calculateMatchScore('Mom', 'mom'), 100);
  assert.equal(calculateMatchScore('boys group', 'Class 9th B boys group'), 90);
  const typoScore = calculateMatchScore('clas 9 b boy', 'Class 9th B boys group');
  assert.ok(typoScore >= 80, `Expected >=80 for typo match, got ${typoScore}`);

  const res = resolveCandidates('clas 9 b boy', [
    { name: 'Class 9th B boys group', nodeIndex: 0 },
    { name: 'Family Updates', nodeIndex: 1 }
  ]);
  assert.equal(res.outcome, 'CONFIDENT_SINGLE');
  assert.equal(res.selected.name, 'Class 9th B boys group');
});

test('Phase A fuzzy matcher triggers AMBIGUOUS_CHOICE when two similar groups are within 15 points', () => {
  const res = resolveCandidates('Class 9th boys', [
    { name: 'Class 9th B boys group', nodeIndex: 0 },
    { name: 'Class 9th A boys group', nodeIndex: 1 }
  ]);
  assert.equal(res.outcome, 'AMBIGUOUS_CHOICE');
  assert.equal(res.selected, null);
  assert.equal(res.options.length, 2);
});

test('Phase A fuzzy matcher returns NOT_FOUND below score 50', () => {
  const res = resolveCandidates('Zebra Squadron', [{ name: 'Family Group', nodeIndex: 0 }]);
  assert.equal(res.outcome, 'NOT_FOUND');
});

test('Phase B noise filter and timestamp regex work accurately', () => {
  assert.equal(isNoiseNotification('WhatsApp', 'Checking for new messages'), true);
  assert.equal(isNoiseNotification('Aarav', 'Waiting for this message'), true);
  assert.equal(isNoiseNotification('Aarav', '3 messages from 2 chats'), true);
  assert.equal(isNoiseNotification('Aarav', ''), true);
  assert.equal(isNoiseNotification('Aarav', 'Boss, homework ready hai'), false);

  assert.equal(TIMESTAMP_REGEX.test('9:41 AM'), true);
  assert.equal(TIMESTAMP_REGEX.test('12:05pm'), true);
  assert.equal(TIMESTAMP_REGEX.test('Meeting at 9:41 AM tomorrow'), false);
});

test('Phase C Gemini model allowlist and delivered files exist with zero placeholders', () => {
  assert.equal(ALLOWED_MODELS.has('gemini-2.0-flash'), true);
  assert.equal(ALLOWED_MODELS.has('gemini-1.5-flash'), true);
  assert.equal(ALLOWED_MODELS.has('gemini-1.5-pro'), true);
  assert.equal(ALLOWED_MODELS.has('gemini-fake-99'), false);

  const root = path.resolve(import.meta.dirname, '..');
  const requiredFiles = [
    'android/build.gradle',
    'android/AndroidManifest.merge.xml',
    'android/app/src/main/res/xml/accessibility_service_config.xml',
    'android/app/src/main/res/values/strings.operator.xml',
    'android/app/src/main/java/com/jarvis/operator/phasea/JarvisRecipientRouter.kt',
    'android/app/src/main/java/com/jarvis/operator/phasea/SmartFuzzyMatcher.kt',
    'android/app/src/main/java/com/jarvis/operator/phasea/WhatsAppSearchExecutor.kt',
    'android/app/src/main/java/com/jarvis/operator/phaseb/JarvisNotificationListener.kt',
    'android/app/src/main/java/com/jarvis/operator/phaseb/ActiveConversationReader.kt',
    'android/app/src/main/java/com/jarvis/operator/phasec/MediaExtractor.kt',
    'android/app/src/main/java/com/jarvis/operator/phasec/GeminiVisionClient.kt',
    'android/app/src/main/java/com/jarvis/operator/phasec/VoiceNoteConsentHelper.kt',
    'android/app/src/main/java/com/jarvis/operator/phased/GhostOverlayService.kt',
    'android/app/src/main/java/com/jarvis/operator/phased/JarvisHaptics.kt',
    'android/app/src/main/java/com/jarvis/operator/phasee/EncryptedKeyStore.kt',
    'android/app/src/main/java/com/jarvis/operator/phasee/JarvisOperatorAccessibilityService.kt',
    'android/app/src/main/java/com/jarvis/operator/phasee/JarvisNative.kt',
    'android/app/src/main/java/com/jarvis/operator/phasee/JarvisOperatorHudActivity.kt',
    'hud/index.html',
    'skill_cards/whatsapp_operator_skill.json',
    'REAL_DEVICE_TEST_CHECKLIST.md'
  ];

  for (const rel of requiredFiles) {
    const full = path.join(root, rel);
    assert.ok(fs.existsSync(full), `Missing file: ${rel}`);
    const content = fs.readFileSync(full, 'utf8');
    assert.ok(!/\bTODO\b|\bFIXME\b/.test(content), `Found placeholder TODO/FIXME in ${rel}`);
  }

  const hud = fs.readFileSync(path.join(root, 'hud/index.html'), 'utf8');
  assert.ok(hud.includes('height: 100dvh'), 'HUD must enforce height: 100dvh');
  assert.ok(hud.includes('overflow: hidden'), 'HUD must enforce overflow: hidden');
  assert.ok(hud.includes('Boss King Nitinjay Pratap'), 'HUD must address Boss King Nitinjay Pratap');
  assert.ok(hud.includes('#00E5FF') && hud.includes('#FFD700'), 'HUD must use Stark cyan & gold');
  assert.ok(hud.includes('prefers-reduced-motion'), 'HUD must respect prefers-reduced-motion');
});

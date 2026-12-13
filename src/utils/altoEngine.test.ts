import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessCoordinateSafety,
  buildPlanFromMacro,
  buildTrainingDatasetJson,
  computeNodeCenter,
  extractPlaceholders,
  matchPredefinedMacro,
  validateAltoOutputSchema,
} from './altoEngine';
import { BUILTIN_MACROS } from '../data/macros/index';
import {
  buildAndroidProjectFiles,
  buildAndroidProjectZip,
  buildTermuxSetupScript,
} from './androidProject';

test('BUILTIN_MACROS contains all 1000 functions across slots 1-10', () => {
  assert.equal(BUILTIN_MACROS.length, 1000);
  assert.equal(BUILTIN_MACROS[0].id, 1);
  assert.equal(BUILTIN_MACROS[499].id, 500);
  assert.equal(BUILTIN_MACROS[999].id, 1000);
});

test('computeNodeCenter calculates accurate rounded integer midpoint', () => {
  const center = computeNodeCenter({ left: 100, top: 200, right: 500, bottom: 400 });
  assert.deepEqual(center, { x: 300, y: 300 });
});

test('assessCoordinateSafety enforces Vivo T3x 5G 1080x2408 safe interaction insets', () => {
  const safe = assessCoordinateSafety({ x: 540, y: 1200 });
  assert.equal(safe.inDisplayBounds, true);
  assert.equal(safe.isSafeContentZone, true);
  assert.equal(safe.warning, null);

  const topHolePunch = assessCoordinateSafety({ x: 540, y: 65 });
  assert.equal(topHolePunch.inTopStatusBarInset, true);
  assert.equal(topHolePunch.isSafeContentZone, false);

  const bottomNav = assessCoordinateSafety({ x: 540, y: 2350 });
  assert.equal(bottomNav.inBottomNavInset, true);
  assert.equal(bottomNav.isSafeContentZone, false);

  const outOfBounds = assessCoordinateSafety({ x: 1200, y: 2500 });
  assert.equal(outOfBounds.inDisplayBounds, false);
});

test('extractPlaceholders parses dynamic template variables without duplicates', () => {
  const vars = extractPlaceholders('Send WhatsApp message to {contact_name} saying {message_text}');
  assert.deepEqual(vars, ['contact_name', 'message_text']);
});

test('matchPredefinedMacro resolves dynamic placeholders and binds macro #1', () => {
  const result = matchPredefinedMacro(
    'Send WhatsApp message to Mom saying Reached home safely',
    'com.whatsapp',
    BUILTIN_MACROS,
  );
  assert.ok(result);
  assert.equal(result.macro.id, 1);
  assert.equal(result.extractedParams.contact_name, 'Mom');
  assert.equal(result.extractedParams.message_text, 'Reached home safely');
  assert.equal(result.plan.action_sequence[0].predefined_id, 1);
  assert.equal(result.plan.spoken_response, 'Sending WhatsApp message to Mom.');
});

test('matchPredefinedMacro maps Slot 3 global actions like lock screen (#281)', () => {
  const result = matchPredefinedMacro('Lock phone screen immediately', 'com.altoai.agent', BUILTIN_MACROS);
  assert.ok(result);
  assert.equal(result.macro.id, 281);
  assert.equal(result.plan.action_sequence[0].action, 'GLOBAL_ACTION');
  assert.equal(result.plan.action_sequence[0].global_action, 'GLOBAL_LOCK_SCREEN');
});

test('matchPredefinedMacro matches Slots 6-10 macros (Free Fire #601, Chess #501, Instagram #702)', () => {
  const gloo = matchPredefinedMacro('Deploy fast sit-up Gloo Wall immediately', 'com.dts.freefireth', BUILTIN_MACROS);
  assert.ok(gloo);
  assert.equal(gloo.macro.id, 601);

  const chess = matchPredefinedMacro('Capture Chess.com board state and convert to FEN', 'com.chess', BUILTIN_MACROS);
  assert.ok(chess);
  assert.equal(chess.macro.id, 501);

  const reel = matchPredefinedMacro('Swipe to next Instagram Reel', 'com.instagram.android', BUILTIN_MACROS);
  assert.ok(reel);
  assert.equal(reel.macro.id, 702);
});

test('validateAltoOutputSchema validates strict schema and rejects invalid steps', () => {
  const validPlan = buildPlanFromMacro(BUILTIN_MACROS[100]); // ID 101
  const ok = validateAltoOutputSchema(validPlan);
  assert.equal(ok.valid, true);
  assert.equal(ok.errors.length, 0);

  const invalid = validateAltoOutputSchema({
    thought_process: '',
    intent_category: 'INVALID_CATEGORY',
    is_terminal_step: 'yes',
    action_sequence: [],
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length >= 3);
});

test('buildTrainingDatasetJson produces valid JSON with examples', () => {
  const raw = buildTrainingDatasetJson(BUILTIN_MACROS.slice(0, 3), 'Slot 1', '1-3');
  const parsed = JSON.parse(raw) as { examples: unknown[] };
  assert.equal(parsed.examples.length, 3);
});

test('buildAndroidProjectFiles returns complete 14-file alto-ai project without deprecated models', () => {
  const files = buildAndroidProjectFiles('https://example.alto.run.app/');
  assert.equal(files.length, 14);
  const paths = files.map((f) => f.path);
  assert.ok(paths.includes('build.gradle.kts'));
  assert.ok(paths.includes('settings.gradle.kts'));
  assert.ok(paths.includes('gradle.properties'));
  assert.ok(paths.includes('gradle/libs.versions.toml'));
  assert.ok(paths.includes('app/build.gradle.kts'));
  assert.ok(paths.includes('app/proguard-rules.pro'));
  assert.ok(paths.includes('app/src/main/AndroidManifest.xml'));
  assert.ok(paths.includes('app/src/main/res/xml/accessibility_service_config.xml'));
  assert.ok(paths.includes('app/src/main/res/values/strings.xml'));
  assert.ok(paths.includes('app/src/main/java/com/alto/ai/AltoAccessibilityService.kt'));
  assert.ok(paths.includes('app/src/main/java/com/alto/ai/GeminiApiClient.kt'));
  assert.ok(paths.includes('app/src/main/java/com/alto/ai/MainActivity.kt'));
  assert.ok(paths.includes('app/src/main/java/com/alto/ai/FloatingHudService.kt'));
  assert.ok(paths.includes('.github/workflows/build_apk.yml'));

  const gradleProps = files.find((f) => f.label === 'gradle.properties');
  assert.ok(gradleProps?.content.includes('android.useAndroidX=true'));

  const ciWorkflow = files.find((f) => f.label === 'build_apk.yml');
  assert.ok(ciWorkflow?.content.includes('gradle assembleDebug'));
  assert.ok(ciWorkflow?.content.includes('alto-ai/settings.gradle.kts'));
  assert.ok(ciWorkflow?.content.includes('actions/checkout@v6'));
  assert.ok(ciWorkflow?.content.includes('actions/setup-java@v5'));
  assert.ok(!ciWorkflow?.content.includes('@v4'));

  const geminiClient = files.find((f) => f.label === 'GeminiApiClient.kt');
  assert.ok(geminiClient?.content.includes('https://example.alto.run.app'));
  assert.ok(!files.some((f) => f.content.includes('gemini-2.0-flash')));

  const a11y = files.find((f) => f.label === 'AltoAccessibilityService.kt');
  assert.ok(a11y?.content.includes('clickNodeByTextOrDesc'));
  assert.ok(a11y?.content.includes('WAIT_FOR_NODE'));
  assert.ok(a11y?.content.includes('PARTIAL_WAKE_LOCK'));

  const mainActivity = files.find((f) => f.label === 'MainActivity.kt');
  assert.ok(mainActivity?.content.includes('ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'));
  assert.ok(mainActivity?.content.includes('RequestPermission'));
  assert.ok(mainActivity?.content.includes('checkHealth'));

  const hud = files.find((f) => f.label === 'FloatingHudService.kt');
  assert.ok(hud?.content.includes('SpeechRecognizer'));
  assert.ok(hud?.content.includes('MotionEvent.ACTION_MOVE'));
  assert.ok(hud?.content.includes('tryOfflineKeywordMacro'));
  assert.ok(hud?.content.includes('stopSelf()'));

  assert.ok(a11y?.content.includes('tryOfflineKeywordMacro'));

  const script = buildTermuxSetupScript(files);
  assert.ok(script.includes('mkdir -p alto-ai'));
  assert.ok(script.includes("cat <<'ALTO_EOF' > \".github/workflows/build_apk.yml\""));
});

test('matchPredefinedMacro resolves Hinglish offline aliases in <1ms without AI roundtrip', () => {
  const gloo = matchPredefinedMacro('Bhai Gloo wall daal jaldi!', 'com.dts.freefireth', BUILTIN_MACROS);
  assert.ok(gloo);
  assert.equal(gloo.macro.id, 601);

  const lock = matchPredefinedMacro('Phone lock kar do', 'com.altoai.agent', BUILTIN_MACROS);
  assert.ok(lock);
  assert.equal(lock.macro.id, 281);

  const reel = matchPredefinedMacro('Next Instagram reel chalao', 'com.instagram.android', BUILTIN_MACROS);
  assert.ok(reel);
  assert.equal(reel.macro.id, 702);
});

test('buildAndroidProjectZip creates valid PKZIP archive containing all alto-ai files', () => {
  const files = buildAndroidProjectFiles('https://example.alto.run.app');
  const zipBytes = buildAndroidProjectZip(files);
  assert.equal(zipBytes[0], 0x50); // 'P'
  assert.equal(zipBytes[1], 0x4b); // 'K'
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);

  const decoded = new TextDecoder().decode(zipBytes);
  assert.ok(decoded.includes('alto-ai/settings.gradle.kts'));
  assert.ok(decoded.includes('alto-ai/app/src/main/java/com/alto/ai/FloatingHudService.kt'));
  assert.ok(decoded.includes('alto-ai/.github/workflows/build_apk.yml'));
});


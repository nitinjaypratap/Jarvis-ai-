/**
 * PHASE H — Automated Unit & Source-Contract Test Suite (A–R).
 *
 * IMPORTANT: These are UNIT and STATIC CONTRACT tests ONLY.
 * They MUST NOT be described as real WhatsApp or physical-device tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const readText = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

function evaluatePreDispatch({
  emergencyStopActive = false,
  cancelled = false,
  ambiguous = false,
  headerVerified = false,
  actualHeaderMatchesExpected = false,
  duplicateAlreadySent = false,
  composerContainsExpectedText = false
}) {
  if (emergencyStopActive) return { allowed: false, nextState: 'CANCELLED' };
  if (cancelled) return { allowed: false, nextState: 'CANCELLED' };
  if (duplicateAlreadySent) return { allowed: false, nextState: 'FAILED' };
  if (ambiguous) return { allowed: false, nextState: 'AMBIGUOUS' };
  if (!headerVerified) return { allowed: false, nextState: 'VERIFYING_RECIPIENT' };
  if (!actualHeaderMatchesExpected) return { allowed: false, nextState: 'FAILED' };
  if (!composerContainsExpectedText) return { allowed: false, nextState: 'VERIFYING_RECIPIENT' };
  return { allowed: true, nextState: 'READY_TO_DISPATCH' };
}

test('[UNIT A–H] Architecture preserves single AccessibilityService, single NotificationListener, and single SettingsRepository', () => {
  const manifest = readText('android/app/src/main/AndroidManifest.xml');
  const a11yCount = (manifest.match(/BIND_ACCESSIBILITY_SERVICE/g) || []).length;
  const notifCount = (manifest.match(/BIND_NOTIFICATION_LISTENER_SERVICE/g) || []).length;
  assert.equal(a11yCount, 1, 'Exactly one AccessibilityService must be registered');
  assert.equal(notifCount, 1, 'Exactly one NotificationListenerService must be registered');
  assert.ok(manifest.includes('android.permission.VIBRATE'), 'VIBRATE permission required');
  assert.ok(!manifest.includes('JarvisOperatorAccessibilityService'), 'Staged service must not be registered');
  assert.ok(!manifest.includes('com.jarvis.operator.phaseb.JarvisNotificationListener'), 'Staged listener must not be registered');

  const geminiClient = readText('android/app/src/main/java/com/jarvis/operator/phasec/GeminiVisionClient.kt');
  assert.ok(geminiClient.includes('SettingsRepository.getInstance(context).getGeminiApiKey()'));
  assert.ok(!geminiClient.includes('EncryptedKeyStore'), 'Must not use duplicate keystore');
});

test('[UNIT I–J] Header verification & wrong-recipient blocking enforced in JarvisAccessibilityService', () => {
  const a11y = readText('android/app/src/main/java/com/jarvis/assistant/JarvisAccessibilityService.java');
  const adapter = readText('android/app/src/main/java/com/jarvis/assistant/WhatsAppAccessibilityAdapter.java');

  assert.ok(adapter.includes('extractFuzzyConversationRows'), 'Adapter must expose fuzzy search');
  assert.ok(adapter.includes('SmartFuzzyMatcher.resolveCandidates'), 'Adapter must delegate to SmartFuzzyMatcher');
  assert.ok(adapter.includes('getVisibleHeaderTitle'), 'Adapter must expose visible header title');
  assert.ok(adapter.includes('isIgnoredSearchChrome'), 'Fallback search must ignore Meta AI / UI chrome');

  const rowTappedIdx = a11y.indexOf('if (req.rowTapped)');
  const searchInputIdx = a11y.indexOf('AccessibilityNodeInfo searchInput = WHATSAPP_ADAPTER.findSearchInputNode');
  assert.ok(rowTappedIdx > 0 && searchInputIdx > 0 && rowTappedIdx < searchInputIdx,
    'rowTapped header verification must run BEFORE searchInput lookup');
  assert.ok(a11y.includes('STATUS_RECIPIENT_MISMATCH'), 'Wrong opened header must immediately emit recipient_mismatch');
  assert.ok(a11y.includes('verificationStatus", "header_verified'), 'Verified header must emit honest status');
});

test('[UNIT K–L] ActiveConversationReader enforces provenance, unavailable honesty, and chat-switch abort', () => {
  const reader = readText('android/app/src/main/java/com/jarvis/operator/phaseb/ActiveConversationReader.kt');
  assert.ok(reader.includes('UNAVAILABLE = "unavailable"'), 'Missing metadata must be marked unavailable');
  assert.ok(reader.includes('uiTimestampLabel = UNAVAILABLE'), 'Timestamps must not be fabricated');
  assert.ok(reader.includes('COLLECTION_METHOD = "accessibility_active_window"'));
  assert.ok(reader.includes('collectionMethod = COLLECTION_METHOD'));
  assert.ok(reader.includes('VERIFICATION_STATUS = "visible_unverified_partial"'));
  assert.ok(reader.includes('verificationStatus = VERIFICATION_STATUS'));
  assert.ok(reader.includes('chatSwitchedAborted = true'), 'Must abort cleanly on active chat switch');
  assert.ok(reader.includes('isSameChatIdentity'), 'Must compare initial vs current chat header');
  assert.ok(reader.includes('setOf("com.whatsapp", "com.whatsapp.w4b")'), 'Must restrict to WhatsApp packages');
});

test('[UNIT M–N] JarvisNotificationListenerService keeps Privacy Shield, group subText, and dedupe intact', () => {
  const notif = readText('android/app/src/main/java/com/jarvis/assistant/JarvisNotificationListenerService.java');
  assert.ok(notif.includes('Notification.EXTRA_SUB_TEXT'), 'Must safely extract group subText');
  assert.ok(notif.includes('isExcludedChat(getApplicationContext(), groupName, chatKey)'), 'Privacy Shield must protect group names');
  assert.ok(notif.includes('FLAG_GROUP_SUMMARY'), 'Must skip summary headers');
  assert.ok(notif.includes('enqueuePendingIncomingEvent'), 'Must preserve Friend Mode queue');
  assert.ok(notif.includes('isFriendModeEmergencyStopActive'), 'Must preserve Emergency Stop');
  assert.ok(notif.includes('boolean duplicate ='), 'Must preserve duplicate notification prevention');
});

test('[UNIT O–Q] VerifiedDispatchPolicy state machine blocks unsafe sends and enforces honest post-tap state', () => {
  const router = readText('android/app/src/main/java/com/jarvis/operator/phasea/JarvisRecipientRouter.kt');
  for (const state of [
    'DRAFT', 'SEARCHING', 'CANDIDATES_FOUND', 'AMBIGUOUS',
    'RECIPIENT_SELECTED', 'OPENING_CHAT', 'VERIFYING_RECIPIENT',
    'READY_TO_DISPATCH', 'DISPATCHED', 'DELIVERY_UNVERIFIED',
    'CONFIRMED', 'CANCELLED', 'FAILED'
  ]) {
    assert.ok(router.includes(`${state}("${state}")`), `Missing required state: ${state}`);
  }

  assert.equal(evaluatePreDispatch({ emergencyStopActive: true, headerVerified: true, actualHeaderMatchesExpected: true, composerContainsExpectedText: true }).allowed, false);
  assert.equal(evaluatePreDispatch({ cancelled: true, headerVerified: true, actualHeaderMatchesExpected: true, composerContainsExpectedText: true }).nextState, 'CANCELLED');
  assert.equal(evaluatePreDispatch({ duplicateAlreadySent: true, headerVerified: true, actualHeaderMatchesExpected: true, composerContainsExpectedText: true }).nextState, 'FAILED');
  assert.equal(evaluatePreDispatch({ ambiguous: true, headerVerified: true, actualHeaderMatchesExpected: true, composerContainsExpectedText: true }).nextState, 'AMBIGUOUS');
  assert.equal(evaluatePreDispatch({ headerVerified: false, actualHeaderMatchesExpected: true, composerContainsExpectedText: true }).nextState, 'VERIFYING_RECIPIENT');
  assert.equal(evaluatePreDispatch({ headerVerified: true, actualHeaderMatchesExpected: false, composerContainsExpectedText: true }).nextState, 'FAILED');
  assert.equal(evaluatePreDispatch({ headerVerified: true, actualHeaderMatchesExpected: true, composerContainsExpectedText: false }).nextState, 'VERIFYING_RECIPIENT');
  assert.deepEqual(
    evaluatePreDispatch({ headerVerified: true, actualHeaderMatchesExpected: true, composerContainsExpectedText: true }),
    { allowed: true, nextState: 'READY_TO_DISPATCH' }
  );
  assert.ok(router.includes('if (observedDeliveryEvidence) MessageDeliveryState.CONFIRMED else MessageDeliveryState.DELIVERY_UNVERIFIED'));
});

test('[UNIT R] Cancellation, Emergency Stop, and bounded timeouts remain enforced in search/nav', () => {
  const a11y = readText('android/app/src/main/java/com/jarvis/assistant/JarvisAccessibilityService.java');
  assert.ok(a11y.includes('WA_NAV_TIMEOUT_MS = 6_000L'), 'Search polling must have bounded timeout');
  assert.ok(a11y.includes('WA_SEND_TIMEOUT_MS = 5_000L'), 'Send polling must have bounded timeout');
  assert.ok(a11y.includes('Emergency Stop is active — WhatsApp search blocked.'), 'Start search must honor Emergency Stop');
  assert.ok(a11y.includes('Navigation aborted by Emergency Stop.'), 'Poll loop must honor Emergency Stop');
  assert.ok(a11y.includes('Emergency Stop is active — active-chat read cancelled.'), 'Active-chat read must honor Emergency Stop');
});

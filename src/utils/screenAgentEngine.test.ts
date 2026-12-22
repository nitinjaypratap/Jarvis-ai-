import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPrivacyPauseTransition,
  buildLocalExecutionPlan,
  isSafeNavigationMemoryEntry,
  routeScreenAgentCommand,
} from './screenAgentEngine';

test('Level 1 direct English, Hindi, and Hinglish commands require 0 Gemini calls', () => {
  const cases: Array<[string, string]> = [
    ['Open YouTube', 'OPEN_APP'],
    ['YouTube kholo', 'OPEN_APP'],
    ['WhatsApp kholo', 'OPEN_APP'],
    ['Settings kholo', 'OPEN_APP'],
    ['Go Home', 'GO_HOME'],
    ['pichhe jao', 'GO_BACK'],
    ['neeche scroll karo', 'SCROLL'],
    ['automation stop karo', 'STOP_AUTOMATION'],
    ['current task continue karo', 'RESUME_AUTOMATION'],
  ];

  for (const [cmd, expectedIntent] of cases) {
    const res = routeScreenAgentCommand(cmd);
    assert.equal(res.level, 1, `Expected Level 1 for "${cmd}"`);
    assert.equal(res.intentKind, expectedIntent, `Unexpected intent for "${cmd}"`);
    assert.equal(res.apiCallsExpected, 0, `Expected 0 API calls for "${cmd}"`);
  }
});

test('Level 2 UI automation routes multi-step searches and button taps with 0 Gemini calls', () => {
  const yt = routeScreenAgentCommand('Jarvis open YouTube and search latest AI news.');
  assert.equal(yt.level, 2);
  assert.equal(yt.intentKind, 'OPEN_APP_AND_SEARCH');
  assert.equal(yt.targetApp, 'youtube');
  assert.equal(yt.query, 'latest AI news');
  assert.equal(yt.apiCallsExpected, 0);

  const plan = buildLocalExecutionPlan(yt);
  assert.deepEqual(
    plan.map((s) => s.kind),
    ['OPEN_APP', 'OPEN_SEARCH_UI', 'TYPE_QUERY_AND_SUBMIT', 'VERIFY_SEARCH_RESULTS'],
  );

  const chrome = routeScreenAgentCommand('Chrome mein Python search karo');
  assert.equal(chrome.level, 2);
  assert.equal(chrome.intentKind, 'OPEN_APP_AND_SEARCH');
  assert.equal(chrome.targetApp, 'chrome');
  assert.equal(chrome.query, 'Python');
  assert.equal(chrome.apiCallsExpected, 0);

  const nextBtn = routeScreenAgentCommand('next button dabao');
  assert.equal(nextBtn.level, 2);
  assert.equal(nextBtn.intentKind, 'CLICK_NAMED_CONTROL');
  assert.equal(nextBtn.targetLabel, 'next');
  assert.equal(nextBtn.apiCallsExpected, 0);

  const searchYt = routeScreenAgentCommand('Search YouTube');
  assert.equal(searchYt.level, 2);
  assert.equal(searchYt.targetApp, 'youtube');
  assert.equal(searchYt.apiCallsExpected, 0);
});

test('Level 3 visual/unfamiliar commands escalate to Gemini Hydrogen', () => {
  const desc = routeScreenAgentCommand('screen par kya hai?');
  assert.equal(desc.level, 3);
  assert.equal(desc.intentKind, 'DESCRIBE_SCREEN');
  assert.equal(desc.requiresScreenshot, true);
  assert.equal(desc.apiCallsExpected, 1);

  const complex = routeScreenAgentCommand('Compare the top two chess moves and explain why');
  assert.equal(complex.level, 3);
  assert.equal(complex.intentKind, 'AI_REASONING');
  assert.equal(complex.simpleReasoning, false);
});

test('Privacy Pause transition immediately stops capture, cancels requests, and reports exact message', () => {
  const res = applyPrivacyPauseTransition();
  assert.equal(res.privacyPaused, true);
  assert.equal(res.status, 'paused');
  assert.equal(res.statusMessage, 'Screen access paused.');
  assert.equal(res.cancelPendingRequests, true);
  assert.equal(res.clearCachedScreenshot, true);
  assert.equal(res.agentActive, false);
});

test('Navigation memory rejects sensitive packages, passwords, OTPs, and banking fields', () => {
  assert.equal(isSafeNavigationMemoryEntry('com.google.android.youtube', 'menu_item_search', 'Search'), true);
  assert.equal(isSafeNavigationMemoryEntry('com.phonepe.app', 'search_bar', 'Search'), false);
  assert.equal(isSafeNavigationMemoryEntry('com.whatsapp', 'entry', 'Message'), false);
  assert.equal(isSafeNavigationMemoryEntry('com.example.app', 'otp_input', 'Enter OTP'), false);
  assert.equal(isSafeNavigationMemoryEntry('com.example.app', 'login_box', 'Password'), false);
});

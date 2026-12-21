import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkSensitiveScreen,
  clampAgentStepCap,
  DEFAULT_AGENT_MAX_STEPS,
  mustRequireUserApproval,
  parseAgentStepDecision,
} from './actionAgent';

test('parseAgentStepDecision parses OPEN_APP, TAP, and TYPE JSON with coordinate clamping', () => {
  const openDecision = parseAgentStepDecision(
    JSON.stringify({
      thought: 'Open YouTube to search for songs.',
      action: 'OPEN_APP',
      targetId: '',
      x: 500,
      y: 500,
      text: 'YouTube',
      submit: false,
      requiresApproval: false,
      spokenStatus: 'Opening YouTube…',
    }),
  );
  assert.equal(openDecision.validJson, true);
  assert.equal(openDecision.action, 'OPEN_APP');
  assert.equal(openDecision.text, 'YouTube');
  assert.equal(openDecision.submit, false);
  assert.equal(openDecision.spokenStatus, 'Opening YouTube…');

  const tapDecision = parseAgentStepDecision(
    JSON.stringify({
      thought: 'Tap search bar',
      action: 'click',
      targetId: 'search_button',
      x: 1450,
      y: -30,
      requiresApproval: false,
      spokenStatus: 'Tapping Search…',
    }),
  );
  assert.equal(tapDecision.validJson, true);
  assert.equal(tapDecision.action, 'TAP');
  assert.equal(tapDecision.targetId, 'search_button');
  assert.equal(tapDecision.x, 1000);
  assert.equal(tapDecision.y, 0);

  const typeDecision = parseAgentStepDecision(
    JSON.stringify({
      thought: 'Type query into search field',
      action: 'TYPE',
      targetId: 'search_edit_text',
      text: 'lo-fi beats',
    }),
  );
  assert.equal(typeDecision.validJson, true);
  assert.equal(typeDecision.action, 'TYPE');
  assert.equal(typeDecision.submit, true);
  assert.equal(typeDecision.text, 'lo-fi beats');
});

test('parseAgentStepDecision strips markdown code fences and falls back cleanly on malformed JSON', () => {
  const fenced =
    '```json\n{"thought":"Scroll feed","action":"SCROLL","x":500,"y":500,"text":"down","spokenStatus":"Scrolling down…"}\n```';
  const parsed = parseAgentStepDecision(fenced);
  assert.equal(parsed.validJson, true);
  assert.equal(parsed.action, 'SCROLL');
  assert.equal(parsed.text, 'down');

  const malformed = parseAgentStepDecision('Tap the search bar please.');
  assert.equal(malformed.validJson, false);
  assert.equal(malformed.action, 'ASK_USER');
  assert.equal(malformed.requiresApproval, true);
  assert.equal(malformed.spokenStatus, 'Tap the search bar please.');
});

test('clampAgentStepCap enforces 1 to 10 maximum steps', () => {
  assert.equal(clampAgentStepCap(10), DEFAULT_AGENT_MAX_STEPS);
  assert.equal(clampAgentStepCap(25), 10);
  assert.equal(clampAgentStepCap(0), 1);
  assert.equal(clampAgentStepCap(-4), 1);
  assert.equal(clampAgentStepCap('not-a-number'), 10);
  assert.equal(clampAgentStepCap(4), 4);
});

test('checkSensitiveScreen blocks banking, UPI, password managers, security settings, and OTP/PIN screens', () => {
  const gpay = checkSensitiveScreen('com.google.android.apps.nbu.paisa.user', 'Pay ₹500');
  assert.equal(gpay.blocked, true);

  const phonepe = checkSensitiveScreen('com.phonepe.app', 'Home');
  assert.equal(phonepe.blocked, true);

  const paytm = checkSensitiveScreen('net.one97.paytm', 'Wallet');
  assert.equal(paytm.blocked, true);

  const sbi = checkSensitiveScreen('com.sbi.lotusintouch', 'Accounts');
  assert.equal(sbi.blocked, true);

  const onePassword = checkSensitiveScreen('com.agilebits.onepassword', 'Vault');
  assert.equal(onePassword.blocked, true);

  const secSettings = checkSensitiveScreen('com.android.settings', 'Security & privacy Biometric unlock');
  assert.equal(secSettings.blocked, true);

  const uninstall = checkSensitiveScreen('com.google.android.packageinstaller', 'Do you want to uninstall this app?');
  assert.equal(uninstall.blocked, true);

  const otpPrompt = checkSensitiveScreen('com.whatsapp', 'Enter UPI PIN or CVV to continue');
  assert.equal(otpPrompt.blocked, true);

  const youtube = checkSensitiveScreen('com.google.android.youtube', 'Search YouTube Home Shorts Subscriptions');
  assert.equal(youtube.blocked, false);

  const wifiSettings = checkSensitiveScreen('com.android.settings', 'Network & internet Wi-Fi Connected');
  assert.equal(wifiSettings.blocked, false);
});

test('mustRequireUserApproval triggers on sensitive actions and explicit confirmation flags', () => {
  const sendTap = parseAgentStepDecision(
    JSON.stringify({
      thought: 'Tap Send to deliver WhatsApp message',
      action: 'TAP',
      targetId: 'send',
      x: 920,
      y: 940,
      requiresApproval: false,
      spokenStatus: 'Ready to send message.',
    }),
  );
  assert.equal(mustRequireUserApproval(sendTap, 'Send'), true);

  const payTap = parseAgentStepDecision(
    JSON.stringify({
      thought: 'Tap Confirm Order button',
      action: 'TAP',
      targetId: 'checkout_btn',
      requiresApproval: false,
    }),
  );
  assert.equal(mustRequireUserApproval(payTap, 'Confirm Order'), true);

  const callTap = parseAgentStepDecision(
    JSON.stringify({
      thought: 'Call Mom',
      action: 'TAP',
      targetId: 'dial_btn',
      requiresApproval: false,
    }),
  );
  assert.equal(mustRequireUserApproval(callTap, 'Call mobile'), true);

  const deleteTap = parseAgentStepDecision(
    JSON.stringify({
      thought: 'Remove selected item',
      action: 'TAP',
      targetId: 'delete_icon',
      requiresApproval: false,
    }),
  );
  assert.equal(mustRequireUserApproval(deleteTap, 'Delete'), true);

  const safeSearchTap = parseAgentStepDecision(
    JSON.stringify({
      thought: 'Tap Search icon',
      action: 'TAP',
      targetId: 'search_bar',
      requiresApproval: false,
      spokenStatus: 'Opening search bar…',
    }),
  );
  assert.equal(mustRequireUserApproval(safeSearchTap, 'Search'), false);
});

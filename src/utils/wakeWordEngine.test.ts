import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALWAYS_WAKE_RESTART_THROTTLE_MS,
  COMMAND_CAPTURE_WINDOW_MS,
  RESTART_MIN_DELAY_MS,
  computeRestartDelayMs,
  detectWakeWord,
  getWakeLoopStatusLabel,
  isWithinCaptureWindow,
  nextWakeLoopState,
  shouldExecuteVoiceTranscript,
  shouldPauseForEchoGuard,
  tokenMatchesWakeWord,
} from './wakeWordEngine';

test('wake-word state machine loops IDLE_LISTENING -> WAKE_WORD_DETECTED -> COMMAND_LISTENING -> EXECUTING -> IDLE_LISTENING', () => {
  let state = nextWakeLoopState('OFF', 'START');
  assert.equal(state, 'IDLE_LISTENING');
  assert.equal(getWakeLoopStatusLabel(state), "Listening for 'Jarvis'…");

  state = nextWakeLoopState(state, 'WAKE_DETECTED');
  assert.equal(state, 'WAKE_WORD_DETECTED');
  assert.equal(getWakeLoopStatusLabel(state), 'Yes, Commander?');

  state = nextWakeLoopState(state, 'PROMPT_READY');
  assert.equal(state, 'COMMAND_LISTENING');

  state = nextWakeLoopState(state, 'COMMAND_CAPTURED');
  assert.equal(state, 'EXECUTING');
  assert.equal(getWakeLoopStatusLabel(state), 'Executing…');

  state = nextWakeLoopState(state, 'EXECUTION_DONE');
  assert.equal(state, 'IDLE_LISTENING');

  assert.equal(getWakeLoopStatusLabel(state, 'turn on wifi'), 'Queued: turn on wifi');
});

test('restart throttle enforces >= 500ms min delay and >= 2000ms for Always Wake', () => {
  const first = computeRestartDelayMs(0, 1000, true);
  assert.equal(first.allowed, true);
  assert.equal(first.delayMs, RESTART_MIN_DELAY_MS);

  const throttled = computeRestartDelayMs(1000, 1400, true);
  assert.equal(throttled.allowed, false);
  assert.equal(throttled.delayMs, ALWAYS_WAKE_RESTART_THROTTLE_MS - 400);

  const unthrottled = computeRestartDelayMs(1000, 3200, true);
  assert.equal(unthrottled.allowed, true);

  assert.equal(shouldPauseForEchoGuard(true), true);
  assert.equal(shouldPauseForEchoGuard(false), false);
});

test('detectWakeWord finds "jarvis" anywhere and returns the spoken command', () => {
  assert.deepEqual(detectWakeWord('Jarvis, open YouTube'), {
    hasWakeWord: true,
    command: 'open youtube',
    wakeTokenIndex: 0,
  });
  assert.equal(detectWakeWord('hey jarris turn on the torch').hasWakeWord, true);
  assert.equal(detectWakeWord('turn on wifi jarvis').command, 'turn on wifi');
  assert.equal(detectWakeWord('open the notes app').hasWakeWord, false);
  assert.equal(detectWakeWord('open the notes app').command, '');
  assert.equal(detectWakeWord('this service is great').hasWakeWord, false);
});

test('bare wake word yields an empty command so the app enters COMMAND_LISTENING', () => {
  assert.deepEqual(
    { has: detectWakeWord('Jarvis').hasWakeWord, cmd: detectWakeWord('Jarvis').command },
    { has: true, cmd: '' },
  );
  assert.deepEqual(
    { has: detectWakeWord('hey Jarvis!').hasWakeWord, cmd: detectWakeWord('hey Jarvis!').command },
    { has: true, cmd: '' },
  );
});

test('tokenMatchesWakeWord tolerates common STT mis-hearings but not unrelated words', () => {
  assert.equal(tokenMatchesWakeWord('jarvis'), true);
  assert.equal(tokenMatchesWakeWord('jervis'), true);
  assert.equal(tokenMatchesWakeWord('jarvi'), true);
  assert.equal(tokenMatchesWakeWord('survive'), false);
  assert.equal(tokenMatchesWakeWord('service'), false);
  assert.equal(tokenMatchesWakeWord('gen'), false);
});

test('post-wake command capture window expires after COMMAND_CAPTURE_WINDOW_MS', () => {
  const wakeAt = 100_000;
  assert.equal(isWithinCaptureWindow(wakeAt + 100, wakeAt), true);
  assert.equal(isWithinCaptureWindow(wakeAt + COMMAND_CAPTURE_WINDOW_MS, wakeAt), true);
  assert.equal(isWithinCaptureWindow(wakeAt + COMMAND_CAPTURE_WINDOW_MS + 1, wakeAt), false);
  assert.equal(isWithinCaptureWindow(50, 0), false);
});

test('a tap-initiated transcript always executes; hands-free pickups need the wake word', () => {
  // Regression: gating push-to-talk behind the wake word dropped every tapped command.
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: true, wakeLoopEnabled: true, hasWakeWord: false }),
    true,
  );
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: true, wakeLoopEnabled: true, hasWakeWord: true }),
    true,
  );
  // Hands-free pickup with no wake word must stay silent.
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: false, wakeLoopEnabled: true, hasWakeWord: false }),
    false,
  );
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: false, wakeLoopEnabled: true, hasWakeWord: true }),
    true,
  );
  // Wake loop disabled: everything the recognizer returns is a command.
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: false, wakeLoopEnabled: false, hasWakeWord: false }),
    true,
  );
});

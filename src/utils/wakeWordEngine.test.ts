import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALWAYS_WAKE_RESTART_THROTTLE_MS,
  RESTART_MIN_DELAY_MS,
  computeRestartDelayMs,
  getWakeLoopStatusLabel,
  nextWakeLoopState,
  shouldPauseForEchoGuard,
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

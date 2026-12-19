import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decomposeGoalLocally,
  moveStep,
  requiresStepConfirmation,
} from './commandRoutines';

test('decomposeGoalLocally breaks multi-step goal into executable device-agent steps', () => {
  const plan = decomposeGoalLocally('open YouTube search lofi music then set volume 40% then note focus session');
  assert.equal(plan.steps.length, 3);
  assert.equal(plan.steps[0].action, 'youtube_search');
  assert.equal(plan.steps[1].action, 'volume');
  assert.equal(plan.steps[1].param, '40%');
  assert.equal(plan.steps[2].action, 'note');
});

test('moveStep reorders steps safely and confirmation gate protects call/whatsapp', () => {
  const plan = decomposeGoalLocally('call Mom then set alarm 6:30 PM');
  assert.equal(requiresStepConfirmation(plan.steps[0].action), true);
  assert.equal(requiresStepConfirmation(plan.steps[1].action), false);

  const reordered = moveStep(plan.steps, 0, 1);
  assert.equal(reordered[0].action, 'alarm');
  assert.equal(reordered[1].action, 'call');
});

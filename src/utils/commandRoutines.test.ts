import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildYouTubeAutoPlayUrls,
  decomposeGoalLocally,
  extractYouTubeQuery,
  moveStep,
  requiresStepConfirmation,
} from './commandRoutines';

test('decomposeGoalLocally chains composite summarize -> clipboard -> WhatsApp intents', () => {
  const plan = decomposeGoalLocally(
    'Generate summary of chapter notes and send it to Rahul on WhatsApp',
  );
  assert.equal(plan.steps.length, 3);
  assert.equal(plan.steps[0].action, 'summarize_notes');
  assert.equal(plan.steps[0].stage, 'reason_fetch');
  assert.equal(plan.steps[0].agent, 'Brain Agent');
  assert.equal(plan.steps[1].action, 'clipboard_copy');
  assert.equal(plan.steps[1].stage, 'buffer_stage');
  assert.equal(plan.steps[2].action, 'whatsapp');
  assert.equal(plan.steps[2].stage, 'execute_native');
  assert.match(plan.steps[2].param, /Rahul/i);
});

test('extractYouTubeQuery and buildYouTubeAutoPlayUrls handle Hinglish auto-play command', () => {
  const q = extractYouTubeQuery('YouTube par lofi study beats search karke play karo');
  assert.equal(q, 'lofi study beats');
  const urls = buildYouTubeAutoPlayUrls(q);
  assert.equal(
    urls.searchUrl,
    'https://www.youtube.com/results?search_query=lofi%20study%20beats',
  );
  assert.match(urls.embedAutoPlayUrl, /autoplay=1/);
});

test('decomposeGoalLocally handles multi-step goals and reordering', () => {
  const plan = decomposeGoalLocally('Set alarm 6:30 PM, volume 40%, open YouTube morning workout');
  assert.equal(plan.steps[0].action, 'alarm');
  assert.equal(plan.steps[1].action, 'volume');
  assert.equal(plan.steps[2].action, 'youtube_search');

  const reordered = moveStep(plan.steps, 2, 0);
  assert.equal(reordered[0].action, 'youtube_search');
  assert.equal(requiresStepConfirmation('call'), true);
  assert.equal(requiresStepConfirmation('whatsapp'), true);
  assert.equal(requiresStepConfirmation('clipboard_copy'), false);
});

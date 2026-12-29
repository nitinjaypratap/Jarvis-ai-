import assert from 'node:assert/strict';
import test from 'node:test';
import type { JarvisContact } from '../types/jarvis';
import {
  BUILTIN_MULTI_APP_PRESETS,
  createMultiAppPreset,
  deleteMultiAppPreset,
  executeMultiAppWorkflow,
  loadMultiAppPresets,
  parseMultiAppWorkflow,
  resetBuiltInMultiAppPresets,
  updateMultiAppPreset,
} from './multiAppWorkflow';
import { createWhatsAppPendingQueue, type WaStorageLike } from './whatsappAutomation';

function createMemoryStorage(): WaStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

const SAMPLE_CONTACTS: JarvisContact[] = [
  {
    id: 'c_maa',
    name: 'Mom (Maa)',
    phone: '+919811112222',
    label: 'Family',
    whatsappAvailable: true,
    favorite: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c_rohit_1',
    name: 'Rohit Sharma',
    phone: '+919822223333',
    label: 'College',
    whatsappAvailable: true,
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c_rohit_2',
    name: 'Rohit Verma',
    phone: '+919833334444',
    label: 'Work',
    whatsappAvailable: true,
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

test('parseMultiAppWorkflow splits Hinglish/English compound commands cleanly in order and preserves single-app fast paths', () => {
  // Single-app commands stay null
  assert.equal(parseMultiAppWorkflow('YouTube pe lo-fi chalao', SAMPLE_CONTACTS), null);
  assert.equal(parseMultiAppWorkflow('Wi-Fi on karo', SAMPLE_CONTACTS), null);
  assert.equal(parseMultiAppWorkflow('Maa ko bhejo main pahunch gaya', SAMPLE_CONTACTS), null);

  const p1 = parseMultiAppWorkflow('DND on karo aur YouTube pe lo-fi chalao', SAMPLE_CONTACTS);
  assert.ok(p1);
  assert.equal(p1.steps.length, 2);
  assert.equal(p1.steps[0].domain, 'settings');
  assert.equal(p1.steps[0].action, 'settings.dnd');
  assert.equal(p1.steps[1].domain, 'youtube');
  assert.equal(p1.steps[1].action, 'youtube.autoplay');

  const p2 = parseMultiAppWorkflow('Bluetooth kholo phir Arijit Singh chalao', SAMPLE_CONTACTS);
  assert.ok(p2);
  assert.equal(p2.steps.length, 2);
  assert.equal(p2.steps[0].domain, 'settings');
  assert.equal(p2.steps[0].action, 'settings.bluetooth');
  assert.equal(p2.steps[1].domain, 'youtube');
  if (p2.steps[1].domain === 'youtube') {
    assert.equal(p2.steps[1].intent.query, 'Arijit Singh');
  }

  const p3 = parseMultiAppWorkflow(
    'Volume 40% karo aur Maa ko bhejo main pahunch gaya',
    SAMPLE_CONTACTS,
  );
  assert.ok(p3);
  assert.equal(p3.steps.length, 2);
  assert.equal(p3.steps[0].domain, 'settings');
  assert.equal(p3.steps[0].action, 'settings.volume');
  if (p3.steps[0].domain === 'settings') {
    assert.equal(p3.steps[0].intent.valuePercent, 40);
  }
  assert.equal(p3.steps[1].domain, 'whatsapp');
  assert.equal(p3.steps[1].action, 'whatsapp.send_message');
  if (p3.steps[1].domain === 'whatsapp') {
    assert.equal(p3.steps[1].contactQuery, 'Maa');
    assert.equal(p3.steps[1].messageBody, 'main pahunch gaya');
  }

  const p4 = parseMultiAppWorkflow('Focus mode lagao', SAMPLE_CONTACTS, [], BUILTIN_MULTI_APP_PRESETS);
  assert.ok(p4);
  assert.equal(p4.presetId, 'preset-focus-mode');
  assert.equal(p4.steps.length, 3);
  assert.equal(p4.steps[0].domain, 'settings');
  assert.equal(p4.steps[2].domain, 'youtube');
});

test('executeMultiAppWorkflow pauses cleanly on NEEDS_DISAMBIGUATION and resumes through 3s Undo Queue', () => {
  const plan = parseMultiAppWorkflow(
    'Volume 40% karo aur Rohit ko bhejo main late ho jaunga',
    SAMPLE_CONTACTS,
  )!;
  assert.ok(plan);

  let dispatchedCount = 0;
  const fakeQueue = createWhatsAppPendingQueue({
    undoWindowMs: 3000,
    setTimeoutFn: () => 1 as unknown,
    clearTimeoutFn: () => undefined,
    dispatch: () => {
      dispatchedCount += 1;
      return {
        ok: true,
        status: 'pending_user_send',
        message: 'Opened WhatsApp draft.',
        autoSent: false,
      };
    },
  });

  const pausedResult = executeMultiAppWorkflow(plan, {
    contacts: SAMPLE_CONTACTS,
    whatsappQueue: fakeQueue,
    settingsDeps: {
      isNativeAvailable: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: true,
          status: 'OK',
          action: 'volume',
          target: 'volume',
          mode: 'applied',
          message: 'Media volume updated to 40%.',
          fallbackNeeded: false,
          valuePercent: 40,
        }),
    },
  });

  assert.equal(pausedResult.paused, true);
  assert.equal(pausedResult.completed, false);
  assert.equal(pausedResult.gate?.type, 'NEEDS_DISAMBIGUATION');
  assert.equal(pausedResult.stepSummaries[0].statusLabel, 'Applied');
  assert.equal(pausedResult.stepSummaries[1].statusLabel, 'Needs Disambiguation');
  assert.equal(pausedResult.stepSummaries[1].disambiguationCandidates?.length, 2);
  assert.equal(dispatchedCount, 0);

  // Resume with exact chosen Rohit -> enters 3s PENDING_QUEUE cleanly
  const resumed = executeMultiAppWorkflow(plan, {
    contacts: SAMPLE_CONTACTS,
    whatsappQueue: fakeQueue,
    startFromIndex: 1,
    priorSummaries: [pausedResult.stepSummaries[0]],
    disambiguationChoice: {
      stepIndex: 1,
      candidate: {
        id: 'c_rohit_2',
        name: 'Rohit Verma',
        phone: '+919833334444',
        source: 'contact',
      },
    },
  });

  assert.equal(resumed.paused, true);
  assert.equal(resumed.gate?.type, 'PENDING_QUEUE');
  assert.equal(resumed.stepSummaries[1].statusLabel, 'Queued');
  assert.equal(resumed.stepSummaries[1].pendingQueueItem?.recipientName, 'Rohit Verma');
  assert.equal(dispatchedCount, 0);

  // Cancel within 3s undo window prevents native dispatch
  const cancelled = fakeQueue.cancelPending(resumed.gate!.type === 'PENDING_QUEUE' ? resumed.gate.queueItem.queueId : '');
  assert.equal(cancelled, true);
  assert.equal(dispatchedCount, 0);
  fakeQueue.dispose();
});

test('executeMultiAppWorkflow continues safe steps and produces honest mixed-status summaries', () => {
  const plan = parseMultiAppWorkflow(
    'Bluetooth kholo phir Arijit Singh chalao',
    SAMPLE_CONTACTS,
  )!;
  assert.ok(plan);

  const result = executeMultiAppWorkflow(plan, {
    settingsDeps: {
      isNativeAvailable: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: true,
          status: 'OK',
          action: 'bluetooth',
          target: 'bluetooth',
          mode: 'panel_opened',
          message: 'Opened Bluetooth Settings.',
          fallbackNeeded: false,
        }),
    },
    youtubeDeps: {
      isNativeAvailable: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: true,
          status: 'OK',
          action: 'autoplay',
          mode: 'search_fallback',
          message: 'Opened YouTube search results for "Arijit Singh".',
          fallbackNeeded: false,
        }),
    },
  });

  assert.equal(result.completed, true);
  assert.equal(result.paused, false);
  assert.equal(result.stepSummaries.length, 2);
  assert.equal(result.stepSummaries[0].statusLabel, 'Panel Opened');
  assert.equal(result.stepSummaries[1].statusLabel, 'Fallback to Search');
  assert.match(result.summaryText, /Panel Opened/);
  assert.match(result.summaryText, /Fallback to Search/);
});

test('Multi-app presets support starter load plus create, edit, delete, and reset persistence', () => {
  const storage = createMemoryStorage();
  const initial = loadMultiAppPresets(storage);
  assert.equal(initial.length, 3);
  assert.deepEqual(
    initial.map((p) => p.title),
    ['Focus Mode', 'Drive / Travel Mode', 'Quick AR Share'],
  );

  const { presets: withCreated, created } = createMultiAppPreset(
    initial,
    {
      title: 'Gym Pump',
      triggerPhrases: ['gym mode lagao'],
      stepsSpec: [
        { domain: 'settings', commandText: 'Bluetooth settings kholo', label: 'Bluetooth Panel' },
        { domain: 'youtube', commandText: 'YouTube pe workout mix chalao', label: 'Workout Mix' },
      ],
    },
    storage,
  );
  assert.equal(withCreated.length, 4);
  assert.equal(loadMultiAppPresets(storage)[0].id, created.id);

  // Trigger phrase matches custom saved preset cleanly
  const matchedPlan = parseMultiAppWorkflow('gym mode lagao', SAMPLE_CONTACTS, [], withCreated);
  assert.ok(matchedPlan);
  assert.equal(matchedPlan.presetId, created.id);
  assert.equal(matchedPlan.steps.length, 2);

  // Edit preset
  const edited = updateMultiAppPreset(
    withCreated,
    created.id,
    { title: 'Evening Gym Pump' },
    storage,
  );
  assert.equal(edited.find((p) => p.id === created.id)?.title, 'Evening Gym Pump');

  // Delete preset and verify reset preserves custom or restores built-ins cleanly
  const afterDelete = deleteMultiAppPreset(edited, 'preset-drive-travel-mode', storage);
  assert.equal(afterDelete.some((p) => p.id === 'preset-drive-travel-mode'), false);
  const afterReset = resetBuiltInMultiAppPresets(storage);
  assert.equal(afterReset.some((p) => p.id === 'preset-drive-travel-mode'), true);
  assert.equal(afterReset.some((p) => p.id === created.id), true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContextWindowHistory,
  buildModelSelectorOptions,
  createEmptyAiSession,
  deleteAiSession,
  detectCodeLanguageMeta,
  findDeepestAiLeaf,
  getActiveAiBranchThread,
  getAiSiblingBranchInfo,
  renameAiSession,
  resolveLocalSwitchTarget,
  searchAiSessions,
} from './jarvisAiChat';
import type { PersonalAiMessage } from '../types/ai';

test('session CRUD supports create, rename, search, and delete', () => {
  const s1 = createEmptyAiSession(false);
  s1.title = 'React Hooks Help';
  s1.messages.push({
    id: 'm1',
    parentId: null,
    role: 'user',
    content: 'Explain useMemo cleanly',
    createdAt: '2026-12-17T00:00:00Z',
  });

  const s2 = createEmptyAiSession(false);
  s2.title = 'Study Plan';

  const renamed = renameAiSession([s1, s2], s2.id, 'Physics Finals Plan');
  assert.equal(renamed[1].title, 'Physics Finals Plan');

  assert.equal(searchAiSessions(renamed, 'useMemo').length, 1);
  assert.equal(searchAiSessions(renamed, 'physics').length, 1);

  const afterDelete = deleteAiSession(renamed, s1.id);
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].id, s2.id);
});

test('branch traversal reconstructs active thread and siblings', () => {
  const messages: PersonalAiMessage[] = [
    { id: 'u1', parentId: null, role: 'user', content: 'Hi', createdAt: '2026-12-17T00:00:00Z' },
    { id: 'a1', parentId: 'u1', role: 'assistant', content: 'Hello v1', createdAt: '2026-12-17T00:00:01Z' },
    { id: 'a2', parentId: 'u1', role: 'assistant', content: 'Hello v2', createdAt: '2026-12-17T00:00:02Z' },
  ];
  const thread = getActiveAiBranchThread(messages, 'a2');
  assert.deepEqual(thread.map((m) => m.id), ['u1', 'a2']);
  assert.equal(getAiSiblingBranchInfo(messages, 'a2').total, 2);
  assert.equal(findDeepestAiLeaf(messages, 'u1'), 'a2');
});

test('buildContextWindowHistory compacts older messages into summaryContext', () => {
  const messages: PersonalAiMessage[] = Array.from({ length: 14 }, (_, idx) => ({
    id: `m-${idx}`,
    parentId: idx === 0 ? null : `m-${idx - 1}`,
    role: idx % 2 === 0 ? ('user' as const) : ('assistant' as const),
    content: `Turn number ${idx} content for context compression`,
    createdAt: '2026-12-17T00:00:00Z',
    status: 'completed' as const,
  }));

  const { history, compactedSummary } = buildContextWindowHistory(messages, '', 6, 10_000);
  assert.equal(history.length, 6);
  assert.match(compactedSummary, /Earlier in chat/i);
  assert.match(compactedSummary, /Turn number 0/i);
});

test('detectCodeLanguageMeta resolves all supported programming languages', () => {
  assert.equal(detectCodeLanguageMeta('py').extension, 'py');
  assert.equal(detectCodeLanguageMeta('javascript').extension, 'js');
  assert.equal(detectCodeLanguageMeta('tsx').extension, 'ts');
  assert.equal(detectCodeLanguageMeta('html').extension, 'html');
  assert.equal(detectCodeLanguageMeta('css').extension, 'css');
  assert.equal(detectCodeLanguageMeta('java').extension, 'java');
  assert.equal(detectCodeLanguageMeta('kotlin').extension, 'kt');
  assert.equal(detectCodeLanguageMeta('c++').extension, 'cpp');
  assert.equal(detectCodeLanguageMeta('sql').extension, 'sql');
});

test('buildModelSelectorOptions includes Gemini Free Tier and shows Ollama/LM Studio ONLY when connected', () => {
  const baseline = buildModelSelectorOptions(null);
  assert.ok(baseline.some((o) => o.providerId === 'gemini' && o.modelId === 'gemini-4-hydrogen'));
  assert.equal(
    baseline.some((o) => o.providerId === 'ollama' || o.providerId === 'lmstudio' || o.providerId === 'custom'),
    false,
  );
  assert.equal(resolveLocalSwitchTarget(null), null);

  const disconnectedLocal = buildModelSelectorOptions({
    ok: true,
    zeroBudgetOnly: true,
    gemini: {
      configured: true,
      discoveredLive: true,
      models: [
        {
          id: 'gemini-4-hydrogen',
          displayName: 'Gemini 4 Hydrogen',
          providerId: 'gemini',
          isFreeTier: true,
          supportsVision: true,
          supportsCode: true,
        },
      ],
    },
    local: {
      ollamaReachable: false,
      lmStudioReachable: false,
      localAiReachable: false,
      defaultLocalModel: 'llama3',
      models: [],
    },
  });
  assert.equal(disconnectedLocal.length, 1);
  assert.equal(disconnectedLocal[0].providerId, 'gemini');
  assert.equal(resolveLocalSwitchTarget({
    ok: true,
    zeroBudgetOnly: true,
    gemini: { configured: true, discoveredLive: true, models: [] },
    local: { ollamaReachable: false, lmStudioReachable: false, localAiReachable: false, models: [] },
  }), null);

  const connectedLocalDiscovery = {
    ok: true,
    zeroBudgetOnly: true,
    gemini: {
      configured: true,
      discoveredLive: true,
      models: [
        {
          id: 'gemini-4-hydrogen',
          displayName: 'Gemini 4 Hydrogen',
          providerId: 'gemini' as const,
          isFreeTier: true,
          supportsVision: true,
          supportsCode: true,
        },
      ],
    },
    local: {
      ollamaReachable: true,
      lmStudioReachable: false,
      localAiReachable: false,
      defaultLocalModel: 'llama3',
      models: [
        {
          id: 'llama3:latest',
          displayName: 'llama3:latest',
          providerId: 'ollama' as const,
          isFreeTier: true,
          supportsVision: false,
          supportsCode: true,
        },
      ],
    },
  };
  const connectedOptions = buildModelSelectorOptions(connectedLocalDiscovery);
  assert.ok(connectedOptions.some((o) => o.providerId === 'gemini' && o.modelId === 'gemini-4-hydrogen'));
  const ollamaOpt = connectedOptions.find((o) => o.providerId === 'ollama' && o.modelId === 'llama3:latest');
  assert.ok(ollamaOpt);
  assert.match(ollamaOpt.label, /Requires PC server — not for phone/);
  assert.ok(baseline.some((o) => o.modelId === 'gemini-helium'));
  assert.ok(baseline.some((o) => o.modelId === 'gemini-2.5-flash'));
  assert.ok(baseline.some((o) => o.modelId === 'gemini-2.5-flash-lite'));
  assert.ok(baseline.some((o) => o.modelId === 'gemini-flash-latest'));
  assert.equal(connectedOptions.some((o) => o.providerId === 'lmstudio'), false);
  assert.deepEqual(resolveLocalSwitchTarget(connectedLocalDiscovery), {
    providerId: 'ollama',
    modelId: 'llama3:latest',
  });
});

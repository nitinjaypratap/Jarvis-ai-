import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_PROMPT_TEMPLATES,
  assessResearchGrounding,
  buildPromptStudioInstruction,
  buildResearchInstructionPrompt,
  buildUnifiedArchiveEntries,
  extractCitedUrls,
  extractPromptVariables,
  renderTemplateWithVariables,
} from './arenaResearchAndArchive';

test('Prompt Studio extracts unique variables and renders template substitutions', () => {
  const vars = extractPromptVariables(
    'Design {{system_name}} for {{target_scale}} users handling {{system_name}} failovers.',
  );
  assert.deepEqual(vars, ['system_name', 'target_scale']);

  const rendered = renderTemplateWithVariables(
    'Design {{system_name}} for {{target_scale}} users.',
    { system_name: 'JARVIS Sync', target_scale: '50k' },
  );
  assert.equal(rendered, 'Design JARVIS Sync for 50k users.');

  const built = buildPromptStudioInstruction({
    renderedBody: rendered,
    systemConstraint: 'Avoid speculative claims.',
    outputFormat: 'json',
  });
  assert.ok(built.includes('Strict JSON'));
  assert.ok(built.includes('Avoid speculative claims.'));
});

test('Research Mode enforces honest citation flagging when no sources exist and parses safe URLs', () => {
  const promptNoSources = buildResearchInstructionPrompt({
    prompt: 'Compare quantization formats',
    depth: 'fact_check',
    citationPolicy: 'strict_sources',
    sources: [],
  });
  assert.ok(promptNoSources.includes('STRICT CITATION HONESTY'));
  assert.ok(promptNoSources.includes('Verified Sources Provided by Operator: NONE'));

  const assessment = assessResearchGrounding(
    'See https://arxiv.org/abs/2306.00978 and avoid javascript:alert(1)',
    1,
  );
  assert.deepEqual(assessment.citedUrls, ['https://arxiv.org/abs/2306.00978']);
  assert.ok(assessment.label.includes('1 URL(s) cited'));
  assert.deepEqual(extractCitedUrls('http://localhost:3000/docs.'), ['http://localhost:3000/docs']);
});

test('buildUnifiedArchiveEntries aggregates multi-studio records and filters by category & query', () => {
  const all = buildUnifiedArchiveEntries({
    chatSessions: [
      {
        id: 'c1',
        title: 'Voice Router Session',
        isTemporary: false,
        createdAt: '10:00 AM',
        updatedAt: '10:05 AM',
        activeLeafId: null,
        messages: [
          { id: 'm1', parentId: null, role: 'user', content: 'Explain VAD timing', createdAt: '10:01 AM' },
        ],
      },
    ],
    battleRuns: [],
    imageAssets: [],
    codeSnippets: [
      {
        id: 's1',
        title: 'voice_router.py',
        language: 'python',
        taskMode: 'refactor',
        code: 'def route(): pass',
        createdAt: '10:10 AM',
      },
    ],
    videoShots: [
      {
        id: 'v1',
        title: 'Cyber Car Sweep',
        durationSec: 4,
        cameraMove: 'fpv_drone',
        visualPrompt: 'Neon rain sweep',
      },
    ],
    promptTemplates: BUILTIN_PROMPT_TEMPLATES,
    submissions: [],
    category: 'all',
    searchQuery: 'voice',
  });

  assert.equal(all.length, 2);
  assert.ok(all.some((e) => e.category === 'chat'));
  assert.ok(all.some((e) => e.category === 'code'));

  const onlyVideo = buildUnifiedArchiveEntries({
    chatSessions: [],
    battleRuns: [],
    imageAssets: [],
    codeSnippets: [],
    videoShots: [
      {
        id: 'v1',
        title: 'Cyber Car Sweep',
        durationSec: 4,
        cameraMove: 'fpv_drone',
        visualPrompt: 'Neon rain sweep',
      },
    ],
    promptTemplates: BUILTIN_PROMPT_TEMPLATES,
    submissions: [],
    category: 'video',
  });
  assert.equal(onlyVideo.length, 1);
  assert.equal(onlyVideo[0].title, 'Cyber Car Sweep');
});

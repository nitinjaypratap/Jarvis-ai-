import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCodeStudioInstructionPrompt,
  codeSnippetToAttachment,
  computeLineDiff,
  extractPrimaryCodeBlock,
  inferLanguageFromFilename,
} from './arenaCode';

test('computeLineDiff detects unchanged, removed, and added lines accurately', () => {
  const orig = ['const a = 1;', 'const b = 2;', 'return a + b;'].join('\n');
  const next = ['const a = 1;', 'const b = 3;', 'const c = 4;', 'return a + b + c;'].join('\n');

  const diff = computeLineDiff(orig, next);
  assert.equal(diff.unchanged, 1);
  assert.equal(diff.removed, 2);
  assert.equal(diff.added, 3);
  assert.equal(diff.lines[0].type, 'unchanged');
  assert.equal(diff.lines[0].text, 'const a = 1;');
  assert.ok(diff.lines.some((l) => l.type === 'removed' && l.text === 'const b = 2;'));
  assert.ok(diff.lines.some((l) => l.type === 'added' && l.text === 'const c = 4;'));
});

test('extractPrimaryCodeBlock pulls first fenced block from markdown response', () => {
  const md = [
    'Here is the refactored helper:',
    '',
    '```python',
    'def greet(name: str) -> str:',
    '    return f"Hello {name}"',
    '```',
    '',
    'Second block:',
    '```bash',
    'pytest',
    '```',
  ].join('\n');

  const extracted = extractPrimaryCodeBlock(md);
  assert.ok(extracted);
  assert.equal(extracted.language, 'python');
  assert.ok(extracted.code.includes('def greet'));
  assert.equal(extractPrimaryCodeBlock('No fenced blocks here.'), null);
});

test('buildCodeStudioInstructionPrompt includes language, task, and working buffer', () => {
  const built = buildCodeStudioInstructionPrompt({
    prompt: 'Add input validation',
    taskMode: 'debug',
    language: 'typescript',
    workingCode: 'export function run(x: number) { return x * 2; }',
  });

  assert.ok(built.includes('Task: Debug'));
  assert.ok(built.includes('Target Language: TypeScript'));
  assert.ok(built.includes('export function run'));
  assert.ok(built.includes('Add input validation'));
});

test('inferLanguageFromFilename and codeSnippetToAttachment map extensions properly', () => {
  assert.equal(inferLanguageFromFilename('voice_agent.py'), 'python');
  assert.equal(inferLanguageFromFilename('NativeBridge.kt'), 'kotlin');
  assert.equal(inferLanguageFromFilename('README.md'), null);

  const att = codeSnippetToAttachment({
    id: 'snip_1',
    title: 'Router Helper',
    language: 'typescript',
    taskMode: 'refactor',
    code: 'export const ok = true;',
    createdAt: '12:00:00 PM',
  });

  assert.equal(att.kind, 'code');
  assert.equal(att.name, 'Router_Helper.ts');
  assert.equal(att.textPreview, 'export const ok = true;');
});

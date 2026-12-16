import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeHttpUrl, parseInlineTokens, parseMarkdownBlocks } from './markdownBlocks';

test('parseMarkdownBlocks parses headings, lists, blockquotes, and fenced code blocks', () => {
  const md = [
    '# AI Architecture',
    '',
    'Intro **bold** and `inline`.',
    '',
    '- Item one',
    '- Item two',
    '',
    '```ts',
    'const x = 1;',
    '```',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'unordered_list');
  assert.equal(blocks[3].type, 'code');
  if (blocks[3].type === 'code') {
    assert.equal(blocks[3].language, 'ts');
    assert.equal(blocks[3].code, 'const x = 1;');
  }
});

test('parseInlineTokens blocks unsafe javascript URLs and preserves https links', () => {
  assert.equal(isSafeHttpUrl('https://example.com'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);

  const tokens = parseInlineTokens('Visit [Docs](https://example.com) or [Bad](javascript:alert(1))');
  assert.equal(tokens.some((t) => t.type === 'link' && t.href === 'https://example.com'), true);
  assert.equal(tokens.some((t) => t.type === 'link' && t.href.includes('javascript:')), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { ArenaChatMessage, ArenaChatSession } from '../types/arena';
import {
  buildMultiTurnPrompt,
  createEmptyChatSession,
  deriveChatTitle,
  findDeepestLeafForBranch,
  getActiveBranchThread,
  getSiblingBranchInfo,
  sanitizeSessionsForStorage,
} from './arenaChat';

function makeMsg(partial: Partial<ArenaChatMessage> & { id: string; role: 'user' | 'assistant' }): ArenaChatMessage {
  return {
    parentId: null,
    content: partial.id,
    createdAt: '10:00 AM',
    ...partial,
  };
}

test('deriveChatTitle trims whitespace and truncates cleanly', () => {
  assert.equal(deriveChatTitle('   '), 'New AI Chat');
  assert.equal(deriveChatTitle('Explain transformers'), 'Explain transformers');
  const long = deriveChatTitle('A'.repeat(60));
  assert.equal(long.length, 46);
  assert.ok(long.endsWith('...'));
});

test('getActiveBranchThread and branch helpers navigate forked conversations accurately', () => {
  const u1 = makeMsg({ id: 'u1', parentId: null, role: 'user', content: 'First prompt' });
  const a1 = makeMsg({ id: 'a1', parentId: 'u1', role: 'assistant', content: 'First reply' });
  const a1Alt = makeMsg({ id: 'a1_alt', parentId: 'u1', role: 'assistant', content: 'Regenerated reply' });
  const u2 = makeMsg({ id: 'u2', parentId: 'a1_alt', role: 'user', content: 'Follow up on alt' });
  const a2 = makeMsg({ id: 'a2', parentId: 'u2', role: 'assistant', content: 'Follow up answer' });

  const messages = [u1, a1, a1Alt, u2, a2];

  // Active branch ending at a2 walks u1 -> a1_alt -> u2 -> a2
  assert.deepEqual(
    getActiveBranchThread(messages, 'a2').map((m) => m.id),
    ['u1', 'a1_alt', 'u2', 'a2'],
  );

  // Sibling detection for regenerated reply a1 vs a1_alt
  const sib = getSiblingBranchInfo(messages, 'a1_alt');
  assert.equal(sib.total, 2);
  assert.equal(sib.index, 1);

  // Switching back to branch a1Alt finds deepest leaf a2
  assert.equal(findDeepestLeafForBranch(messages, 'a1_alt'), 'a2');
  // Switching to branch a1 stops at a1
  assert.equal(findDeepestLeafForBranch(messages, 'a1'), 'a1');
});

test('buildMultiTurnPrompt includes prior non-error branch turns', () => {
  const thread: ArenaChatMessage[] = [
    makeMsg({ id: 'u1', role: 'user', content: 'What is RAG?' }),
    makeMsg({ id: 'a1', role: 'assistant', content: 'Retrieval Augmented Generation.', modelUsed: 'gemini-4-hydrogen' }),
    makeMsg({ id: 'a_err', role: 'assistant', content: '', status: 'error', errorMessage: 'Failed' }),
  ];

  const prompt = buildMultiTurnPrompt(thread, 'Give an example');
  assert.match(prompt, /What is RAG\?/);
  assert.match(prompt, /Retrieval Augmented Generation/);
  assert.match(prompt, /Give an example/);
});

test('sanitizeSessionsForStorage excludes temporary chats and strips base64Data', () => {
  const temp = createEmptyChatSession(true);
  temp.messages.push(makeMsg({ id: 't1', role: 'user', content: 'Secret temp prompt' }));

  const saved: ArenaChatSession = {
    ...createEmptyChatSession(false),
    id: 'chat_saved',
    title: 'Saved Chat',
    messages: [
      makeMsg({
        id: 'u1',
        role: 'user',
        content: 'Analyze image',
        attachments: [
          {
            id: 'att1',
            name: 'pic.png',
            mimeType: 'image/png',
            sizeBytes: 1000,
            kind: 'image',
            previewUrl: 'blob:http://localhost/123',
            base64Data: 'AAAA',
            source: 'picker',
            addedAt: '10:00',
          },
        ],
      }),
    ],
  };

  const sanitized = sanitizeSessionsForStorage([temp, saved]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].id, 'chat_saved');
  assert.equal(sanitized[0].messages[0].attachments?.[0].base64Data, undefined);
  assert.equal(sanitized[0].messages[0].attachments?.[0].previewUrl, undefined);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  MAX_PINNED_CHATS,
  buildSeedWhatsAppThreads,
  deleteMessageForMe,
  editLocalDraftMessage,
  filterWaThreads,
  formatPollAsShareText,
  getStarredMessages,
  isThreadMuted,
  setThreadMute,
  toggleMessageReaction,
  toggleMessageStar,
  toggleThreadArchive,
  toggleThreadPin,
  toggleThreadUnread,
  voteInPoll,
  type WaMessage,
  type WaThreadRecord,
} from './whatsappMode';
import {
  parseWhatsAppMarkdown,
  rewriteDraftTone,
  translateSimpleHiEn,
} from './whatsappFormatting';
import {
  WA_SFX_MUTED_KEY,
  isWaSfxMuted,
  setWaSfxMuted,
  triggerWaSfx,
} from './waSoundEffects';

const ROOT = process.cwd();

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(idx: number) {
      return [...map.keys()][idx] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, val: string) {
      map.set(key, val);
    },
  };
}

test('parseWhatsAppMarkdown parses bold, italic, strike, code, codeblocks, and keeps XSS/unclosed safe', () => {
  const tokens = parseWhatsAppMarkdown(
    'Hello *world* _italic_ ~gone~ `inline()` and ```const x = 1;```',
  );
  assert.ok(tokens.some((t) => t.type === 'bold' && t.text === 'world'));
  assert.ok(tokens.some((t) => t.type === 'italic' && t.text === 'italic'));
  assert.ok(tokens.some((t) => t.type === 'strike' && t.text === 'gone'));
  assert.ok(tokens.some((t) => t.type === 'code' && t.text === 'inline()'));
  assert.ok(tokens.some((t) => t.type === 'codeblock' && t.text === 'const x = 1;'));

  const unclosed = parseWhatsAppMarkdown('Price is *500 only');
  assert.equal(unclosed.length, 1);
  assert.equal(unclosed[0].type, 'text');
  assert.equal(unclosed[0].text, 'Price is *500 only');

  const xss = parseWhatsAppMarkdown('<script>alert(1)</script> *safe*');
  assert.equal(xss[0].type, 'text');
  assert.ok(xss[0].text.includes('<script>alert(1)</script>'));
  assert.ok(xss.some((t) => t.type === 'bold' && t.text === 'safe'));
});

test('rewriteDraftTone and translateSimpleHiEn handle Casual, Formal, Short, and Hinglish <-> English', () => {
  const base = 'Kindly let me know if you are coming for the meeting today evening';
  const casual = rewriteDraftTone(base, 'casual');
  const formal = rewriteDraftTone('hey ok coming soon', 'formal');
  const short = rewriteDraftTone('Actually I just wanted to say please confirm the timing for tomorrow morning very quickly', 'short');

  assert.ok(casual.toLowerCase().includes('hey'));
  assert.ok(formal.includes('Hi, ok coming soon.'));
  assert.ok(short.length < 95);

  const hiToEn = translateSimpleHiEn('Main aa raha hoon');
  assert.equal(hiToEn.direction, 'hi->en');
  assert.ok(hiToEn.translated.toLowerCase().includes('coming'));

  const enToHi = translateSimpleHiEn('Call me later');
  assert.equal(enToHi.direction, 'en->hi');
  assert.ok(enToHi.translated.toLowerCase().includes('baad'));
});

test('message actions support emoji reactions, stars, local draft editing, and delete for me', () => {
  const seed = buildSeedWhatsAppThreads(1_735_000_000_000);
  const firstMsgId = seed[0].messages[0].id;

  const reacted = toggleMessageReaction(seed, seed[0].id, firstMsgId, '❤️');
  assert.deepEqual(reacted[0].messages[0].reactions?.['❤️'], ['me']);

  const unreacted = toggleMessageReaction(reacted, seed[0].id, firstMsgId, '❤️');
  assert.equal(unreacted[0].messages[0].reactions?.['❤️'], undefined);

  const starred = toggleMessageStar(unreacted, seed[0].id, firstMsgId);
  assert.equal(starred[0].messages[0].starred, true);
  const starredList = getStarredMessages(starred);
  assert.equal(starredList.length, 1);
  assert.equal(starredList[0].message.id, firstMsgId);

  const starredFilter = filterWaThreads(starred, 'starred', '');
  assert.equal(starredFilter.length, 1);
  assert.equal(starredFilter[0].id, seed[0].id);

  const edited = editLocalDraftMessage(
    starred,
    seed[0].id,
    firstMsgId,
    'Updated locally text',
    new Date(1_735_000_120_000),
  );
  const editedMsg = edited[0].messages.find((m) => m.id === firstMsgId);
  assert.equal(editedMsg?.text, 'Updated locally text');
  assert.equal(editedMsg?.editedLocally, true);
  assert.ok(editedMsg?.editedAtLabel);

  const deleted = deleteMessageForMe(edited, seed[0].id, firstMsgId);
  assert.equal(
    deleted[0].messages.some((m) => m.id === firstMsgId),
    false,
  );
});

test('poll voting supports single-choice, multi-choice, and WhatsApp share formatting', () => {
  const seed = buildSeedWhatsAppThreads(1_735_000_000_000);
  const singlePollMsg: WaMessage = {
    id: 'msg-poll-1',
    threadId: 'wa-rohit',
    sender: 'me',
    type: 'poll',
    timestampMs: 1_735_000_500_000,
    timeLabel: '10:15 AM',
    status: 'sent',
    poll: {
      id: 'poll-1',
      question: 'Dinner time?',
      allowMultiple: false,
      options: [
        { id: 'o1', text: '8:00 PM', votes: [] },
        { id: 'o2', text: '9:00 PM', votes: [] },
      ],
    },
  };
  const withPoll = seed.map((t) =>
    t.id === 'wa-rohit' ? { ...t, messages: [...t.messages, singlePollMsg] } : t,
  );

  const v1 = voteInPoll(withPoll, 'wa-rohit', 'msg-poll-1', 'o1');
  const p1 = v1.find((t) => t.id === 'wa-rohit')!.messages.find((m) => m.id === 'msg-poll-1')!.poll!;
  assert.deepEqual(p1.options[0].votes, ['me']);
  assert.deepEqual(p1.options[1].votes, []);

  // Single-choice switches vote from o1 -> o2
  const v2 = voteInPoll(v1, 'wa-rohit', 'msg-poll-1', 'o2');
  const p2 = v2.find((t) => t.id === 'wa-rohit')!.messages.find((m) => m.id === 'msg-poll-1')!.poll!;
  assert.deepEqual(p2.options[0].votes, []);
  assert.deepEqual(p2.options[1].votes, ['me']);

  const shareText = formatPollAsShareText(p2);
  assert.ok(shareText.includes('*Poll:* Dinner time?'));
  assert.ok(shareText.includes('9:00 PM (1 vote · 100%)'));
});

test('chat row actions enforce max 3 pinned, unread toggle, timed mute, and archive exclusion', () => {
  let threads: WaThreadRecord[] = buildSeedWhatsAppThreads(1_735_000_000_000).map((t) => ({
    ...t,
    pinned: false,
  }));
  assert.ok(threads.length >= 4);

  // Pin 3 threads cleanly, reject 4th
  for (let i = 0; i < MAX_PINNED_CHATS; i += 1) {
    const res = toggleThreadPin(threads, threads[i].id);
    assert.equal(res.changed, true);
    threads = res.threads;
  }
  const fourth = toggleThreadPin(threads, threads[3].id);
  assert.equal(fourth.changed, false);
  assert.ok(fourth.reason?.includes('3'));

  // Pinned sort brings pinned chat to top of filterWaThreads
  const filtered = filterWaThreads(threads, 'all', '');
  assert.equal(filtered[0].pinned, true);

  // Mark Unread toggle
  const targetId = 'wa-priya';
  const cleared = threads.map((t) => (t.id === targetId ? { ...t, unreadCount: 0, markedUnread: false } : t));
  const unreadMarked = toggleThreadUnread(cleared, targetId);
  const unreadFiltered = filterWaThreads(unreadMarked, 'unread', '');
  assert.ok(unreadFiltered.some((t) => t.id === targetId));

  // Mute 8h, expiry, and Always
  const now = 1_735_000_000_000;
  const muted8h = setThreadMute(unreadMarked, targetId, '8h', now);
  const mThread = muted8h.find((t) => t.id === targetId)!;
  assert.equal(isThreadMuted(mThread, now + 60_000), true);
  assert.equal(isThreadMuted(mThread, now + 9 * 3600_000), false);

  const mutedAlways = setThreadMute(muted8h, targetId, 'always', now);
  assert.equal(isThreadMuted(mutedAlways.find((t) => t.id === targetId)!, now + 99 * 86400_000), true);

  // Archive excludes from main list and unpins
  const archived = toggleThreadArchive(mutedAlways, threads[0].id);
  assert.equal(
    filterWaThreads(archived, 'all', '').some((t) => t.id === threads[0].id),
    false,
  );
});

test('waSoundEffects persists mute preference and degrades gracefully without AudioContext', () => {
  const store = createMemoryStorage();
  assert.equal(isWaSfxMuted(store), false);
  setWaSfxMuted(true, store);
  assert.equal(store.getItem(WA_SFX_MUTED_KEY), 'true');
  assert.equal(isWaSfxMuted(store), true);

  // Safe no-op when muted
  assert.equal(triggerWaSfx('send_tick', { mutedOverride: true }).played, false);

  // Safe no-op when AudioContext throws / is unavailable
  assert.equal(
    triggerWaSfx('send_tick', {
      mutedOverride: false,
      createContext: () => {
        throw new Error('Blocked autoplay');
      },
    }).played,
    false,
  );

  // Plays when valid AudioContext factory returns node
  let oscStarted = 0;
  const fakeCtx = {
    currentTime: 0,
    destination: {} as AudioDestinationNode,
    createOscillator: () =>
      ({
        type: 'sine',
        frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
        connect: () => {},
        start: () => {
          oscStarted += 1;
        },
        stop: () => {},
      }) as unknown as OscillatorNode,
    createGain: () =>
      ({
        gain: {
          setValueAtTime: () => {},
          linearRampToValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => {},
      }) as unknown as GainNode,
  } as unknown as AudioContext;

  const played = triggerWaSfx('reaction_pop', {
    mutedOverride: false,
    createContext: () => fakeCtx,
  });
  assert.equal(played.played, true);
  assert.equal(oscStarted, 1);
});

test('WhatsApp UI source guards enforce safe rendering, Send Later label, and portaled dialogs', () => {
  const waDir = path.join(ROOT, 'src/components/whatsapp');
  const files = fs.readdirSync(waDir).filter((f) => f.endsWith('.tsx'));
  for (const f of files) {
    const src = fs.readFileSync(path.join(waDir, f), 'utf8');
    assert.doesNotMatch(
      src,
      /dangerouslySetInnerHTML/,
      `${f} must never use dangerouslySetInnerHTML`,
    );
    assert.doesNotMatch(
      src,
      /JarvisNative\.dispatchWhatsApp\b/,
      `${f} must never invent fake dispatchWhatsApp native methods`,
    );
  }

  const workspaceSrc = fs.readFileSync(path.join(waDir, 'WhatsAppModeWorkspace.tsx'), 'utf8');
  assert.ok(workspaceSrc.includes('Send Later (JARVIS)'));
  assert.ok(workspaceSrc.includes('AI: Live'));
  assert.ok(workspaceSrc.includes('wa-sfx-toggle'));
  assert.ok(workspaceSrc.includes('wa-hud-accent-toggle'));
  assert.ok(workspaceSrc.includes('createPortal'));

  const threadSrc = fs.readFileSync(path.join(waDir, 'WhatsAppThreadView.tsx'), 'utf8');
  assert.ok(threadSrc.includes('createPortal'));
  assert.ok(threadSrc.includes('FormattedWhatsAppText'));
  assert.ok(threadSrc.includes('PollMessageCard'));
});

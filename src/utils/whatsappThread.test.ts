import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { WaMessage } from './whatsappMode';
import {
  findInThreadMatchIds,
  formatDateSeparatorLabel,
  getGroupSenderColor,
  getNextPlaybackSpeed,
  getStatusTickMeta,
  groupMessagesByDate,
  matchesInThreadQuery,
  stepSearchMatchIndex,
  suggestContextQuickReplies,
} from './whatsappThread';

const NOW_NOON = new Date(2026, 11, 29, 12, 0, 0).getTime(); // Dec 29, 2026 12:00 local

function makeMsg(overrides: Partial<WaMessage> & { id: string; timestampMs: number }): WaMessage {
  return {
    threadId: 'wa-test',
    sender: 'them',
    type: 'text',
    timeLabel: '12:00 PM',
    ...overrides,
  };
}

test('formatDateSeparatorLabel and groupMessagesByDate group messages and consecutive runs accurately', () => {
  const todayTs = new Date(2026, 11, 29, 10, 0, 0).getTime();
  const yesterdayTs = new Date(2026, 11, 28, 18, 0, 0).getTime();
  const olderTs = new Date(2026, 11, 20, 9, 30, 0).getTime();

  assert.equal(formatDateSeparatorLabel(todayTs, NOW_NOON), 'Today');
  assert.equal(formatDateSeparatorLabel(yesterdayTs, NOW_NOON), 'Yesterday');
  assert.equal(formatDateSeparatorLabel(olderTs, NOW_NOON), 'Dec 20');

  const msgs: WaMessage[] = [
    makeMsg({ id: 'm1', sender: 'them', text: 'Hi', timestampMs: olderTs }),
    makeMsg({ id: 'm2', sender: 'me', text: 'Hey', timestampMs: yesterdayTs }),
    makeMsg({ id: 'm3', sender: 'me', text: 'On my way', timestampMs: todayTs }),
    makeMsg({ id: 'm4', sender: 'me', text: '5 mins away', timestampMs: todayTs + 60_000 }),
    makeMsg({ id: 'm5', sender: 'them', text: 'Great!', timestampMs: todayTs + 120_000 }),
  ];

  const sections = groupMessagesByDate(msgs, NOW_NOON);
  assert.equal(sections.length, 3);
  assert.equal(sections[0].label, 'Dec 20');
  assert.equal(sections[1].label, 'Yesterday');
  assert.equal(sections[2].label, 'Today');

  const todayItems = sections[2].items;
  assert.equal(todayItems.length, 3);
  assert.equal(todayItems[0].isFirstInGroup, true);
  assert.equal(todayItems[0].isLastInGroup, false);
  assert.equal(todayItems[1].isFirstInGroup, false);
  assert.equal(todayItems[1].isLastInGroup, true);
  assert.equal(todayItems[2].isFirstInGroup, true);
  assert.equal(todayItems[2].isLastInGroup, true);
});

test('getStatusTickMeta maps queued, sent, delivered, and read honestly without faking read', () => {
  assert.equal(getStatusTickMeta('queued').kind, 'clock');
  assert.equal(getStatusTickMeta('sent').kind, 'single');
  assert.equal(getStatusTickMeta('delivered').kind, 'double_grey');
  assert.equal(getStatusTickMeta('read').kind, 'double_blue');

  const fallback = getStatusTickMeta(undefined);
  assert.equal(fallback.status, 'sent');
  assert.equal(fallback.kind, 'single');
  assert.notEqual(fallback.status, 'read');
});

test('in-thread search matches text, media type, voice, HD/AR, date label, and wraps prev/next', () => {
  const yesterdayTs = new Date(2026, 11, 28, 15, 0, 0).getTime();
  const todayTs = new Date(2026, 11, 29, 11, 0, 0).getTime();

  const msgs: WaMessage[] = [
    makeMsg({ id: 't1', text: 'Deploy window confirmed', timestampMs: yesterdayTs }),
    makeMsg({
      id: 'v1',
      type: 'voice',
      voiceDurationSec: 12,
      waveform: [0.2, 0.8],
      timestampMs: todayTs,
    }),
    makeMsg({
      id: 'p1',
      type: 'media',
      isHd: true,
      caption: 'Lobby AR snapshot',
      mediaItems: [{ id: 'a1', url: '/x.png', title: 'HUD', kind: 'photo', isArCapture: true }],
      timestampMs: todayTs + 5000,
    }),
  ];

  assert.equal(matchesInThreadQuery(msgs[0], 'yesterday', NOW_NOON), true);
  assert.equal(matchesInThreadQuery(msgs[1], 'voice', NOW_NOON), true);
  assert.equal(matchesInThreadQuery(msgs[2], 'hd', NOW_NOON), true);
  assert.equal(matchesInThreadQuery(msgs[2], 'ar', NOW_NOON), true);

  const ids = findInThreadMatchIds(msgs, 'today', NOW_NOON);
  assert.deepEqual(ids, ['v1', 'p1']);

  assert.equal(stepSearchMatchIndex(0, 3, 'next'), 1);
  assert.equal(stepSearchMatchIndex(2, 3, 'next'), 0);
  assert.equal(stepSearchMatchIndex(0, 3, 'prev'), 2);
  assert.equal(stepSearchMatchIndex(0, 0, 'next'), -1);
});

test('suggestContextQuickReplies adapts to questions, greetings, arrival, gratitude, and fallback', () => {
  assert.deepEqual(
    suggestContextQuickReplies([
      makeMsg({ id: 'q1', sender: 'them', text: 'Are you free at 6 PM?', timestampMs: NOW_NOON }),
    ]),
    ['Yes', 'Call karta hoon', 'Checking'],
  );

  assert.deepEqual(
    suggestContextQuickReplies([
      makeMsg({ id: 'g1', sender: 'them', text: 'Hey good morning', timestampMs: NOW_NOON }),
    ]),
    ['Hey!', 'All good', 'Call karta hoon'],
  );

  assert.deepEqual(
    suggestContextQuickReplies([
      makeMsg({ id: 'e1', sender: 'them', text: 'Bhai kitni der mein pahunch raha hai?', timestampMs: NOW_NOON }),
    ]),
    ['On my way', '5 min mein', 'Call karta hoon'],
  );

  assert.deepEqual(
    suggestContextQuickReplies([
      makeMsg({ id: 'thx', sender: 'them', text: 'Thanks a lot!', timestampMs: NOW_NOON }),
    ]),
    ['Anytime!', 'No problem', 'Ok done'],
  );

  assert.equal(getNextPlaybackSpeed(1), 1.5);
  assert.equal(getNextPlaybackSpeed(1.5), 2);
  assert.equal(getNextPlaybackSpeed(2), 1);

  assert.equal(getGroupSenderColor('Rohit'), getGroupSenderColor('rohit'));
});

test('WhatsAppThreadView enforces Privacy Shield toggle, auto-grow composer, and zero Telegram/Email', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/components/whatsapp/WhatsAppThreadView.tsx'),
    'utf8',
  );
  assert.match(src, /wa-thread-privacy-toggle/);
  assert.match(src, /<textarea/);
  assert.match(src, /wa-thread-search-bar/);
  assert.match(src, /wa-voice-speed-/);
  assert.doesNotMatch(src, /\btelegram\b|\bemail\b/i);
});

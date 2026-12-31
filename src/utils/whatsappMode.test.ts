import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_WA_MEDIA_GALLERY,
  SMART_QUICK_REPLIES,
  appendMessageAndBumpThread,
  buildSeedWhatsAppThreads,
  ensureThreadForContact,
  filterWaThreads,
  formatDuration,
  generateWaveformBars,
  getInitials,
  loadWaThreads,
  parseJarvisWaCommand,
  resolveDirectRecipientInput,
  WA_THREADS_STORAGE_KEY,
} from './whatsappMode';

const ROOT = process.cwd();

test('parseJarvisWaCommand handles Hinglish and English WhatsApp commands accurately', () => {
  const threads = buildSeedWhatsAppThreads(1_735_000_000_000);

  const sendHi = parseJarvisWaCommand(
    'Rohit ko bhejo main 10 minute mein aa raha hoon',
    threads,
  );
  assert.equal(sendHi.kind, 'SEND_MESSAGE');
  if (sendHi.kind === 'SEND_MESSAGE') {
    assert.equal(sendHi.matchedThreadId, 'wa-rohit');
    assert.equal(sendHi.matchedName, 'Rohit Verma');
    assert.equal(sendHi.messageBody, 'main 10 minute mein aa raha hoon');
  }

  const sendEn = parseJarvisWaCommand(
    'send message to Mom saying reached safely',
    threads,
  );
  assert.equal(sendEn.kind, 'SEND_MESSAGE');
  if (sendEn.kind === 'SEND_MESSAGE') {
    assert.equal(sendEn.matchedThreadId, 'wa-mom');
    assert.equal(sendEn.messageBody, 'reached safely');
  }

  const arCam = parseJarvisWaCommand('AR Camera kholo', threads);
  assert.deepEqual(arCam, { kind: 'OPEN_CAMERA', mode: 'ar', raw: 'AR Camera kholo' });

  const stdCam = parseJarvisWaCommand('camera kholo', threads);
  assert.deepEqual(stdCam, { kind: 'OPEN_CAMERA', mode: 'standard', raw: 'camera kholo' });

  const lastPhoto = parseJarvisWaCommand('Last photo Rohit ko bhejo', threads);
  assert.equal(lastPhoto.kind, 'SEND_LAST_PHOTO');
  if (lastPhoto.kind === 'SEND_LAST_PHOTO') {
    assert.equal(lastPhoto.matchedThreadId, 'wa-rohit');
    assert.equal(lastPhoto.matchedName, 'Rohit Verma');
  }

  const vidCall = parseJarvisWaCommand('Rohit ko video call karo', threads);
  assert.equal(vidCall.kind, 'CALL');
  if (vidCall.kind === 'CALL') {
    assert.equal(vidCall.video, true);
    assert.equal(vidCall.matchedThreadId, 'wa-rohit');
  }

  const voiceCall = parseJarvisWaCommand('call Mom', threads);
  assert.equal(voiceCall.kind, 'CALL');
  if (voiceCall.kind === 'CALL') {
    assert.equal(voiceCall.video, false);
    assert.equal(voiceCall.matchedThreadId, 'wa-mom');
  }

  const openChat = parseJarvisWaCommand('Rahul ki chat kholo', threads);
  assert.equal(openChat.kind, 'OPEN_CHAT');
  if (openChat.kind === 'OPEN_CHAT') {
    assert.equal(openChat.matchedThreadId, 'wa-rahul');
  }

  const unknown = parseJarvisWaCommand('   ', threads);
  assert.equal(unknown.kind, 'UNKNOWN');
});

test('filterWaThreads filters by all, unread, groups, scheduled, and search query', () => {
  const threads = buildSeedWhatsAppThreads(1_735_000_000_000);

  const all = filterWaThreads(threads, 'all', '');
  assert.equal(all.length, threads.length);
  assert.ok(all[0].timestampMs >= all[all.length - 1].timestampMs);

  const unread = filterWaThreads(threads, 'unread', '');
  assert.ok(unread.length >= 2);
  assert.ok(unread.every((t) => t.unreadCount > 0));

  const groups = filterWaThreads(threads, 'groups', '');
  assert.equal(groups.length, 1);
  assert.equal(groups[0].id, 'wa-group-squad');

  const scheduled = filterWaThreads(threads, 'scheduled', '');
  assert.equal(scheduled.length, 0);

  const byName = filterWaThreads(threads, 'all', 'priya');
  assert.ok(byName.some((t) => t.id === 'wa-priya'));

  const byPhone = filterWaThreads(threads, 'all', '9811223344');
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].id, 'wa-mom');
});

test('appendMessageAndBumpThread updates preview, clears unread on outgoing, and moves thread to top', () => {
  const threads = buildSeedWhatsAppThreads(1_735_000_000_000);
  const now = 1_735_000_999_000;
  const next = appendMessageAndBumpThread(threads, 'wa-priya', {
    id: 'msg-test-1',
    threadId: 'wa-priya',
    sender: 'me',
    type: 'text',
    text: 'Test bump to top',
    timestampMs: now,
    timeLabel: '10:05 AM',
    status: 'delivered',
  });

  assert.equal(next[0].id, 'wa-priya');
  assert.equal(next[0].lastMessage, 'Test bump to top');
  assert.equal(next[0].timeLabel, '10:05 AM');
  assert.equal(next[0].unreadCount, 0);
  assert.equal(next[0].lastMessageFromMe, true);
  assert.equal(next[0].lastMessageStatus, 'delivered');

  const withVoice = appendMessageAndBumpThread(next, 'wa-mom', {
    id: 'msg-voice-1',
    threadId: 'wa-mom',
    sender: 'me',
    type: 'voice',
    voiceDurationSec: 14,
    waveform: generateWaveformBars(42),
    timestampMs: now + 5000,
    timeLabel: '10:06 AM',
    status: 'sent',
  });
  assert.equal(withVoice[0].id, 'wa-mom');
  assert.equal(withVoice[0].lastMessage, 'Voice note (0:14)');
  assert.equal(withVoice[0].unreadCount, 0);
});

test('ensureThreadForContact reuses existing conversations without creating contacts as chats', () => {
  const threads = buildSeedWhatsAppThreads(1_735_000_000_000);
  const reused = ensureThreadForContact(threads, 'Rohit Verma', '+919876501234');
  assert.equal(reused.threadId, 'wa-rohit');
  assert.equal(reused.threads.length, threads.length);

  const created = ensureThreadForContact(threads, 'Ananya Rao', '+919900112233');
  assert.equal(created.threads.length, threads.length);
  assert.equal(created.threadId, '');
});

test('loadWaThreads defaults empty and migrates known sample and synthesized recipient records', () => {
  const storage = {
    value: JSON.stringify([
      ...buildSeedWhatsAppThreads(1_735_000_000_000),
      { ...buildSeedWhatsAppThreads(1_735_000_000_000)[0], id: 'wa-1700000000000-a1b2' },
      { ...buildSeedWhatsAppThreads(1_735_000_000_000)[0], id: 'verified-conversation-1' },
    ]),
    getItem(key: string) {
      return key === WA_THREADS_STORAGE_KEY ? this.value : null;
    },
    setItem(key: string, value: string) {
      if (key === WA_THREADS_STORAGE_KEY) this.value = value;
    },
    removeItem() {},
  };
  const migrated = loadWaThreads(undefined, storage);
  assert.deepEqual(migrated.map((thread) => thread.id), ['verified-conversation-1']);
  assert.deepEqual(loadWaThreads(undefined, {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  }), []);
});

test('typed phone, saved contact, or group label never becomes a conversation without a match', () => {
  const contacts = [
    {
      id: 'device-contact-4',
      platformContactId: '4',
      name: 'Asha',
      phone: '+919999000000',
      phones: [
        { number: '+919999000000', label: 'Mobile' },
        { number: '+919999000001', label: 'Work' },
      ],
      whatsappAvailable: false,
      favorite: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  assert.equal(resolveDirectRecipientInput('+919999000000', [], contacts)?.kind, 'phone');
  assert.equal(resolveDirectRecipientInput('Asha', [], contacts)?.kind, 'unsaved_name');
  assert.equal(resolveDirectRecipientInput('Class 9th B boys group', [], contacts)?.kind, 'unsaved_name');
});

test('formatting helpers and required smart quick replies behave deterministically', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(-3), '0:00');
  assert.equal(getInitials('Rohit Verma'), 'RV');
  assert.equal(getInitials('Mom'), 'MO');
  assert.equal(generateWaveformBars(77, 20).length, 20);
  assert.deepEqual(SMART_QUICK_REPLIES, ['On my way', 'Ok done', 'Call karta hoon']);
});

test('WhatsApp-only UI has zero Telegram or Email controls and all media assets exist', () => {
  const waDir = path.join(ROOT, 'src/components/whatsapp');
  const files = fs.readdirSync(waDir).filter((f) => f.endsWith('.tsx'));
  assert.ok(files.length >= 6);

  for (const file of files) {
    const src = fs.readFileSync(path.join(waDir, file), 'utf8');
    // Allow explanatory comment lines mentioning absence of Telegram/Email, forbid UI strings/imports
    const codeOnly = src
      .split(/\r?\n/)
      .filter((line) => !/^\s*(\*|\/\*|\/\/)/.test(line))
      .join('\n');
    assert.doesNotMatch(codeOnly, /\btelegram\b/i, `${file} must not contain Telegram options`);
    assert.doesNotMatch(codeOnly, /\bemail\b/i, `${file} must not contain Email options`);
    assert.doesNotMatch(codeOnly, /\bwindow\.alert\b|\bwindow\.open\b/, `${file} must avoid alert/open`);
  }

  for (const item of DEFAULT_WA_MEDIA_GALLERY) {
    const diskPath = path.join(ROOT, 'public', item.url.replace(/^\//, ''));
    assert.equal(fs.existsSync(diskPath), true, `Missing media asset: ${diskPath}`);
  }
});

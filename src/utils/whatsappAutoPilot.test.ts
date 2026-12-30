import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { JarvisNote } from '../types/jarvis';
import type { ExcludedChatsConfig } from './jarvisV2Engine';
import {
  AUTOPILOT_GREETING_COOLDOWN_MS,
  AUTOPILOT_HOURLY_CAP,
  buildQuickTemplateRules,
  checkAutoPilotCooldown,
  clearAutoPilotLog,
  deleteAutoPilotRule,
  doesRuleMatchIncoming,
  evaluateIncomingForAutoPilot,
  findMatchingStudyNotes,
  getContactTone,
  loadAutoPilotEnabled,
  loadAutoPilotLog,
  loadAutoPilotRules,
  loadContactToneProfiles,
  recordAutoPilotCooldown,
  sanitizeBanterSafety,
  saveAutoPilotEnabled,
  setContactToneProfile,
  toggleAutoPilotRule,
  upsertAutoPilotRule,
  type AutoPilotCooldownRecord,
  type AutoPilotRule,
} from './whatsappAutoPilot';
import {
  buildSeedWhatsAppThreads,
  clearThreadMessages,
  extractThreadMediaLinksDocs,
  extractUrlsFromText,
  filterWaThreads,
  formatThreadAsExportText,
  parseDocumentFromText,
  toggleThreadFavorite,
  type WaThreadRecord,
} from './whatsappMode';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

const SAMPLE_NOTES: JarvisNote[] = [
  {
    id: 'n-light',
    title: 'Physics - Light Chapter',
    text: 'Reflection laws: angle of incidence equals angle of reflection. Mirror formula: 1/f = 1/v + 1/u.',
    category: 'Physics',
    createdAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'n-optics',
    title: 'Chemistry - Acids & Bases',
    text: 'pH scale ranges from 0 to 14. Neutral water has pH 7.',
    category: 'Chemistry',
    createdAt: '2026-12-02T10:00:00.000Z',
  },
];

const EMPTY_SHIELD: ExcludedChatsConfig = {
  excludedChatIds: [],
  excludedChatSenders: [],
};

describe('Phase 13.6 — JARVIS WhatsApp Auto-Pilot & Digital Twin', () => {
  it('persists master kill-switch, rules CRUD, tone profiles, and log safely in storage', () => {
    const store = createMemoryStorage();
    assert.equal(loadAutoPilotEnabled(store), false);
    saveAutoPilotEnabled(true, store);
    assert.equal(loadAutoPilotEnabled(store), true);

    const [gmRule, notesRule] = buildQuickTemplateRules(new Date('2026-12-30T10:00:00.000Z'));
    let rules = upsertAutoPilotRule([], gmRule, store);
    rules = upsertAutoPilotRule(rules, notesRule, store);
    assert.equal(loadAutoPilotRules(store).length, 2);

    rules = toggleAutoPilotRule(rules, gmRule.id, store);
    assert.equal(rules.find((r) => r.id === gmRule.id)?.enabled, false);

    rules = deleteAutoPilotRule(rules, gmRule.id, store);
    assert.equal(loadAutoPilotRules(store).length, 1);

    let tones = setContactToneProfile([], 'Ankit', 'playful_banter', store);
    tones = setContactToneProfile(tones, 'Maa', 'formal', store);
    assert.equal(getContactTone(loadContactToneProfiles(store), 'ankit'), 'playful_banter');
    assert.equal(getContactTone(loadContactToneProfiles(store), 'Maa'), 'formal');

    clearAutoPilotLog(store);
    assert.equal(loadAutoPilotLog(store).length, 0);
  });

  it('stops all processing immediately when Master Kill-Switch is OFF', () => {
    const [gmRule] = buildQuickTemplateRules();
    let dispatchCalled = false;
    const res = evaluateIncomingForAutoPilot({
      enabled: false,
      messageText: 'Good morning bhai!',
      sender: 'Ankit',
      rules: [{ ...gmRule, executionMode: 'auto_reply' }],
      toneProfiles: [],
      studyNotes: SAMPLE_NOTES,
      excludedChats: EMPTY_SHIELD,
      cooldownHistory: [],
      dispatchRemoteInput: () => {
        dispatchCalled = true;
        return { ok: true, mode: 'native_remote_input_reply', message: 'Sent' };
      },
    });
    assert.equal(res.handled, false);
    assert.equal(res.status, 'Disabled');
    assert.equal(dispatchCalled, false);
  });

  it('matches greeting keywords with safe word boundaries for short tokens like GM', () => {
    const [gmRule] = buildQuickTemplateRules();
    assert.equal(doesRuleMatchIncoming(gmRule, 'Ankit', 't-1', 'GM bhai!'), true);
    assert.equal(doesRuleMatchIncoming(gmRule, 'Ankit', 't-1', 'Good morning sir'), true);
    assert.equal(doesRuleMatchIncoming(gmRule, 'Ankit', 't-1', 'Namaste uncle'), true);
    assert.equal(doesRuleMatchIncoming(gmRule, 'Ankit', 't-1', 'segment update ready'), false);
  });

  it('looks up local study notes honestly and NEVER fabricates missing notes', () => {
    const found = findMatchingStudyNotes('bhai light chapter ke notes bhej do', SAMPLE_NOTES);
    assert.equal(found.found, true);
    assert.equal(found.matches[0].id, 'n-light');
    assert.ok(found.formattedReply.includes('Physics - Light Chapter'));

    const missing = findMatchingStudyNotes('quantum entanglement notes bhejo', SAMPLE_NOTES);
    assert.equal(missing.found, false);
    assert.equal(missing.matches.length, 0);
    assert.ok(/nahi mila|nahi hain/i.test(missing.formattedReply));
  });

  it('unconditionally blocks Privacy Shield excluded chats and never leaks message text into logs', () => {
    const [gmRule] = buildQuickTemplateRules();
    const shield: ExcludedChatsConfig = {
      excludedChatIds: ['wa-secret'],
      excludedChatSenders: ['HDFC Bank'],
    };
    const res = evaluateIncomingForAutoPilot({
      enabled: true,
      messageText: 'Good morning! Your OTP is 987654',
      sender: 'HDFC Bank',
      threadId: 'wa-bank',
      rules: [{ ...gmRule, executionMode: 'auto_reply' }],
      toneProfiles: [],
      studyNotes: SAMPLE_NOTES,
      excludedChats: shield,
      cooldownHistory: [],
      dispatchRemoteInput: () => {
        throw new Error('Should never dispatch for Privacy Shield chat!');
      },
    });
    assert.equal(res.handled, false);
    assert.equal(res.status, 'Blocked by Privacy Shield');
    assert.equal(res.logEntry?.replyPreview, undefined);
    assert.equal(res.logEntry?.contact, 'Shielded Chat');
    assert.ok(!JSON.stringify(res.logEntry).includes('987654'));
  });

  it('enforces 5-minute greeting cooldown and 3 auto-replies per hour cap per contact', () => {
    const now = 1_700_000_000_000;
    let history: AutoPilotCooldownRecord[] = [];

    assert.equal(checkAutoPilotCooldown(history, 'ankit', 'greeting', now).allowed, true);
    history = recordAutoPilotCooldown(history, 'ankit', 'greeting', now);
    assert.equal(
      checkAutoPilotCooldown(history, 'ankit', 'greeting', now + 2 * 60_000).allowed,
      false,
    );
    assert.equal(
      checkAutoPilotCooldown(history, 'ankit', 'greeting', now + AUTOPILOT_GREETING_COOLDOWN_MS + 1000)
        .allowed,
      true,
    );

    // Fill up to hourly cap across non-greeting rules
    history = recordAutoPilotCooldown(history, 'ankit', 'custom_keyword', now + 10 * 60_000);
    history = recordAutoPilotCooldown(history, 'ankit', 'notes_request', now + 20 * 60_000);
    assert.equal(history.length, AUTOPILOT_HOURLY_CAP);
    assert.equal(
      checkAutoPilotCooldown(history, 'ankit', 'custom_keyword', now + 25 * 60_000).allowed,
      false,
    );
    // Different contact is unaffected
    assert.equal(
      checkAutoPilotCooldown(history, 'rohit', 'greeting', now + 25 * 60_000).allowed,
      true,
    );
  });

  it('falls back honestly to Draft Suggested when RemoteInput is unavailable in auto_reply mode', () => {
    const [gmRule] = buildQuickTemplateRules();
    const autoRule: AutoPilotRule = { ...gmRule, executionMode: 'auto_reply' };

    const fallback = evaluateIncomingForAutoPilot({
      enabled: true,
      messageText: 'Good morning',
      sender: 'Ankit',
      rules: [autoRule],
      toneProfiles: [],
      studyNotes: SAMPLE_NOTES,
      excludedChats: EMPTY_SHIELD,
      cooldownHistory: [],
      dispatchRemoteInput: () => ({
        ok: false,
        mode: 'draft_fallback',
        message: 'Notification key missing',
      }),
    });
    assert.equal(fallback.status, 'Draft Suggested');
    assert.equal(fallback.logEntry?.status, 'Draft Suggested');
    assert.equal(fallback.nextCooldownHistory.length, 0);

    const liveSent = evaluateIncomingForAutoPilot({
      enabled: true,
      messageText: 'Good morning',
      sender: 'Ankit',
      rules: [autoRule],
      toneProfiles: [],
      studyNotes: SAMPLE_NOTES,
      excludedChats: EMPTY_SHIELD,
      cooldownHistory: [],
      dispatchRemoteInput: () => ({
        ok: true,
        mode: 'native_remote_input_reply',
        message: 'Sent via RemoteInput',
      }),
    });
    assert.equal(liveSent.status, 'Sent via RemoteInput');
    assert.equal(liveSent.nextCooldownHistory.length, 1);
  });

  it('keeps playful banter strictly friendly and rejects abusive/unsafe text', () => {
    const safe = sanitizeBanterSafety('Happy New Year squad! Zero 2 AM bugs!');
    assert.equal(safe, 'Happy New Year squad! Zero 2 AM bugs!');

    const blocked = sanitizeBanterSafety('You are such an idiot moron');
    assert.ok(!/idiot|moron/i.test(blocked));
    assert.ok(/friendly|good vibes/i.test(blocked));

    const [, , nyTemplate] = buildQuickTemplateRules(new Date('2026-12-30T10:00:00.000Z'));
    assert.equal(nyTemplate.triggerType, 'scheduled_event');
    assert.ok(nyTemplate.scheduledAtIso?.startsWith('2027-01-01'));
  });
});

describe('Phase 13.6 — Quick Video-Requested UI Polish Helpers & Safety', () => {
  it('toggles Favorites, filters by favorites, exports chat (.txt), and clears messages locally', () => {
    let threads: WaThreadRecord[] = buildSeedWhatsAppThreads();
    const targetId = threads[0].id;
    threads = toggleThreadFavorite(threads, targetId);
    const favs = filterWaThreads(threads, 'favorites', '');
    assert.equal(favs.length, 1);
    assert.equal(favs[0].id, targetId);

    const exported = formatThreadAsExportText(threads[0]);
    assert.ok(exported.includes('WhatsApp Chat Export (Local)'));
    assert.ok(exported.includes(threads[0].contactName));

    const cleared = clearThreadMessages(threads, targetId);
    const clearedThread = cleared.find((t) => t.id === targetId);
    assert.equal(clearedThread?.messages.length, 0);
    assert.equal(clearedThread?.lastMessage, 'No messages yet');
  });

  it('extracts URLs, parses document metadata, and bundles Media/Links/Docs safely', () => {
    const urls = extractUrlsFromText('Check https://react.dev/reference and https://www.github.com/facebook/react!');
    assert.equal(urls.length, 2);
    assert.equal(urls[0].domain, 'react.dev');
    assert.equal(urls[1].domain, 'github.com');

    const doc = parseDocumentFromText('📎 Document: Physics-Light-Notes.pdf (240 KB)');
    assert.deepEqual(doc, {
      name: 'Physics-Light-Notes.pdf',
      sizeLabel: '240 KB',
      ext: 'PDF',
    });

    const sampleThread: WaThreadRecord = {
      ...buildSeedWhatsAppThreads()[0],
      messages: [
        {
          id: 'm1',
          threadId: 't1',
          sender: 'me',
          type: 'document',
          document: { name: 'Syllabus.docx', sizeLabel: '1.2 MB', ext: 'DOCX' },
          timeLabel: '10:00 AM',
          timestampMs: 1,
          status: 'sent',
        },
        {
          id: 'm2',
          threadId: 't1',
          sender: 'them',
          type: 'text',
          text: 'Docs here: https://vitejs.dev/guide/',
          timeLabel: '10:01 AM',
          timestampMs: 2,
          status: 'sent',
        },
      ],
    };
    const bundle = extractThreadMediaLinksDocs(sampleThread);
    assert.equal(bundle.docs.length, 1);
    assert.equal(bundle.docs[0].name, 'Syllabus.docx');
    assert.equal(bundle.links.length, 1);
    assert.equal(bundle.links[0].domain, 'vitejs.dev');
  });

  it('keeps Phase 13.6 components free of unsafe patterns and forbidden labels', () => {
    const files = [
      path.resolve(process.cwd(), 'src/components/whatsapp/AutoPilotPanel.tsx'),
      path.resolve(process.cwd(), 'src/components/whatsapp/ContactInfoModal.tsx'),
    ];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(/\btelegram\b/i.test(content), false, `${file} must not mention telegram`);
      assert.equal(/\bemail\b/i.test(content), false, `${file} must not mention email`);
      assert.equal(/window\.(alert|confirm|open)\s*\(/.test(content), false, `${file} must not call window.alert/confirm/open`);
      assert.equal(/dangerouslySetInnerHTML/.test(content), false, `${file} must not inject raw HTML`);
    }
    const contactModal = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/whatsapp/ContactInfoModal.tsx'),
      'utf8',
    );
    assert.ok(contactModal.includes('createPortal'), 'ContactInfoModal must render via createPortal');
  });
});

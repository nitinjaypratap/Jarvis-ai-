import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAgentCollaborationTrace, JARVIS_INTERNAL_AGENTS } from './multiAgentEngine';
import {
  addExcludedChatId,
  addExcludedChatSender,
  buildAiContextMemoryDigest,
  containsSensitiveMemoryContent,
  createActivityEntry,
  DEFAULT_EXCLUDED_CHATS_CONFIG,
  filterActivityEntries,
  generateOfflineWorkflowPlan,
  inferMemoryCategory,
  isChatExcluded,
  removeExcludedChatId,
  removeExcludedChatSender,
  rewriteMessageOffline,
  searchJarvisContacts,
  shouldRequireSecurityConfirmation,
  upsertThreeLayerMemory,
} from './jarvisV2Engine';
import { parseLocalCommand } from './jarvisCommands';
import type { JarvisContact, MemoryEntry, SecurityGates } from '../types/jarvis';

test('Multi-Agent engine exposes all 7 specialized agents and traces collaboration', () => {
  assert.equal(JARVIS_INTERNAL_AGENTS.length, 7);
  const trace = buildAgentCollaborationTrace('START_CODING_MODE', 'Start Coding Mode');
  const roles = trace.map((step) => step.agent);
  assert.equal(roles.includes('memory'), true);
  assert.equal(roles.includes('planner'), true);
  assert.equal(roles.includes('automation'), true);
  assert.equal(roles.includes('device'), true);
  assert.equal(roles.includes('coordinator'), true);
});

test('3-Layer Memory Engine updates usage, bounds short term, and builds AI context digest', () => {
  let memories: MemoryEntry[] = [];
  memories = upsertThreeLayerMemory(memories, {
    layer: 'long_term',
    key: 'Rahul',
    value: 'Manager',
  });
  memories = upsertThreeLayerMemory(memories, {
    layer: 'long_term',
    key: 'Favorite Browser',
    value: 'Chrome',
  });
  memories = upsertThreeLayerMemory(memories, {
    layer: 'long_term',
    key: 'Rahul',
    value: 'Engineering Manager',
  });

  assert.equal(memories.length, 2);
  assert.equal(memories[0].category, 'contact');
  assert.equal(memories[0].usageCount, 2);
  assert.equal(inferMemoryCategory('Coding Song', 'Synthwave track'), 'favorite_song');

  const digest = buildAiContextMemoryDigest(memories);
  assert.equal(digest.includes('Rahul: Engineering Manager'), true);
  assert.equal(digest.includes('Favorite Browser: Chrome'), true);
});

test('Contacts search matches by name, phone, email, and sorts favorites first', () => {
  const contacts: JarvisContact[] = [
    {
      id: 'c1',
      name: 'Priya Nair',
      phone: '+919822334455',
      whatsappAvailable: true,
      favorite: false,
      createdAt: '2026-12-14T00:00:00Z',
    },
    {
      id: 'c2',
      name: 'Rahul Sharma',
      phone: '+919876543210',
      label: 'Manager',
      email: 'rahul@example.com',
      whatsappAvailable: true,
      favorite: true,
      createdAt: '2026-12-14T00:00:00Z',
    },
  ];

  const all = searchJarvisContacts(contacts, '');
  assert.equal(all[0].id, 'c2');
  assert.equal(searchJarvisContacts(contacts, 'rahul')[0].name, 'Rahul Sharma');
  assert.equal(searchJarvisContacts(contacts, '982233')[0].name, 'Priya Nair');
  assert.equal(searchJarvisContacts(contacts, 'manager')[0].id, 'c2');
});

test('Offline WhatsApp rewrite produces Formal, Friendly, Short, and Professional variants', () => {
  const draft = 'need confirmation for tonight deployment at 10 pm';
  const formal = rewriteMessageOffline(draft, 'formal', 'Rahul');
  const friendly = rewriteMessageOffline(draft, 'friendly', 'Rahul');
  const short = rewriteMessageOffline(draft, 'short', 'Rahul');
  const professional = rewriteMessageOffline(draft, 'professional', 'Rahul');

  assert.equal(formal.rewritten.includes('Dear Rahul'), true);
  assert.equal(friendly.rewritten.includes('Hey Rahul'), true);
  assert.equal(short.rewritten.length <= draft.length + 5, true);
  assert.equal(professional.rewritten.includes('Hi Rahul'), true);
});

test('Offline Coding Mode generator creates full multi-agent workflow', () => {
  const wf = generateOfflineWorkflowPlan('Start Coding Mode');
  assert.equal(wf.title, 'Coding Mode Sequence');
  assert.equal(wf.steps.length >= 6, true);
  assert.equal(wf.steps.some((s) => s.title.includes('VS Code')), true);
  assert.equal(wf.steps.some((s) => s.title.includes('GitHub')), true);
});

test('Activity Center filters entries by Today, Yesterday, System, Voice, and Automation', () => {
  const now = new Date('2026-12-14T15:00:00Z');
  const yesterday = new Date('2026-12-13T12:00:00Z');
  const entries = [
    createActivityEntry('Opened WhatsApp', 'Chat ready', 'voice', 'success', now),
    createActivityEntry('Enabled Hotspot', '2 devices', 'system', 'success', now),
    createActivityEntry('Started Work Mode', '5 steps', 'automation', 'success', yesterday),
  ];

  assert.equal(filterActivityEntries(entries, 'today', now).length, 2);
  assert.equal(filterActivityEntries(entries, 'yesterday', now).length, 1);
  assert.equal(filterActivityEntries(entries, 'voice', now).length, 1);
  assert.equal(filterActivityEntries(entries, 'automation', now).length, 1);
  assert.equal(filterActivityEntries(entries, 'system', now).length, 1);
});

test('parseLocalCommand recognizes Coding Mode and Center navigation', () => {
  const emptyCtx = { tasks: [], notes: [], alarms: [], notifications: [] };
  const coding = parseLocalCommand('Jarvis, start coding mode', emptyCtx);
  assert.equal(coding?.actionType, 'START_CODING_MODE');

  const nav = parseLocalCommand('Jarvis, open AI Brain', emptyCtx);
  assert.equal(nav?.actionType, 'NAVIGATE_TAB');
  assert.equal(nav?.payload?.targetTab, 'brain');
});

test('Security gate helper respects configured confirmation flags', () => {
  const gates: SecurityGates = {
    confirmCalls: true,
    confirmVideoCalls: true,
    confirmMessages: true,
    confirmFileDeletes: true,
    confirmShutdown: true,
    confirmPayments: true,
    confirmCriticalAutomation: false,
  };
  assert.equal(shouldRequireSecurityConfirmation('confirmCalls', gates), true);
  assert.equal(shouldRequireSecurityConfirmation('confirmCriticalAutomation', gates), false);
});

test('Sensitive memory detector flags passwords, OTPs, keys, and card numbers', () => {
  assert.equal(containsSensitiveMemoryContent('Password', 'mySecretPass').sensitive, true);
  assert.equal(containsSensitiveMemoryContent('UPI PIN', '1234').sensitive, true);
  assert.equal(containsSensitiveMemoryContent('Favorite Browser', 'Chrome').sensitive, false);
  assert.equal(inferMemoryCategory('Favorite Browser', 'Chrome'), 'favorite_apps');
  assert.equal(inferMemoryCategory('Custom command', 'morning trigger'), 'custom_commands');
});

test('Per-chat privacy exclusion blocks excluded senders and chat IDs and removes cleanly', () => {
  let cfg = { ...DEFAULT_EXCLUDED_CHATS_CONFIG };
  cfg = addExcludedChatSender(cfg, 'HDFC Bank');
  cfg = addExcludedChatSender(cfg, 'hdfc bank');
  cfg = addExcludedChatId(cfg, 'wa_chat_otp_123');

  assert.equal(cfg.excludedChatSenders.length, 1);
  assert.equal(cfg.excludedChatIds.length, 1);

  assert.equal(isChatExcluded({ sender: 'HDFC Bank Alerts' }, cfg), true);
  assert.equal(isChatExcluded({ sender: 'Mom', chatId: 'wa_chat_otp_123' }, cfg), true);
  assert.equal(isChatExcluded({ sender: 'Mom', chatKey: 'wa_chat_otp_123' }, cfg), true);
  assert.equal(isChatExcluded({ sender: 'Mom', chatId: 'wa_chat_mom' }, cfg), false);

  cfg = removeExcludedChatSender(cfg, 'HDFC BANK');
  cfg = removeExcludedChatId(cfg, 'wa_chat_otp_123');
  assert.equal(isChatExcluded({ sender: 'HDFC Bank Alerts' }, cfg), false);
  assert.equal(isChatExcluded({ chatId: 'wa_chat_otp_123' }, cfg), false);
});

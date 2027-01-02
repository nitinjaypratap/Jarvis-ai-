/**
 * Voice command coverage guard.
 *
 * Pins the measured offline-intent coverage of parseLocalCommand() so a regex
 * edit can never silently drop support for a spoken command category, and so the
 * confirmation gate on side-effecting actions can never be loosened by accident.
 *
 * Run locally:  npx tsx --test src/utils/commandCoverage.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalCommand } from './jarvisCommands';
import type { JarvisActionPlan } from '../types/jarvis';

const ctx = {
  tasks: [
    { id: 't1', text: 'buy milk', completed: false, priority: 'high', createdAt: '', dueDate: null },
    { id: 't2', text: 'send report', completed: false, priority: 'medium', createdAt: '', dueDate: null },
  ],
  notes: [{ id: 'n1', title: 'Meeting', text: 'with vendor', createdAt: '', updatedAt: '' }],
  alarms: [{ id: 'a1', label: 'Gym', hour: 6, minute: 30, enabled: true, daysLabel: 'Daily', createdAt: '' }],
  timers: [],
  preferences: [],
  notifications: [
    { id: 'x1', appName: 'WhatsApp', title: 'Rahul', text: 'hello', timestamp: '', isRead: false },
  ],
  now: new Date('2027-01-01T10:30:00'),
} as any;

/** Utterances that must resolve to a concrete device/workspace action offline. */
const ACTIONABLE: Array<[string, string]> = [
  // time & date
  ['what time is it', 'TELL_TIME'],
  ['kya time hua', 'TELL_TIME'],
  ["what's today's date", 'TELL_DATE'],
  ['aaj ki date kya hai', 'TELL_DATE'],
  // alarms
  ['set an alarm for 7:30 am', 'SET_ALARM'],
  ['kal subah 7 baje alarm lagao', 'SET_ALARM'],
  ['show my alarms', 'READ_ALARMS'],
  ['delete the gym alarm', 'REMOVE_ALARM'],
  // timers
  ['set a timer for 10 minutes', 'SET_TIMER'],
  // tasks
  ['add a task to buy milk', 'ADD_TASK'],
  ['mera ek task add karo office jaana hai', 'ADD_TASK'],
  ['mujhe paani peena yaad dilao', 'ADD_TASK'],
  ['show my tasks', 'READ_TASKS'],
  ['complete task 1', 'COMPLETE_TASK'],
  // notes
  ['add note buy vegetables', 'ADD_NOTE'],
  ['read my notes', 'READ_NOTES'],
  // comms
  ['call Rahul', 'CALL_CONTACT'],
  ['call Rahul on whatsapp', 'WHATSAPP_CALL'],
  ['video call Priya on whatsapp', 'WHATSAPP_VIDEO_CALL'],
  ['whatsapp pe Rahul ko video call karo', 'WHATSAPP_VIDEO_CALL'],
  ['send a message to Rahul saying I am on my way', 'DRAFT_MESSAGE'],
  ['Rahul ko whatsapp bhejo meeting 5 min me', 'DRAFT_MESSAGE'],
  ['answer the call', 'CALL_CONTROL'],
  ['mute the call', 'CALL_CONTROL'],
  ['unmute the call', 'CALL_CONTROL'],
  ['silence the call', 'CALL_CONTROL'],
  ['hang up', 'CALL_CONTROL'],
  // device
  ['turn on the flashlight', 'DEVICE_CONTROL'],
  ['torch off', 'DEVICE_CONTROL'],
  ['set volume to 50 percent', 'DEVICE_CONTROL'],
  ['increase volume', 'DEVICE_CONTROL'],
  ['turn on wifi', 'DEVICE_CONTROL'],
  ['connect to wifi home_5g', 'DEVICE_CONTROL'],
  ['enable bluetooth', 'DEVICE_CONTROL'],
  ['turn on hotspot', 'DEVICE_CONTROL'],
  ['reduce brightness', 'DEVICE_CONTROL'],
  ['turn off mobile data', 'DEVICE_CONTROL'],
  ['enable dnd', 'DEVICE_CONTROL'],
  ['turn on do not disturb', 'DEVICE_CONTROL'],
  // hardware
  ['how much battery is left', 'HARDWARE_STATUS'],
  ['ram usage', 'HARDWARE_STATUS'],
  ['how many devices are connected to hotspot', 'HARDWARE_STATUS'],
  // apps / web / nav
  ['open youtube', 'OPEN_APP'],
  ['whatsapp kholo', 'OPEN_APP'],
  ['close youtube', 'CLOSE_APP'],
  ['search for best wireless earbuds', 'SEARCH_WEB'],
  ['go to memory center', 'NAVIGATE_TAB'],
  // modes / memory
  ['start coding mode', 'START_CODING_MODE'],
  ['activate study mode', 'START_STUDY_MODE'],
  ['start work mode', 'START_WORK_MODE'],
  ['remember that my favourite colour is blue', 'SAVE_PREFERENCE'],
  ['mera birthday 5 august hai', 'SAVE_PREFERENCE'],
  ['forget that preference', 'FORGET_MEMORY'],
  // music / notifications
  ['play workout playlist', 'PLAY_MUSIC'],
  ['read my notifications', 'READ_NOTIFICATIONS'],
  ['any new messages?', 'READ_NOTIFICATIONS'],
];

/** Ambiguous / multi-step utterances that must delegate to the cloud model. */
const MUST_DELEGATE = [
  "what's the weather in Patna tomorrow",
  'translate "thank you" into French',
  'summarize this article',
  'book me a table at 8pm',
  'if battery is below 20 percent turn on battery saver and tell me',
  'add milk and eggs to my grocery list and set a reminder for tonight',
  'who won the last world cup',
  'write me a python script to rename all files in a folder',
];

/** Actions that mutate the real world and therefore must always be gated. */
const MUST_REQUIRE_CONFIRMATION = [
  'CALL_CONTACT',
  'WHATSAPP_CALL',
  'WHATSAPP_VIDEO_CALL',
  'DRAFT_MESSAGE',
  'CONFIRM_SHUTDOWN',
  'CONFIRM_CLEAR_TASKS',
  'CONFIRM_CLEAR_NOTES',
  'CONFIRM_DANGEROUS_ACTION',
];

test(`${ACTIONABLE.length} spoken commands resolve to a concrete offline action`, () => {
  const failures: string[] = [];
  for (const [utterance, expected] of ACTIONABLE) {
    const plan: JarvisActionPlan | null = parseLocalCommand(utterance, ctx);
    if (!plan) {
      failures.push(`MISS  "${utterance}" (expected ${expected})`);
    } else if (plan.actionType !== expected) {
      failures.push(`WRONG "${utterance}" -> ${plan.actionType} (expected ${expected})`);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('ambiguous and multi-step commands are delegated to Gemini (return null)', () => {
  const failures: string[] = [];
  for (const utterance of MUST_DELEGATE) {
    const plan = parseLocalCommand(utterance, ctx);
    if (plan && plan.actionType !== 'SPEAK_ONLY') {
      failures.push(`OVERMATCH "${utterance}" -> ${plan.actionType}`);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('offline action coverage stays at or above 80%', () => {
  let actions = 0;
  let speechOnly = 0;
  for (const [utterance] of ACTIONABLE) {
    const plan = parseLocalCommand(utterance, ctx);
    if (plan && plan.actionType !== 'SPEAK_ONLY') actions += 1;
    else if (plan) speechOnly += 1;
  }
  const pct = (actions / ACTIONABLE.length) * 100;
  assert.ok(
    pct >= 80,
    `coverage dropped to ${pct.toFixed(1)}% (actions=${actions}, speakOnly=${speechOnly}, total=${ACTIONABLE.length})`,
  );
});

test('every side-effecting action keeps requiresConfirmation=true', () => {
  const violations: string[] = [];
  for (const [utterance] of ACTIONABLE) {
    const plan = parseLocalCommand(utterance, ctx);
    if (plan && MUST_REQUIRE_CONFIRMATION.includes(plan.actionType) && !plan.requiresConfirmation) {
      violations.push(`UNCONFIRMED "${utterance}" -> ${plan.actionType}`);
    }
  }
  assert.deepEqual(violations, [], violations.join('\n'));
});

test('wake-word prefix never changes the parsed action', () => {
  for (const utterance of ['open youtube', 'turn on the flashlight', 'call Rahul']) {
    const bare = parseLocalCommand(utterance, ctx);
    const addressed = parseLocalCommand(`Jarvis, ${utterance}`, ctx);
    assert.ok(bare && addressed);
    assert.equal(addressed!.actionType, bare!.actionType, `"${utterance}" parsed differently with prefix`);
  }
});

test('locally parsed recipients never absorb connector phrases (anti-misdelivery)', () => {
  const plan = parseLocalCommand('Rahul ko whatsapp bhejo I am late', ctx);
  assert.ok(plan);
  assert.equal(plan!.actionType, 'DRAFT_MESSAGE');
  assert.equal(plan!.payload?.recipient, 'Rahul');
  assert.equal(plan!.payload?.messageBody, 'I am late');
});

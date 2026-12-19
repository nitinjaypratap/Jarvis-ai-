import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALARM_MIN_DURATION_MS,
  advanceWorkflowStep,
  buildOfflineFallbackPlan,
  detectVoiceSendCommand,
  extractSpokenPhoneNumber,
  findMatchingAlarm,
  formatAlarmTime,
  formatDigitalTimeInput,
  formatEventDateLabel,
  formatRelativeAlarmCountdown,
  formatStopwatchTime,
  getContactInitials,
  getOneYearDateBounds,
  mergeIncomingNotifications,
  normalizeInternationalPhone,
  parseAlarmTime,
  parseDigitalTimeInput,
  parseLocalCommand,
  parseVoiceConfirmationCommand,
  stripWakeWord,
  toContactProfile,
} from './jarvisCommands';
import type { JarvisWorkflow } from '../types/jarvis';

const baseContext = {
  tasks: [
    {
      id: 't1',
      text: 'Review Q4 architecture plan',
      completed: false,
      priority: 'high' as const,
      dueLabel: 'Today',
      createdAt: '2026-12-13T08:00:00Z',
    },
    {
      id: 't2',
      text: 'Send weekly engineering summary',
      completed: false,
      priority: 'medium' as const,
      dueLabel: 'Today',
      createdAt: '2026-12-13T09:00:00Z',
    },
  ],
  notes: [
    {
      id: 'n1',
      title: 'Server Config',
      text: 'Port 3000 is the primary dev port',
      category: 'Work',
      createdAt: '2026-12-13T08:30:00Z',
    },
  ],
  alarms: [],
  notifications: [
    {
      id: 'notif-1',
      app: 'WhatsApp',
      sender: 'Aarav',
      preview: 'Are we still on for the 5 PM review?',
      timeLabel: '10m ago',
      unread: true,
    },
  ],
  now: new Date('2026-12-13T09:15:00'),
};

test('stripWakeWord removes Jarvis prefix cleanly', () => {
  assert.deepEqual(stripWakeWord('Jarvis, set an alarm for 6 AM'), {
    hadWakeWord: true,
    cleaned: 'set an alarm for 6 AM',
  });
  assert.deepEqual(stripWakeWord('Hey Jarvis open WhatsApp'), {
    hadWakeWord: true,
    cleaned: 'open WhatsApp',
  });
  assert.deepEqual(stripWakeWord('what are my tasks'), {
    hadWakeWord: false,
    cleaned: 'what are my tasks',
  });
});

test('parseAlarmTime parses 12h and 24h formats and rejects invalid values', () => {
  assert.deepEqual(parseAlarmTime('set an alarm for 6 AM'), { hour: 6, minute: 0 });
  assert.deepEqual(parseAlarmTime('set alarm 6:30 pm'), { hour: 18, minute: 30 });
  assert.deepEqual(parseAlarmTime('alarm for 12:15 am'), { hour: 0, minute: 15 });
  assert.deepEqual(parseAlarmTime('alarm at 21:45'), { hour: 21, minute: 45 });
  assert.equal(parseAlarmTime('alarm at 25:00'), null);
  assert.equal(parseAlarmTime('alarm at 13:00 pm'), null);
  assert.equal(formatAlarmTime(6, 0), '6:00 AM');
  assert.equal(formatAlarmTime(18, 30), '6:30 PM');
});

test('parseLocalCommand handles tasks, notes, alarms, and apps', () => {
  const alarmPlan = parseLocalCommand('Jarvis, set an alarm for 6 AM.', baseContext);
  assert.equal(alarmPlan?.actionType, 'SET_ALARM');
  assert.equal(alarmPlan?.payload?.alarmHour, 6);
  assert.equal(alarmPlan?.payload?.alarmMinute, 0);

  const taskPlan = parseLocalCommand('Jarvis, add task Prepare presentation', baseContext);
  assert.equal(taskPlan?.actionType, 'ADD_TASK');
  assert.equal(taskPlan?.payload?.taskText, 'Prepare presentation');

  const completePlan = parseLocalCommand('complete task 2', baseContext);
  assert.equal(completePlan?.actionType, 'COMPLETE_TASK');
  assert.equal(completePlan?.payload?.taskNumber, 2);

  const openPlan = parseLocalCommand('Jarvis, open WhatsApp', baseContext);
  assert.equal(openPlan?.actionType, 'OPEN_APP');
  assert.equal(openPlan?.payload?.url, 'https://web.whatsapp.com');
});

test('parseLocalCommand requires confirmation for destructive commands', () => {
  const shutdownPlan = parseLocalCommand('Jarvis, shutdown computer', baseContext);
  assert.equal(shutdownPlan?.actionType, 'CONFIRM_SHUTDOWN');
  assert.equal(shutdownPlan?.requiresConfirmation, true);

  const clearTasksPlan = parseLocalCommand('clear all tasks', baseContext);
  assert.equal(clearTasksPlan?.actionType, 'CONFIRM_CLEAR_TASKS');
  assert.equal(clearTasksPlan?.requiresConfirmation, true);
});

test('parseLocalCommand delegates open-ended AI questions to Gemini (returns null)', () => {
  const openQuestion = parseLocalCommand('Explain quantum entanglement simply', baseContext);
  assert.equal(openQuestion, null);
});

test('advanceWorkflowStep progresses steps sequentially to completion', () => {
  let workflow: JarvisWorkflow = {
    id: 'wf-1',
    title: 'Morning Briefing',
    goal: 'Start day productively',
    status: 'running',
    createdAt: '2026-12-13T08:00:00Z',
    steps: [
      { id: 's1', title: 'Check calendar', detail: 'Load meetings', status: 'running' },
      { id: 's2', title: 'Review tasks', detail: 'Sort priorities', status: 'pending' },
    ],
  };

  workflow = advanceWorkflowStep(workflow);
  assert.equal(workflow.steps[0].status, 'completed');
  assert.equal(workflow.steps[1].status, 'running');
  assert.equal(workflow.status, 'running');

  workflow = advanceWorkflowStep(workflow);
  assert.equal(workflow.steps[1].status, 'completed');
  assert.equal(workflow.status, 'completed');
});

test('parseLocalCommand supports Hinglish commands and buildOfflineFallbackPlan works offline', () => {
  const hinglishOpen = parseLocalCommand('Jarvis, whatsapp kholo', baseContext);
  assert.equal(hinglishOpen?.actionType, 'OPEN_APP');
  assert.equal(hinglishOpen?.payload?.url, 'https://web.whatsapp.com');

  const phoneAppOpen = parseLocalCommand('Jarvis, open free fire', baseContext);
  assert.equal(phoneAppOpen?.actionType, 'OPEN_APP');
  assert.equal(phoneAppOpen?.payload?.appName, 'free fire');

  const hinglishGreet = parseLocalCommand('Jarvis kya haal hai', baseContext);
  assert.equal(hinglishGreet?.actionType, 'SPEAK_ONLY');
  assert.match(hinglishGreet?.resultText ?? '', /pending tasks/i);

  const fallback = buildOfflineFallbackPlan('Jarvis explain gravity', baseContext);
  assert.equal(fallback.actionType, 'SPEAK_ONLY');
  assert.equal(fallback.requiresConfirmation, false);
  assert.match(fallback.resultText, /explain gravity/i);
});

test('alarm configuration enforces >= 1 minute ringing and prevents duplicate trigger in same minute', () => {
  assert.equal(ALARM_MIN_DURATION_MS >= 60_000, true);

  const alarms = [
    {
      id: 'a1',
      label: 'Morning',
      hour: 5,
      minute: 0,
      enabled: true,
      daysLabel: 'Daily',
      createdAt: '2026-12-13T00:00:00Z',
    },
    {
      id: 'a2',
      label: 'Disabled',
      hour: 5,
      minute: 5,
      enabled: false,
      daysLabel: 'Daily',
      createdAt: '2026-12-13T00:00:00Z',
    },
  ];

  const first = findMatchingAlarm(alarms, new Date('2026-12-14T05:00:02'), '');
  assert.equal(first?.alarm.id, 'a1');

  const secondSameMinute = findMatchingAlarm(
    alarms,
    new Date('2026-12-14T05:00:45'),
    first!.minuteKey,
  );
  assert.equal(secondSameMinute, null);

  const disabledMatch = findMatchingAlarm(alarms, new Date('2026-12-14T05:05:00'), '');
  assert.equal(disabledMatch, null);
});

test('normalizeInternationalPhone formats local Indian numbers and preserves international prefixes', () => {
  assert.equal(normalizeInternationalPhone('98765 43210'), '+919876543210');
  assert.equal(normalizeInternationalPhone('09876543210'), '+919876543210');
  assert.equal(normalizeInternationalPhone('+91 62077 39135'), '+916207739135');
  assert.equal(normalizeInternationalPhone('0014155550199'), '+14155550199');
  assert.equal(normalizeInternationalPhone(''), '');
});

test('extractSpokenPhoneNumber and detectVoiceSendCommand handle voice-first flow inputs', () => {
  assert.equal(extractSpokenPhoneNumber('98765 43210'), '+919876543210');
  assert.equal(
    extractSpokenPhoneNumber('nine eight seven six five four three two one zero'),
    '+919876543210',
  );
  assert.equal(extractSpokenPhoneNumber('Aarav Mehta'), null);

  assert.deepEqual(detectVoiceSendCommand('Send message'), {
    isSendCommand: true,
    messageBeforeCommand: '',
  });
  assert.deepEqual(detectVoiceSendCommand('On my way send it!'), {
    isSendCommand: true,
    messageBeforeCommand: 'On my way',
  });
  assert.deepEqual(detectVoiceSendCommand('Send'), {
    isSendCommand: true,
    messageBeforeCommand: '',
  });
  assert.deepEqual(detectVoiceSendCommand('Will send the file tomorrow'), {
    isSendCommand: false,
    messageBeforeCommand: 'Will send the file tomorrow',
  });
});

test('mergeIncomingNotifications preserves real WhatsApp notifications without duplicates', () => {
  const merged = mergeIncomingNotifications(
    baseContext.notifications,
    [
      {
        id: 'wa-live-2',
        app: 'WhatsApp',
        sender: 'Mom',
        preview: 'Call me when free',
        timeLabel: 'Just now',
        unread: true,
      },
      {
        id: 'wa-live-1',
        app: 'WhatsApp',
        sender: 'Aarav',
        preview: 'Are we still on for the 5 PM review?',
        timeLabel: '10m ago',
        unread: true,
      },
    ],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].sender, 'Mom');

  const voicePlan = parseLocalCommand('Jarvis, read notifications', baseContext);
  assert.equal(voicePlan?.actionType, 'READ_NOTIFICATIONS');
  assert.match(voicePlan?.resultText ?? '', /WhatsApp from Aarav/i);
});

test('parseLocalCommand handles device controls, Hinglish commands, hardware queries, and work mode', () => {
  const flashOn = parseLocalCommand('Jarvis flashlight on karo', baseContext);
  assert.equal(flashOn?.actionType, 'DEVICE_CONTROL');
  assert.equal(flashOn?.payload?.deviceControlTarget, 'flashlight');
  assert.equal(flashOn?.payload?.deviceControlAction, 'on');

  const volSet = parseLocalCommand('Hey Jarvis set volume to 20%', baseContext);
  assert.equal(volSet?.actionType, 'DEVICE_CONTROL');
  assert.equal(volSet?.payload?.deviceControlTarget, 'volume');
  assert.equal(volSet?.payload?.deviceControlValue, '20');

  const wifiConnect = parseLocalCommand('Jarvis wifi connect Office', baseContext);
  assert.equal(wifiConnect?.actionType, 'DEVICE_CONTROL');
  assert.equal(wifiConnect?.payload?.deviceControlTarget, 'wifi');
  assert.equal(wifiConnect?.payload?.deviceControlValue, 'Office');

  const hotspotStatus = parseLocalCommand('jarvis hotspot status', baseContext);
  assert.equal(hotspotStatus?.actionType, 'HARDWARE_STATUS');
  assert.equal(hotspotStatus?.payload?.hardwareTopic, 'hotspot');

  const workMode = parseLocalCommand('Jarvis start work mode', baseContext);
  assert.equal(workMode?.actionType, 'START_WORK_MODE');
  assert.equal(workMode?.payload?.workflowSteps?.length, 5);
});

test('parseLocalCommand enforces confirmation for calls, WhatsApp calls, messages, and dangerous actions', () => {
  const phoneCall = parseLocalCommand('Jarvis call Rahul', baseContext);
  assert.equal(phoneCall?.actionType, 'CALL_CONTACT');
  assert.equal(phoneCall?.requiresConfirmation, true);
  assert.equal(phoneCall?.payload?.contactQuery, 'Rahul');

  const waCall = parseLocalCommand('Jarvis WhatsApp pe Rahul ko call karo', baseContext);
  assert.equal(waCall?.actionType, 'WHATSAPP_CALL');
  assert.equal(waCall?.requiresConfirmation, true);
  assert.equal(waCall?.payload?.contactQuery, 'Rahul');

  const waVideo = parseLocalCommand('Video call Aman on WhatsApp', baseContext);
  assert.equal(waVideo?.actionType, 'WHATSAPP_VIDEO_CALL');
  assert.equal(waVideo?.requiresConfirmation, true);

  const dangerous = parseLocalCommand('Jarvis delete files on drive', baseContext);
  assert.equal(dangerous?.actionType, 'CONFIRM_DANGEROUS_ACTION');
  assert.equal(dangerous?.requiresConfirmation, true);

  const callMute = parseLocalCommand('mute call', baseContext);
  assert.equal(callMute?.actionType, 'CALL_CONTROL');
  assert.equal(callMute?.payload?.callControlAction, 'mute');
});

test('parseLocalCommand handles timers and permanent memory remember/forget', () => {
  const timerPlan = parseLocalCommand('Jarvis set a timer for 5 minutes', baseContext);
  assert.equal(timerPlan?.actionType, 'SET_TIMER');
  assert.equal(timerPlan?.payload?.timerSeconds, 300);

  const rememberPlan = parseLocalCommand('Jarvis remember this: Favorite IDE is VS Code', baseContext);
  assert.equal(rememberPlan?.actionType, 'SAVE_PREFERENCE');
  assert.equal(rememberPlan?.payload?.preferenceKey, 'Favorite IDE');
  assert.equal(rememberPlan?.payload?.preferenceValue, 'VS Code');

  const forgetPlan = parseLocalCommand('Jarvis forget Favorite IDE', baseContext);
  assert.equal(forgetPlan?.actionType, 'FORGET_MEMORY');
  assert.equal(forgetPlan?.payload?.forgetTarget, 'Favorite IDE');
});

test('Clock helpers format digital inputs, relative alarm countdowns, 1-year dates, and stopwatch', () => {
  assert.equal(formatDigitalTimeInput('0830'), '08:30');
  assert.equal(formatDigitalTimeInput('14-45'), '14:45');
  assert.deepEqual(parseDigitalTimeInput('08:30'), { hour: 8, minute: 30 });
  assert.deepEqual(parseDigitalTimeInput('14-45'), { hour: 14, minute: 45 });
  assert.equal(parseDigitalTimeInput('25:99'), null);

  const now = new Date('2026-12-14T06:00:00');
  assert.equal(formatRelativeAlarmCountdown(8, 15, 'Daily', now), 'Next alarm in 2h 15m');
  assert.equal(formatRelativeAlarmCountdown(5, 30, 'Daily', now), 'Next alarm in 23h 30m');

  // 12-hour AM/PM conversion into 24-hour format
  assert.deepEqual(parseDigitalTimeInput('12:00 PM'), { hour: 12, minute: 0 });
  assert.deepEqual(parseDigitalTimeInput('12:59 PM'), { hour: 12, minute: 59 });
  assert.deepEqual(parseDigitalTimeInput('12:30 AM'), { hour: 0, minute: 30 });
  assert.deepEqual(parseDigitalTimeInput('1:00 PM'), { hour: 13, minute: 0 });
  assert.deepEqual(parseDigitalTimeInput('6:30 PM'), { hour: 18, minute: 30 });
  assert.deepEqual(parseDigitalTimeInput('11:45 PM'), { hour: 23, minute: 45 });

  // Weekends vs Weekdays for PM alarms (2026-12-18 is Friday, 2026-12-19 is Saturday)
  const fridayNight = new Date('2026-12-18T20:00:00');
  assert.equal(
    findMatchingAlarm(
      [{ id: 'wknd', label: 'Weekend PM', hour: 20, minute: 0, enabled: true, daysLabel: 'Weekends', createdAt: '' }],
      fridayNight,
      '',
    ),
    null,
  );
  const saturdayNight = new Date('2026-12-19T20:00:00');
  assert.ok(
    findMatchingAlarm(
      [{ id: 'wknd', label: 'Weekend PM', hour: 20, minute: 0, enabled: true, daysLabel: 'Weekends', createdAt: '' }],
      saturdayNight,
      '',
    ),
  );
  assert.equal(
    findMatchingAlarm(
      [{ id: 'wkdy', label: 'Weekday PM', hour: 20, minute: 0, enabled: true, daysLabel: 'Weekdays', createdAt: '' }],
      saturdayNight,
      '',
    ),
    null,
  );
  assert.ok(
    findMatchingAlarm(
      [{ id: 'pm-daily', label: 'Evening PM', hour: 20, minute: 0, enabled: true, daysLabel: 'Daily', createdAt: '' }],
      saturdayNight,
      '',
    ),
  );

  const bounds = getOneYearDateBounds(now);
  assert.equal(bounds.minIso, '2026-12-14');
  assert.equal(bounds.maxIso, '2027-12-14');
  assert.equal(formatEventDateLabel('2026-12-14', now), 'Today');
  assert.equal(formatEventDateLabel('2026-12-15', now), 'Tomorrow');
  assert.match(formatEventDateLabel('2027-06-20', now), /2027/);

  assert.equal(formatStopwatchTime(65430), '01:05.43');
});

test('parseVoiceConfirmationCommand parses voice confirmations and cancellations', () => {
  assert.equal(parseVoiceConfirmationCommand('Yes'), 'confirm');
  assert.equal(parseVoiceConfirmationCommand('Call'), 'confirm');
  assert.equal(parseVoiceConfirmationCommand('Send'), 'confirm');
  assert.equal(parseVoiceConfirmationCommand('Send message'), 'confirm');
  assert.equal(parseVoiceConfirmationCommand('Jarvis, confirm!'), 'confirm');
  assert.equal(parseVoiceConfirmationCommand('Cancel'), 'cancel');
  assert.equal(parseVoiceConfirmationCommand('No'), 'cancel');
  assert.equal(parseVoiceConfirmationCommand('Set alarm for 6 AM'), null);
});

test('getContactInitials and toContactProfile build normalized profile cards', () => {
  assert.equal(getContactInitials('Mom'), 'MO');
  assert.equal(getContactInitials('Aarav Mehta'), 'AM');
  assert.equal(getContactInitials('+919876543210'), '#');

  const profile = toContactProfile({
    name: 'Mom',
    label: 'MOM',
    phone: '9876543210',
    email: 'mom@example.com',
  });
  assert.equal(profile.name, 'Mom');
  assert.equal(profile.label, 'MOM');
  assert.equal(profile.phones[0]?.number, '+919876543210');
  assert.equal(profile.email, 'mom@example.com');
});

test('parseLocalCommand handles answer call, mute, speaker on/off, end call, and WhatsApp drafting', () => {
  const answer = parseLocalCommand('Jarvis answer the call', baseContext);
  assert.equal(answer?.actionType, 'CALL_CONTROL');
  assert.equal(answer?.payload?.callControlAction, 'answer');

  const mute = parseLocalCommand('Mute', baseContext);
  assert.equal(mute?.actionType, 'CALL_CONTROL');
  assert.equal(mute?.payload?.callControlAction, 'mute');

  const spkOn = parseLocalCommand('Speaker on', baseContext);
  assert.equal(spkOn?.actionType, 'CALL_CONTROL');
  assert.equal(spkOn?.payload?.callControlAction, 'speaker_on');

  const spkOff = parseLocalCommand('Speaker off', baseContext);
  assert.equal(spkOff?.actionType, 'CALL_CONTROL');
  assert.equal(spkOff?.payload?.callControlAction, 'speaker_off');

  const endCall = parseLocalCommand('End call', baseContext);
  assert.equal(endCall?.actionType, 'CALL_CONTROL');
  assert.equal(endCall?.payload?.callControlAction, 'end');

  const msgPlan = parseLocalCommand('Message Mom: On my way', baseContext);
  assert.equal(msgPlan?.actionType, 'DRAFT_MESSAGE');
  assert.equal(msgPlan?.requiresConfirmation, true);
  assert.equal(msgPlan?.payload?.contactQuery, 'Mom');
  assert.equal(msgPlan?.payload?.messageBody, 'On my way');

  const waChatPlan = parseLocalCommand('WhatsApp Rahul', baseContext);
  assert.equal(waChatPlan?.actionType, 'DRAFT_MESSAGE');
  assert.equal(waChatPlan?.requiresConfirmation, true);
  assert.equal(waChatPlan?.payload?.contactQuery, 'Rahul');
});

test('parseLocalCommand handles Hinglish Personal AI commands cleanly', () => {
  const intro = parseLocalCommand('Jarvis tum kya kar sakte ho?', baseContext);
  assert.equal(intro?.actionType, 'SPEAK_ONLY');
  assert.match(intro?.resultText ?? '', /personal AI assistant/i);

  const kalAlarm = parseLocalCommand('Jarvis kal subah 7 baje alarm laga do', baseContext);
  assert.equal(kalAlarm?.actionType, 'SET_ALARM');
  assert.equal(kalAlarm?.payload?.alarmHour, 7);
  assert.equal(kalAlarm?.payload?.alarmMinute, 0);
  assert.equal(kalAlarm?.payload?.alarmDaysLabel, 'Tomorrow');
  assert.equal(kalAlarm?.resultText, 'Alarm set for tomorrow at 7 AM.');

  const ytOpen = parseLocalCommand('Jarvis YouTube kholo', baseContext);
  assert.equal(ytOpen?.actionType, 'OPEN_APP');
  assert.equal(ytOpen?.payload?.url, 'https://www.youtube.com');

  const songPlay = parseLocalCommand('Jarvis song play karo', baseContext);
  assert.equal(songPlay?.actionType, 'PLAY_MUSIC');

  const noteLikho = parseLocalCommand('Jarvis note likho Buy Physics book', baseContext);
  assert.equal(noteLikho?.actionType, 'ADD_NOTE');
  assert.equal(noteLikho?.payload?.noteText, 'Buy Physics book');

  const tasksToday = parseLocalCommand('Jarvis aaj ke tasks batao', baseContext);
  assert.equal(tasksToday?.actionType, 'READ_TASKS');

  const studyMode = parseLocalCommand('Jarvis start study mode', baseContext);
  assert.equal(studyMode?.actionType, 'START_STUDY_MODE');
  assert.equal(studyMode?.payload?.workflowSteps?.length, 4);

  const yaadRakhna = parseLocalCommand('Jarvis yaad rakhna mera favorite browser Chrome hai', baseContext);
  assert.equal(yaadRakhna?.actionType, 'SAVE_PREFERENCE');
  assert.equal(yaadRakhna?.requiresConfirmation, false);
  assert.equal(yaadRakhna?.payload?.preferenceKey, 'Favorite browser');
  assert.equal(yaadRakhna?.payload?.preferenceValue, 'Chrome');
  assert.equal(yaadRakhna?.payload?.memoryCategory, 'favorite_apps');

  const sensitiveYaad = parseLocalCommand('Jarvis remember my bank password is secret123', baseContext);
  assert.equal(sensitiveYaad?.actionType, 'SAVE_PREFERENCE');
  assert.equal(sensitiveYaad?.requiresConfirmation, true);
});


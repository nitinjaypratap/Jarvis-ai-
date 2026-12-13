import type { IntentCategory, PredefinedMacro } from '../../types/alto';

type CompactMacroRow = [
  number,
  string,
  string,
  string,
  string,
  IntentCategory,
  string | null,
  Record<string, string | number | boolean>,
  number,
];

function buildSlot10Rows(): CompactMacroRow[] {
  const core: CompactMacroRow[] = [
    [901, 'Cross-App Autonomous Pipelines', 'Extract OTP from SMS {sender_filter} and paste into active field', 'com.altoai.agent', 'Read latest SMS matching {sender_filter}, extract 4-8 digit OTP regex, and inject into focused EditText.', 'PREDEFINED_MACRO', 'OTP grabbed and pasted. Zero typing needed.', { sender_filter: '{sender_filter}', target_field_node_id: '{target_field_node_id}' }, 200],
    [902, 'Cross-App Autonomous Pipelines', 'Take screenshot, extract text, and send to {contact_name} on WhatsApp', 'com.altoai.agent', 'Capture screen text tree/OCR -> Launch com.whatsapp -> Send extracted summary to {contact_name}.', 'PREDEFINED_MACRO', 'Screen captured and sent to {contact_name}.', { contact_name: '{contact_name}' }, 250],
    [903, 'Cross-App Autonomous Pipelines', 'Share currently playing YouTube link to {contact_name} on WhatsApp', 'com.altoai.agent', 'YouTube Share -> Copy link -> Launch WhatsApp -> Paste and send to {contact_name}.', 'PREDEFINED_MACRO', 'YouTube link sent to {contact_name}.', { contact_name: '{contact_name}' }, 250],
    [904, 'Cross-App Autonomous Pipelines', 'Call {contact_name} and if unanswered send WhatsApp message {fallback_message}', 'com.altoai.agent', 'Place cellular call to {contact_name}; on no-answer timeout, switch to WhatsApp and send {fallback_message}.', 'PREDEFINED_MACRO', 'Calling {contact_name}, WhatsApp fallback armed.', { contact_name: '{contact_name}', fallback_message: '{fallback_message}' }, 300],
    [905, 'Cross-App Autonomous Pipelines', 'Enable Focus Lockdown mode with DND and silent ringer', 'com.altoai.agent', 'Set DND ON -> Ringer SILENT -> Lower brightness -> Close distracting apps.', 'PREDEFINED_MACRO', 'Focus lockdown active. No distractions.', {}, 200],
    [906, 'Cross-App Autonomous Pipelines', 'Open split-screen YouTube and WhatsApp side by side', 'com.altoai.agent', 'Launch YouTube -> Trigger Recents split-screen -> Select WhatsApp in bottom pane.', 'PREDEFINED_MACRO', 'Split-screen YouTube + WhatsApp ready.', {}, 250],
    [907, 'Cross-App Autonomous Pipelines', 'Switch Vivo T3x 5G to Gaming Mode with 120Hz and max volume', 'com.altoai.agent', 'Set 120Hz refresh -> Boost media volume -> Launch Game Turbo overlay.', 'PREDEFINED_MACRO', 'Vivo T3x 5G Gaming Mode armed.', {}, 200],
    [908, 'Cross-App Autonomous Pipelines', 'Morning briefing: read battery, time, and latest unread notifications', 'com.altoai.agent', 'Pull Notification shade -> Parse top unread alerts + battery% -> Speak concise Grok summary.', 'PREDEFINED_MACRO', 'Morning briefing incoming.', {}, 200],
    [909, 'Cross-App Autonomous Pipelines', 'Send current location text to {contact_name} on WhatsApp', 'com.altoai.agent', 'Open WhatsApp chat {contact_name} -> Attachment -> Location -> Send current GPS pin.', 'PREDEFINED_MACRO', 'Live location sent to {contact_name}.', { contact_name: '{contact_name}' }, 250],
    [910, 'Cross-App Autonomous Pipelines', 'Optimize Vivo background persistence and battery exemption check', 'com.altoai.agent', 'Verify Foreground HUD service, WakeLock state, and Unrestricted battery optimization.', 'PREDEFINED_MACRO', 'Background survival verified.', {}, 150],
  ];

  const topics: Array<[string, string, string]> = [
    ['Multi-App Automation Chains', 'Copy clipboard URL and open in Chrome', 'Read clipboard URI -> Launch com.android.chrome -> Navigate URL.'],
    ['Multi-App Automation Chains', 'Read current screen text aloud via TTS', 'Traverse rootInActiveWindow visible TextViews and speak concise digest.'],
    ['Multi-App Automation Chains', 'Mute all media and switch to work DND profile', 'Drop MEDIA volume to 0%, turn on DND, and enable work notifications only.'],
    ['Multi-App Automation Chains', 'Open Poshan Tracker and verify center status before sync', 'Launch com.poshantracker -> Check Daily Tracking -> Sync SQLite queue.'],
    ['Multi-App Automation Chains', 'Backup WhatsApp chats then toggle Wi-Fi off', 'Trigger WhatsApp local backup -> Wait completion -> Disable Wi-Fi radio.'],
    ['Multi-App Automation Chains', 'Translate selected screen text via neural engine', 'Capture visible screen nodes -> Translate to Hindi/English -> Speak translation.'],
    ['Multi-App Automation Chains', 'Clear recents stack except Alto AI HUD', 'Trigger GLOBAL_RECENTS -> Clear non-pinned background apps.'],
    ['Multi-App Automation Chains', 'Night routine: set alarm {alarm_time} and turn on Eye Protection', 'Open Clock -> Set alarm {alarm_time} -> Enable Funtouch OS Eye Protection.'],
    ['Multi-App Automation Chains', 'Navigate home in Google Maps and announce ETA', 'Launch com.google.android.apps.maps -> Start Home route -> Speak ETA.'],
    ['Multi-App Automation Chains', 'Emergency battery saver: 60Hz, 20% brightness, disable hotspot', 'Set refresh rate 60Hz -> Dim screen -> Disable Hotspot and Bluetooth.'],
  ];

  const rows: CompactMacroRow[] = [...core];
  let id = 911;
  while (id <= 1000) {
    const [group, baseCmd, baseThought] = topics[(id - 911) % topics.length];
    const variant = Math.floor((id - 911) / topics.length) + 1;
    const cmd = variant === 1 ? baseCmd : `${baseCmd} (chain ${variant})`;
    const args: Record<string, string | number | boolean> = {};
    if (cmd.includes('{alarm_time}')) args.alarm_time = '{alarm_time}';
    rows.push([
      id,
      group,
      cmd,
      'com.altoai.agent',
      baseThought,
      'PREDEFINED_MACRO',
      `Pipeline #${id} completed.`,
      args,
      200,
    ]);
    id++;
  }
  return rows;
}

export const SLOT10_MACROS: PredefinedMacro[] = buildSlot10Rows().map((row) => ({
  id: row[0],
  slot: 10,
  slotLabel: 'Slot 10: Cross-App Pipelines',
  group: row[1],
  command: row[2],
  packageName: row[3],
  thoughtProcess: row[4],
  intentCategory: row[5],
  spokenResponse: row[6],
  args: row[7],
  delayAfterMs: row[8],
}));

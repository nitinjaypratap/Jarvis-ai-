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

function buildSlot9Rows(): CompactMacroRow[] {
  const core: CompactMacroRow[] = [
    [801, 'Facebook & Messenger', 'Send Facebook Messenger chat to {recipient_name} saying {message_text}', 'com.facebook.orca', 'Open Messenger -> Search {recipient_name} -> Input {message_text} -> Tap Send.', 'PREDEFINED_MACRO', 'Messenger ping sent to {recipient_name}.', { recipient_name: '{recipient_name}', message_text: '{message_text}' }, 200],
    [802, 'Facebook & Messenger', 'Publish Facebook status update {post_text}', 'com.facebook.katana', "Tap 'What's on your mind?' composer -> Input {post_text} -> Tap Post.", 'PREDEFINED_MACRO', 'Facebook status published.', { post_text: '{post_text}', privacy: 'FRIENDS' }, 250],
    [803, 'Facebook & Messenger', 'React {reaction_type} to active Facebook post', 'com.facebook.katana', 'Long-press Like button to expand reaction tray and tap {reaction_type}.', 'PREDEFINED_MACRO', 'Reacted with {reaction_type}.', { reaction_type: '{reaction_type}' }, 150],
    [804, 'Facebook & Messenger', 'Search Facebook Marketplace for {item_query}', 'com.facebook.katana', 'Tap Marketplace tab -> Tap search field -> Input {item_query} -> Enter.', 'PREDEFINED_MACRO', 'Searching Marketplace for {item_query}.', { item_query: '{item_query}' }, 200],
    [805, 'Facebook & Messenger', 'Accept pending Facebook friend request from {person_name}', 'com.facebook.katana', 'Open Friends tab -> Locate {person_name} -> Tap Confirm button.', 'PREDEFINED_MACRO', 'Friend request accepted.', { person_name: '{person_name}' }, 160],
    [806, 'Facebook & Messenger', 'Open Facebook Watch videos feed', 'com.facebook.katana', 'Tap Video/Watch tab icon in Facebook top navigation bar.', 'PREDEFINED_MACRO', 'Opening Facebook Video feed.', {}, 150],
    [807, 'Facebook & Messenger', 'Voice call {recipient_name} on Messenger', 'com.facebook.orca', 'Open thread for {recipient_name} -> Tap top-right phone call icon.', 'PREDEFINED_MACRO', 'Calling {recipient_name} on Messenger.', { recipient_name: '{recipient_name}' }, 200],
    [808, 'Facebook & Messenger', 'Video call {recipient_name} on Messenger', 'com.facebook.orca', 'Open thread for {recipient_name} -> Tap video camera icon.', 'PREDEFINED_MACRO', 'Starting Messenger video call.', { recipient_name: '{recipient_name}' }, 200],
    [809, 'Facebook & Messenger', 'Scroll Facebook News Feed down', 'com.facebook.katana', 'Execute smooth scroll swipe (540,1800 -> 540,450) on feed.', 'PREDEFINED_MACRO', 'Scrolling Facebook feed.', {}, 150],
    [810, 'Facebook & Messenger', 'Share active Facebook post to {group_name}', 'com.facebook.katana', 'Tap Share -> Share to a group -> Select {group_name} -> Post.', 'PREDEFINED_MACRO', 'Post shared to {group_name}.', { group_name: '{group_name}' }, 220],
  ];

  const topics: Array<[string, string, string, string]> = [
    ['Facebook Feed & Groups', 'Open Facebook Groups tab', 'com.facebook.katana', 'Tap Groups shortcut tab -> View recent group updates.'],
    ['Facebook Feed & Groups', 'Open Facebook Notifications bell', 'com.facebook.katana', 'Tap Notifications bell icon on top navigation bar.'],
    ['Facebook Feed & Groups', 'Leave comment {comment_text} on Facebook post', 'com.facebook.katana', 'Tap Comment button -> Focus input -> Inject {comment_text} -> Send.'],
    ['Facebook Feed & Groups', 'Save Facebook post for later', 'com.facebook.katana', 'Tap post 3-dots menu -> Tap Save post.'],
    ['Messenger Automation', 'Send thumbs-up sticker in Messenger', 'com.facebook.orca', 'Tap blue thumbs-up button in Messenger bottom-right bar.'],
    ['Messenger Automation', 'Mute Messenger conversation notifications', 'com.facebook.orca', 'Open thread info -> Tap Mute -> Choose duration.'],
    ['Messenger Automation', 'Search Messenger messages for {keyword}', 'com.facebook.orca', 'Tap Messenger top search bar -> Input {keyword}.'],
    ['Messenger Automation', 'Mark all Messenger threads read', 'com.facebook.orca', 'Navigate to unread threads filter and clear badges.'],
    ['Messenger Automation', 'Send voice note in Messenger chat', 'com.facebook.orca', 'Press and hold Messenger mic button for recording duration.'],
    ['Messenger Automation', 'Open Messenger chat heads settings', 'com.facebook.orca', 'Open Messenger profile -> Bubbles/Chat heads -> Toggle state.'],
  ];

  const rows: CompactMacroRow[] = [...core];
  let id = 811;
  while (id <= 900) {
    const [group, baseCmd, pkg, baseThought] = topics[(id - 811) % topics.length];
    const variant = Math.floor((id - 811) / topics.length) + 1;
    const cmd = variant === 1 ? baseCmd : `${baseCmd} (#${variant})`;
    const args: Record<string, string | number | boolean> = {};
    if (cmd.includes('{comment_text}')) args.comment_text = '{comment_text}';
    if (cmd.includes('{keyword}')) args.keyword = '{keyword}';
    rows.push([
      id,
      group,
      cmd,
      pkg,
      baseThought,
      'PREDEFINED_MACRO',
      `Facebook/Messenger macro #${id} executed.`,
      args,
      160,
    ]);
    id++;
  }
  return rows;
}

export const SLOT9_MACROS: PredefinedMacro[] = buildSlot9Rows().map((row) => ({
  id: row[0],
  slot: 9,
  slotLabel: 'Slot 9: Facebook & Messenger',
  group: row[1],
  command: row[2],
  packageName: row[3],
  thoughtProcess: row[4],
  intentCategory: row[5],
  spokenResponse: row[6],
  args: row[7],
  delayAfterMs: row[8],
}));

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

function buildSlot8Rows(): CompactMacroRow[] {
  const core: CompactMacroRow[] = [
    [701, 'Instagram Direct & Reels', 'Send Instagram DM to {target_username} saying {message_text}', 'com.instagram.android', 'Open Instagram DM inbox -> Search {target_username} -> Inject {message_text} -> Send.', 'PREDEFINED_MACRO', 'DM slid to {target_username}.', { target_username: '{target_username}', message_text: '{message_text}' }, 200],
    [702, 'Instagram Direct & Reels', 'Swipe to next Instagram Reel', 'com.instagram.android', 'Execute vertical swipe (540,1850 -> 540,350) to advance Reels feed.', 'PREDEFINED_MACRO', 'Next Reel loaded.', {}, 150],
    [703, 'Instagram Direct & Reels', 'Double tap to like current Reel or Post', 'com.instagram.android', 'Dispatch double-tap gesture at viewport center (540, 1180).', 'PREDEFINED_MACRO', 'Reel liked.', {}, 100],
    [704, 'Instagram Direct & Reels', 'Post Instagram Story with caption {caption_text}', 'com.instagram.android', 'Open Story composer -> Pick latest media -> Add text {caption_text} -> Share.', 'PREDEFINED_MACRO', 'Posting your Story.', { caption_text: '{caption_text}' }, 250],
    [705, 'Instagram Direct & Reels', 'Open Instagram Reels tab', 'com.instagram.android', 'Tap Reels icon in Instagram bottom navigation bar.', 'PREDEFINED_MACRO', 'Opening Reels.', {}, 150],
    [706, 'Instagram Direct & Reels', 'Save current Reel to collection', 'com.instagram.android', 'Tap three-dots overflow menu on Reel -> Tap Save bookmark.', 'PREDEFINED_MACRO', 'Reel saved.', {}, 150],
    [707, 'Instagram Direct & Reels', 'Search Instagram profile or hashtag {query}', 'com.instagram.android', 'Tap Explore magnifying glass -> Tap search EditText -> Input {query} -> Enter.', 'PREDEFINED_MACRO', 'Searching Instagram for {query}.', { query: '{query}' }, 180],
    [708, 'Instagram Direct & Reels', 'Follow creator {target_username} on Instagram', 'com.instagram.android', 'Locate Follow button node on {target_username} profile and perform click.', 'PREDEFINED_MACRO', 'Followed {target_username}.', { target_username: '{target_username}' }, 150],
    [709, 'Instagram Direct & Reels', 'Post comment {comment_text} on active Reel', 'com.instagram.android', 'Tap comment bubble -> Focus comment field -> Input {comment_text} -> Post.', 'PREDEFINED_MACRO', 'Comment dropped.', { comment_text: '{comment_text}' }, 200],
    [710, 'Instagram Direct & Reels', 'Share active Reel to {target_username} in DM', 'com.instagram.android', 'Tap paper-plane Share icon -> Search {target_username} -> Tap Send.', 'PREDEFINED_MACRO', 'Reel sent to {target_username}.', { target_username: '{target_username}' }, 200],
  ];

  const topics: Array<[string, string, string]> = [
    ['Stories & Feed Interactions', 'Swipe back to previous Instagram Reel', 'Execute downward vertical swipe (540,420 -> 540,1820).'],
    ['Stories & Feed Interactions', 'Mute audio on current Instagram Reel', 'Tap single point on Reel video surface to toggle audio mute.'],
    ['Stories & Feed Interactions', 'Open Instagram DM notifications inbox', 'Tap Messenger/DM icon in top-right Home bar.'],
    ['Stories & Feed Interactions', 'Reply to Instagram Story with {reply_text}', 'Tap Send message bar at Story bottom -> Input {reply_text} -> Send.'],
    ['Stories & Feed Interactions', 'Switch Instagram account profile', 'Long-press profile tab in bottom-right -> Select secondary account.'],
    ['Stories & Feed Interactions', 'Open Instagram Saved collections', 'Profile -> Menu -> Saved -> View collections.'],
    ['Stories & Feed Interactions', 'Copy link of active Instagram post', 'Tap Share sheet -> Tap Copy link action.'],
    ['Stories & Feed Interactions', 'Pause current Instagram Story hold', 'Dispatch long-press hold on Story viewport.'],
    ['Stories & Feed Interactions', 'Jump to next friend Story', 'Tap right edge at (960, 1200) to skip Story.'],
    ['Stories & Feed Interactions', 'Check Instagram Activity likes and mentions', 'Tap Heart icon on Home top bar to inspect recent activity.'],
  ];

  const rows: CompactMacroRow[] = [...core];
  let id = 711;
  while (id <= 800) {
    const [group, baseCmd, baseThought] = topics[(id - 711) % topics.length];
    const variant = Math.floor((id - 711) / topics.length) + 1;
    const cmd = variant === 1 ? baseCmd : `${baseCmd} (#${variant})`;
    const args: Record<string, string | number | boolean> = {};
    if (cmd.includes('{reply_text}')) args.reply_text = '{reply_text}';
    rows.push([
      id,
      group,
      cmd,
      'com.instagram.android',
      baseThought,
      'PREDEFINED_MACRO',
      `Instagram action #${id} done.`,
      args,
      160,
    ]);
    id++;
  }
  return rows;
}

export const SLOT8_MACROS: PredefinedMacro[] = buildSlot8Rows().map((row) => ({
  id: row[0],
  slot: 8,
  slotLabel: 'Slot 8: Instagram Automation',
  group: row[1],
  command: row[2],
  packageName: row[3],
  thoughtProcess: row[4],
  intentCategory: row[5],
  spokenResponse: row[6],
  args: row[7],
  delayAfterMs: row[8],
}));

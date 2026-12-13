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

function buildSlot6Rows(): CompactMacroRow[] {
  const core: CompactMacroRow[] = [
    [501, 'Chess.com Board Vision & FEN', 'Capture Chess.com board state and convert to FEN', 'com.chess', 'Inspect live 8x8 board bounds on 1080x2408 viewport, map piece sprites, and serialize FEN.', 'PREDEFINED_MACRO', 'Board scanned, FEN locked in.', {}, 120],
    [502, 'Chess.com Board Vision & FEN', 'Analyze position {fen_string} at depth {depth_limit}', 'com.chess', 'Dispatch FEN string {fen_string} to Stockfish JNI worker at depth {depth_limit}.', 'PREDEFINED_MACRO', 'Crunching best lines.', { fen_string: '{fen_string}', depth_limit: '{depth_limit}' }, 200],
    [503, 'Chess.com Board Vision & FEN', 'Draw AR best move arrow from {from_square} to {to_square}', 'com.chess', 'Render Floating HUD vector arrow from {from_square} to {to_square} with evaluation badge.', 'PREDEFINED_MACRO', 'Killer move marked on screen.', { from_square: '{from_square}', to_square: '{to_square}', eval_score: '+1.8' }, 80],
    [504, 'Chess.com Board Vision & FEN', 'Auto-execute chess move from {from_square} to {to_square}', 'com.chess', 'Translate algebraic squares {from_square} and {to_square} into 1080x2408 board centers and dispatch drag gesture.', 'PREDEFINED_MACRO', 'Move played. Your turn is sorted.', { from_square: '{from_square}', to_square: '{to_square}' }, 150],
    [505, 'Chess.com Board Vision & FEN', 'Solve active Chess.com daily puzzle step', 'com.chess', 'Scan puzzle board FEN, compute forced mating/tactical move, and tap target square.', 'PREDEFINED_MACRO', 'Puzzle cracked.', {}, 200],
    [506, 'Chess.com Board Vision & FEN', 'Detect board orientation White or Black', 'com.chess', 'Check rank 1/8 coordinate labels along left/bottom edge to calibrate A1-H8 geometry.', 'PREDEFINED_MACRO', 'Board orientation calibrated.', {}, 100],
    [507, 'Chess.com Board Vision & FEN', 'Check for hanging pieces and blunder threat', 'com.chess', 'Evaluate tactical captures and warn if current piece under cursor drops material.', 'PREDEFINED_MACRO', 'Watch out, do not blunder that piece.', {}, 120],
    [508, 'Chess.com Board Vision & FEN', 'Promote pawn to Queen on {target_square}', 'com.chess', 'Drag pawn to {target_square} and tap Queen promotion modal icon.', 'PREDEFINED_MACRO', 'Queen promoted.', { target_square: '{target_square}' }, 180],
    [509, 'Chess.com Board Vision & FEN', 'Castle Kingside on Chess.com', 'com.chess', 'Select King on e1/e8 and tap g1/g8 to complete kingside castling.', 'PREDEFINED_MACRO', 'Castled safely.', {}, 140],
    [510, 'Chess.com Board Vision & FEN', 'Castle Queenside on Chess.com', 'com.chess', 'Select King on e1/e8 and tap c1/c8 to complete queenside castling.', 'PREDEFINED_MACRO', 'Queenside castle done.', {}, 140],
  ];

  const topics: Array<[string, string, string]> = [
    ['Openings & Game Modes', 'Start new {time_control} rated Chess.com match', 'Open Play tab -> Select {time_control} -> Tap Play.'],
    ['Openings & Game Modes', 'Query opening book name for current board', 'Lookup ECO opening signature for current move list.'],
    ['Openings & Game Modes', 'Suggest best response to {opening_name}', 'Evaluate main-line theoretical counter against {opening_name}.'],
    ['Openings & Game Modes', 'Launch Puzzle Rush survival mode', 'Navigate to Puzzles -> Tap Puzzle Rush -> Select Survival.'],
    ['Openings & Game Modes', 'Launch 3-minute Puzzle Battle', 'Navigate to Puzzles -> Tap Puzzle Battle -> Start queue.'],
    ['Clock & Match Controls', 'Enable premove sequence for {from_square} to {to_square}', 'Queue premove gesture from {from_square} to {to_square} under low-clock pressure.'],
    ['Clock & Match Controls', 'Offer draw to opponent', 'Tap match options menu -> Tap Draw -> Confirm dialog.'],
    ['Clock & Match Controls', 'Resign active Chess.com game', 'Tap match options menu -> Tap Resign -> Confirm resignation.'],
    ['Clock & Match Controls', 'Request rematch with opponent', 'Tap Rematch button on post-game modal.'],
    ['Clock & Match Controls', 'Run post-game Game Review analysis', 'Tap Game Review CTA on finished match summary screen.'],
    ['Clock & Match Controls', 'Read opponent remaining clock time', 'Inspect opponent timer TextView node and announce remaining seconds.'],
    ['Tactical Alerts & HUD', 'Toggle AR threat arrow overlay on HUD', 'Switch Floating HUD canvas arrow layer visibility state.'],
    ['Tactical Alerts & HUD', 'Highlight pinned pieces on board', 'Mark absolute and relative pins across ranks, files, and diagonals.'],
    ['Tactical Alerts & HUD', 'Highlight knight fork candidate squares', 'Scan L-jump intersections targeting King and Queen/Rook.'],
    ['Tactical Alerts & HUD', 'Inspect Stockfish top 3 candidate lines', 'Compute MultiPV=3 principal variations and summarize evaluations.'],
  ];

  const rows: CompactMacroRow[] = [...core];
  let id = 511;
  while (id <= 600) {
    const [group, baseCmd, baseThought] = topics[(id - 511) % topics.length];
    const variant = Math.floor((id - 511) / topics.length) + 1;
    const cmd = variant === 1 ? baseCmd : `${baseCmd} (preset ${variant})`;
    const args: Record<string, string | number | boolean> = {};
    if (cmd.includes('{time_control}')) args.time_control = '{time_control}';
    if (cmd.includes('{opening_name}')) args.opening_name = '{opening_name}';
    if (cmd.includes('{from_square}')) args.from_square = '{from_square}';
    if (cmd.includes('{to_square}')) args.to_square = '{to_square}';
    rows.push([
      id,
      group,
      cmd,
      'com.chess',
      baseThought,
      'PREDEFINED_MACRO',
      `Chess module #${id} ready.`,
      args,
      140,
    ]);
    id++;
  }
  return rows;
}

export const SLOT6_MACROS: PredefinedMacro[] = buildSlot6Rows().map((row) => ({
  id: row[0],
  slot: 6,
  slotLabel: 'Slot 6: Chess.com Vision & Stockfish',
  group: row[1],
  command: row[2],
  packageName: row[3],
  thoughtProcess: row[4],
  intentCategory: row[5],
  spokenResponse: row[6],
  args: row[7],
  delayAfterMs: row[8],
}));

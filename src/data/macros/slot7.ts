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

function buildSlot7Rows(): CompactMacroRow[] {
  const core: CompactMacroRow[] = [
    [601, 'Combat & Gloo Wall Macros', 'Deploy fast sit-up Gloo Wall immediately', 'com.dts.freefireth', 'Fire Crouch -> Select Gloo Wall slot -> Place Gloo Wall -> Stand touch array in < 70ms.', 'PREDEFINED_MACRO', 'Gloo wall down! Chill kar, cover le liya.', { trigger_source: 'INSTANT' }, 0],
    [602, 'Combat & Gloo Wall Macros', 'Execute rotational drag headshot at {drag_intensity_px}px', 'com.dts.freefireth', 'Dispatch smooth upward-arc swipe gesture of {drag_intensity_px}px from fire button.', 'PREDEFINED_MACRO', 'Drag shot fired!', { drag_intensity_px: '{drag_intensity_px}', angle_deg: 85 }, 50],
    [603, 'Combat & Gloo Wall Macros', 'Instant weapon quick-switch from slot {slot_from} to {slot_to}', 'com.dts.freefireth', 'Tap Quick Weapon Switch HUD button and trigger slide sprint.', 'PREDEFINED_MACRO', 'Weapon switched.', { slot_from: '{slot_from}', slot_to: '{slot_to}' }, 40],
    [604, 'Combat & Gloo Wall Macros', 'Auto-buy Clash Squad loadout {weapon_choice}', 'com.dts.freefireth', 'Open Clash Squad shop -> Tap {weapon_choice}, Level 2 Vest, and Helmet.', 'PREDEFINED_MACRO', 'Loadout geared up for Clash Squad.', { weapon_choice: '{weapon_choice}', buy_vest: true, buy_helm: true }, 120],
    [605, 'Combat & Gloo Wall Macros', 'Perform 360 sprint jump shot combo', 'com.dts.freefireth', 'Tap Jump + swipe camera sweep + tap Fire in rapid gesture chain.', 'PREDEFINED_MACRO', 'Jump shot executed.', {}, 60],
    [606, 'Combat & Gloo Wall Macros', 'Trigger fast medkit cancel animation', 'com.dts.freefireth', 'Tap Medkit -> Wait heal tick -> Tap sprint/weapon switch to cancel tail animation.', 'PREDEFINED_MACRO', 'Medkit animation canceled.', {}, 80],
    [607, 'Combat & Gloo Wall Macros', 'Quick-scope sniper fire and switch', 'com.dts.freefireth', 'Tap Scope -> Fire -> Quick-Switch to secondary weapon in 110ms.', 'PREDEFINED_MACRO', 'AWM quick-scope snapped.', {}, 60],
    [608, 'Combat & Gloo Wall Macros', 'Drop prone-fire surprise stance', 'com.dts.freefireth', 'Tap Prone button and hold Fire button gesture simultaneously.', 'PREDEFINED_MACRO', 'Prone-fire active.', {}, 50],
    [609, 'Combat & Gloo Wall Macros', 'Deploy double Gloo Wall 90-degree corner cover', 'com.dts.freefireth', 'Plant first Gloo Wall, swipe camera right 65deg, plant second Gloo Wall.', 'PREDEFINED_MACRO', 'Double Gloo cover set.', {}, 70],
    [610, 'Combat & Gloo Wall Macros', 'Fast grenade cook and throw timing', 'com.dts.freefireth', 'Select Frag Grenade -> Hold cook timer 1800ms -> Release arc.', 'PREDEFINED_MACRO', 'Frag cooked and thrown.', {}, 100],
  ];

  const topics: Array<[string, string, string]> = [
    ['Movement & Vehicle Stunts', 'Exit moving vehicle and snap shield cover', 'Tap Exit Vehicle button -> Immediate Crouch + Gloo Wall sequence.'],
    ['Movement & Vehicle Stunts', 'Auto-loot priority medkits and gloo walls', 'Swipe loot tray for Gloo Walls, Super Medkits, and AR ammo.'],
    ['Movement & Vehicle Stunts', 'Toggle Free Fire Sprint lock gesture', 'Swipe virtual joystick straight up to lock continuous sprint.'],
    ['Movement & Vehicle Stunts', 'Perform zig-zag rush dodge', 'Alternate lateral joystick swipe left/right while sprinting.'],
    ['Squad & Lobby Automation', 'Drop all spare ammo for teammate', 'Open backpack -> Tap ammo stack -> Tap Drop Half.'],
    ['Squad & Lobby Automation', 'Send quick tactical callout {callout_text}', 'Open in-game quick chat wheel -> Tap {callout_text}.'],
    ['Squad & Lobby Automation', 'Ready up in Clash Squad or BR lobby', 'Tap Start / Ready yellow button in lobby bottom-right corner.'],
    ['Squad & Lobby Automation', 'Accept squad invite from {player_name}', 'Tap incoming squad invite toast checkmark for {player_name}.'],
    ['Squad & Lobby Automation', 'Open Free Fire custom sensitivity panel', 'Tap Settings gear -> Sensitivity tab -> Calibrate Red Dot & General.'],
    ['Squad & Lobby Automation', 'Revive knocked teammate in range', 'Hold Help/Revive prompt button at HUD center-right.'],
    ['HUD & Vivo Ultra Game Mode', 'Switch Vivo Game Mode to Monster Performance', 'Swipe top-left Game Sidebar -> Select Monster / Esports Mode.'],
    ['HUD & Vivo Ultra Game Mode', 'Block incoming calls during Free Fire match', 'Enable Vivo Ultra Game Mode Reject Calls & Mute Notifications.'],
    ['HUD & Vivo Ultra Game Mode', 'Recalibrate 1080x2408 landscape HUD touch map', 'Rotate touch coordinate bounds to 2408x1080 landscape orientation.'],
  ];

  const rows: CompactMacroRow[] = [...core];
  let id = 611;
  while (id <= 700) {
    const [group, baseCmd, baseThought] = topics[(id - 611) % topics.length];
    const variant = Math.floor((id - 611) / topics.length) + 1;
    const cmd = variant === 1 ? baseCmd : `${baseCmd} (profile ${variant})`;
    const args: Record<string, string | number | boolean> = {};
    if (cmd.includes('{callout_text}')) args.callout_text = '{callout_text}';
    if (cmd.includes('{player_name}')) args.player_name = '{player_name}';
    rows.push([
      id,
      group,
      cmd,
      'com.dts.freefireth',
      baseThought,
      'PREDEFINED_MACRO',
      `Free Fire macro #${id} fired.`,
      args,
      60,
    ]);
    id++;
  }
  return rows;
}

export const SLOT7_MACROS: PredefinedMacro[] = buildSlot7Rows().map((row) => ({
  id: row[0],
  slot: 7,
  slotLabel: 'Slot 7: Garena Free Fire Combat',
  group: row[1],
  command: row[2],
  packageName: row[3],
  thoughtProcess: row[4],
  intentCategory: row[5],
  spokenResponse: row[6],
  args: row[7],
  delayAfterMs: row[8],
}));

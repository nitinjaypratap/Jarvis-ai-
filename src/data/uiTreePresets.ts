import type { AltoInputPayload, UiNodeSummary } from '../types/alto';

export interface UiTreePreset {
  id: string;
  label: string;
  appName: string;
  sampleCommand: string;
  payload: AltoInputPayload;
}

function node(
  id: string,
  text: string | null,
  content_desc: string | null,
  cls: string,
  left: number,
  top: number,
  right: number,
  bottom: number,
  clickable: boolean,
  editable = false,
): UiNodeSummary {
  return {
    id,
    text,
    content_desc,
    class: cls,
    bounds: { left, top, right, bottom },
    center: {
      x: Math.round((left + right) / 2),
      y: Math.round((top + bottom) / 2),
    },
    clickable,
    editable,
  };
}

export const UI_TREE_PRESETS: UiTreePreset[] = [
  {
    id: 'whatsapp-chat-list',
    label: 'WhatsApp — Chats Screen',
    appName: 'WhatsApp',
    sampleCommand: 'Filter unread chats and open search to find Mom',
    payload: {
      user_command: 'Filter unread chats and open search to find Mom',
      current_app_package: 'com.whatsapp',
      focused_activity: 'com.whatsapp.HomeActivity',
      ui_tree_summary: [
        node('com.whatsapp:id/menuitem_search', null, 'Search', 'android.widget.ImageButton', 852, 136, 960, 232, true),
        node('com.whatsapp:id/menuitem_overflow', null, 'More options', 'android.widget.ImageButton', 968, 136, 1064, 232, true),
        node('com.whatsapp:id/filter_all', 'All', 'All chats filter', 'android.widget.Button', 40, 260, 160, 340, true),
        node('com.whatsapp:id/filter_unread', 'Unread', 'Unread chats filter', 'android.widget.Button', 180, 260, 340, 340, true),
        node('com.whatsapp:id/filter_favorites', 'Favorites', 'Favorites filter', 'android.widget.Button', 360, 260, 560, 340, true),
        node('com.whatsapp:id/filter_groups', 'Groups', 'Groups filter', 'android.widget.Button', 580, 260, 740, 340, true),
        node('com.whatsapp:id/conversations_row_1', 'Mom', 'Chat with Mom, 2 unread messages', 'android.widget.LinearLayout', 32, 376, 1048, 564, true),
        node('com.whatsapp:id/conversations_row_2', 'Project Team', 'Group chat Project Team', 'android.widget.LinearLayout', 32, 576, 1048, 764, true),
        node('com.whatsapp:id/fab', null, 'New chat', 'android.widget.ImageButton', 880, 1980, 1032, 2132, true),
        node('com.whatsapp:id/tab_updates', 'Updates', 'Updates tab', 'android.widget.FrameLayout', 270, 2150, 540, 2270, true),
      ],
      device_context: {
        battery_pct: 85,
        is_charging: false,
        network: '5G_WIFI',
        time: '10:30 AM',
      },
      execution_history: [],
    },
  },
  {
    id: 'youtube-player',
    label: 'YouTube — Video Player',
    appName: 'YouTube',
    sampleCommand: 'Like current YouTube video and open comments section',
    payload: {
      user_command: 'Like current YouTube video and open comments section',
      current_app_package: 'com.google.android.youtube',
      focused_activity: 'com.google.android.apps.youtube.app.watchwhile.WatchWhileActivity',
      ui_tree_summary: [
        node('com.google.android.youtube:id/player_view', null, 'Video player surface', 'android.view.ViewGroup', 0, 110, 1080, 718, true),
        node('com.google.android.youtube:id/fullscreen_button', null, 'Enter fullscreen', 'android.widget.ImageView', 976, 614, 1064, 702, true),
        node('com.google.android.youtube:id/title', 'Android 14 Accessibility Automation Deep Dive', null, 'android.widget.TextView', 36, 748, 1044, 836, false),
        node('com.google.android.youtube:id/subscribe_button', 'Subscribe', 'Subscribe to channel', 'android.widget.Button', 780, 868, 1044, 956, true),
        node('com.google.android.youtube:id/like_button', '14K', 'Like this video', 'android.widget.Button', 36, 988, 224, 1076, true),
        node('com.google.android.youtube:id/dislike_button', 'Dislike', 'Dislike this video', 'android.widget.Button', 236, 988, 396, 1076, true),
        node('com.google.android.youtube:id/share_button', 'Share', 'Share video', 'android.widget.Button', 416, 988, 604, 1076, true),
        node('com.google.android.youtube:id/download_button', 'Download', 'Download video', 'android.widget.Button', 624, 988, 840, 1076, true),
        node('com.google.android.youtube:id/comments_entry_point', 'Comments 342', 'Open comments section', 'android.view.ViewGroup', 36, 1112, 1044, 1272, true),
      ],
      device_context: {
        battery_pct: 79,
        is_charging: true,
        network: '5G_WIFI',
        time: '02:15 PM',
      },
      execution_history: [],
    },
  },
  {
    id: 'poshan-daily-tracking',
    label: 'Poshan Tracker — Daily Tracking',
    appName: 'Poshan Tracker',
    sampleCommand: 'Mark Anganwadi Center AWC as Open today and submit',
    payload: {
      user_command: 'Mark Anganwadi Center AWC as Open today and submit',
      current_app_package: 'com.poshantracker',
      focused_activity: 'com.poshantracker.MainActivity',
      ui_tree_summary: [
        node('com.poshantracker:id/header_title', 'Daily Tracking', null, 'android.widget.TextView', 140, 140, 640, 220, false),
        node('com.poshantracker:id/radio_awc_open', 'Open', 'Mark AWC Open', 'android.widget.RadioButton', 72, 340, 500, 440, true),
        node('com.poshantracker:id/radio_awc_closed', 'Closed', 'Mark AWC Closed', 'android.widget.RadioButton', 560, 340, 1008, 440, true),
        node('com.poshantracker:id/accordion_attendance', 'Attendance / उपस्थिति', 'Expand Attendance', 'android.view.ViewGroup', 48, 520, 1032, 668, true),
        node('com.poshantracker:id/accordion_snacks', 'Morning Snacks / सुबह का नाश्ता', 'Expand Morning Snacks', 'android.view.ViewGroup', 48, 696, 1032, 844, true),
        node('com.poshantracker:id/accordion_hcm', 'HCM / पका हुआ भोजन', 'Expand Hot Cooked Meal', 'android.view.ViewGroup', 48, 872, 1032, 1020, true),
        node('com.poshantracker:id/accordion_activity', 'Activity / गतिविधि', 'Expand Activity', 'android.view.ViewGroup', 48, 1048, 1032, 1196, true),
        node('com.poshantracker:id/btn_submit', 'Submit / सुरक्षित करें', 'Submit Daily Tracking', 'android.widget.Button', 72, 1980, 1008, 2110, true),
      ],
      device_context: {
        battery_pct: 86,
        is_charging: false,
        network: '5G_VOLTE',
        time: '11:00 AM',
      },
      execution_history: [],
    },
  },
  {
    id: 'dialer-in-call',
    label: 'Phone Dialer — Active Call',
    appName: 'Phone Dialer',
    sampleCommand: 'Turn on speakerphone during call',
    payload: {
      user_command: 'Turn on speakerphone during call',
      current_app_package: 'com.google.android.dialer',
      focused_activity: 'com.android.incallui.InCallActivity',
      ui_tree_summary: [
        node('com.google.android.dialer:id/contactgrid_contact_name', 'Caller', null, 'android.widget.TextView', 180, 260, 900, 360, false),
        node('com.google.android.dialer:id/incall_mute', 'Mute', 'Mute microphone', 'android.widget.ToggleButton', 170, 1460, 370, 1640, true),
        node('com.google.android.dialer:id/incall_dialpad', 'Keypad', 'Open dialpad', 'android.widget.ToggleButton', 440, 1460, 640, 1640, true),
        node('com.google.android.dialer:id/incall_speaker', 'Speaker', 'Toggle speakerphone', 'android.widget.ToggleButton', 710, 1460, 910, 1640, true),
        node('com.google.android.dialer:id/incall_hold', 'Hold', 'Hold call', 'android.widget.ToggleButton', 440, 1680, 640, 1840, true),
        node('com.google.android.dialer:id/incall_end_call', null, 'End call', 'android.widget.ImageButton', 440, 1950, 640, 2150, true),
      ],
      device_context: {
        battery_pct: 74,
        is_charging: false,
        network: '5G_VOLTE',
        time: '05:10 PM',
      },
      execution_history: [],
    },
  },
  {
    id: 'settings-display',
    label: 'Android Settings — Display & Refresh Rate',
    appName: 'Settings',
    sampleCommand: 'Enable Eye Protection night shield and set screen refresh rate to 120 Hz',
    payload: {
      user_command: 'Enable Eye Protection night shield and set screen refresh rate to 120 Hz',
      current_app_package: 'com.android.settings',
      focused_activity: 'com.android.settings.DisplaySettings',
      ui_tree_summary: [
        node('com.android.settings:id/search_bar', 'Search settings', 'Search settings', 'android.widget.EditText', 48, 140, 1032, 250, true, true),
        node('com.android.settings:id/brightness_slider', null, 'Brightness level slider', 'android.widget.SeekBar', 64, 340, 1016, 430, true),
        node('com.android.settings:id/toggle_adaptive_brightness', 'Adaptive brightness', 'Adaptive brightness switch', 'android.widget.Switch', 48, 470, 1032, 600, true),
        node('com.android.settings:id/toggle_eye_protection', 'Eye Protection', 'Eye Protection night shield switch', 'android.widget.Switch', 48, 620, 1032, 750, true),
        node('com.android.settings:id/toggle_dark_theme', 'Dark theme', 'Dark theme switch', 'android.widget.Switch', 48, 770, 1032, 900, true),
        node('com.android.settings:id/pref_refresh_rate', 'Screen refresh rate', 'Screen refresh rate 120Hz', 'android.widget.LinearLayout', 48, 920, 1032, 1060, true),
      ],
      device_context: {
        battery_pct: 91,
        is_charging: false,
        network: '5G_WIFI',
        time: '08:45 PM',
      },
      execution_history: [],
    },
  },
  {
    id: 'free-fire-combat',
    label: 'Garena Free Fire — Live Combat HUD',
    appName: 'Free Fire',
    sampleCommand: 'Bhai Gloo wall daal jaldi, enemy samne hai!',
    payload: {
      user_command: 'Bhai Gloo wall daal jaldi, enemy samne hai!',
      current_app_package: 'com.dts.freefireth',
      focused_activity: 'com.dts.freefireth.FFMainActivity',
      ui_tree_summary: [
        node('ff_hud_gloo_wall', 'Gloo Wall (3)', 'Deploy Gloo Wall', 'android.view.View', 60, 1480, 240, 1660, true),
        node('ff_hud_crouch', 'Crouch', 'Crouch stance button', 'android.view.View', 760, 1780, 910, 1930, true),
        node('ff_hud_fire_primary', 'Fire', 'Primary Fire Button', 'android.view.View', 820, 1460, 1020, 1660, true),
        node('ff_hud_jump', 'Jump', 'Jump action button', 'android.view.View', 870, 1220, 1020, 1370, true),
        node('ff_hud_medkit', 'Medkit', 'Use Medkit', 'android.view.View', 60, 1720, 220, 1880, true),
      ],
      device_context: {
        battery_pct: 68,
        is_charging: false,
        network: '5G_WIFI',
        time: '09:20 PM',
      },
      execution_history: [],
    },
  },
  {
    id: 'chess-live-board',
    label: 'Chess.com — Live Match Board',
    appName: 'Chess.com',
    sampleCommand: 'Capture Chess.com board state and show best killer move',
    payload: {
      user_command: 'Capture Chess.com board state and show best killer move',
      current_app_package: 'com.chess',
      focused_activity: 'com.chess.splash.SplashActivity',
      ui_tree_summary: [
        node('com.chess:id/opponent_clock', '02:41', 'Opponent clock', 'android.widget.TextView', 780, 320, 1032, 410, false),
        node('com.chess:id/board_view', '8x8 Chess Board', 'Interactive chess board', 'android.view.View', 20, 440, 1060, 1480, true),
        node('com.chess:id/player_clock', '02:55', 'Your clock', 'android.widget.TextView', 780, 1510, 1032, 1600, false),
        node('com.chess:id/btn_options', 'Options', 'Match options', 'android.widget.Button', 48, 2060, 340, 2180, true),
        node('com.chess:id/btn_hint', 'Analyze', 'Open board analysis', 'android.widget.Button', 740, 2060, 1032, 2180, true),
      ],
      device_context: {
        battery_pct: 77,
        is_charging: false,
        network: '5G_WIFI',
        time: '10:05 PM',
      },
      execution_history: [],
    },
  },
  {
    id: 'instagram-reels',
    label: 'Instagram — Reels Feed',
    appName: 'Instagram',
    sampleCommand: 'Double tap to like current Reel and swipe to next Instagram Reel',
    payload: {
      user_command: 'Double tap to like current Reel and swipe to next Instagram Reel',
      current_app_package: 'com.instagram.android',
      focused_activity: 'com.instagram.mainactivity.InstagramMainActivity',
      ui_tree_summary: [
        node('com.instagram.android:id/clips_video_container', 'Reel Video', 'Active reel player', 'android.widget.FrameLayout', 0, 120, 1080, 2120, true),
        node('com.instagram.android:id/like_button', null, 'Like Reel', 'android.widget.ImageView', 930, 1460, 1044, 1574, true),
        node('com.instagram.android:id/comment_button', null, 'Comment on Reel', 'android.widget.ImageView', 930, 1600, 1044, 1714, true),
        node('com.instagram.android:id/direct_share_button', null, 'Share Reel via DM', 'android.widget.ImageView', 930, 1740, 1044, 1854, true),
      ],
      device_context: {
        battery_pct: 64,
        is_charging: false,
        network: '5G_VOLTE',
        time: '10:40 PM',
      },
      execution_history: [],
    },
  },
];

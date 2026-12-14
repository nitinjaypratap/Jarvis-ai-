export type WorkspaceTab = 'command' | 'productivity' | 'comms' | 'automation' | 'code';

export type TaskPriority = 'high' | 'medium' | 'low';

export interface JarvisTask {
  id: string;
  text: string;
  completed: boolean;
  priority: TaskPriority;
  dueLabel: string;
  createdAt: string;
}

export interface JarvisNote {
  id: string;
  title: string;
  text: string;
  category: string;
  createdAt: string;
}

export type RoutinePeriod = 'morning' | 'afternoon' | 'evening';

export interface JarvisRoutineItem {
  id: string;
  text: string;
  period: RoutinePeriod;
  completed: boolean;
  createdAt: string;
}

export interface JarvisAlarm {
  id: string;
  label: string;
  hour: number;
  minute: number;
  enabled: boolean;
  daysLabel: string;
  syncToGoogle?: boolean;
  googleEventId?: string;
  createdAt: string;
}

export interface JarvisTimer {
  id: string;
  label: string;
  durationSeconds: number;
  remainingSeconds: number;
  running: boolean;
  completed: boolean;
  createdAt: string;
}

export interface JarvisCalendarEvent {
  id: string;
  title: string;
  timeRange: string;
  dateLabel: string;
  dateIso?: string;
  location: string;
  notes: string;
  googleEventId?: string;
}

export interface GoogleSyncStatus {
  state: 'idle' | 'syncing' | 'synced' | 'error';
  message: string | null;
  lastSyncedAt: string | null;
  calendarPermission: 'unknown' | 'granted' | 'denied';
  tasksPermission: 'unknown' | 'granted' | 'denied';
  needsReauth?: boolean;
}

export interface JarvisPreference {
  id: string;
  key: string;
  value: string;
  createdAt: string;
}

export interface WorkflowStep {
  id: string;
  title: string;
  detail: string;
  status: 'pending' | 'running' | 'completed';
}

export interface JarvisWorkflow {
  id: string;
  title: string;
  goal: string;
  steps: WorkflowStep[];
  status: 'idle' | 'running' | 'completed';
  createdAt: string;
}

export interface JarvisNotification {
  id: string;
  app: string;
  sender: string;
  preview: string;
  timeLabel: string;
  unread: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'jarvis';
  text: string;
  actionSummary?: string;
  timestamp: string;
  source: 'local' | 'gemini' | 'system';
}

export interface ContactPhoneEntry {
  number: string;
  label?: string;
}

export interface ContactProfile {
  name: string;
  label?: string;
  phones: ContactPhoneEntry[];
  email?: string;
  photoUri?: string;
}

export interface ContactMatch {
  name: string;
  phone: string;
  label?: string;
  phones?: ContactPhoneEntry[];
  email?: string;
  photoUri?: string;
}

export interface ActiveCallSession {
  contactName: string;
  contactLabel?: string;
  phoneNumber: string;
  email?: string;
  photoUri?: string;
  channel: 'phone' | 'whatsapp_voice' | 'whatsapp_video';
  status: 'incoming' | 'dialing' | 'active' | 'ended';
  muted: boolean;
  onHold: boolean;
  speakerOn: boolean;
  startedAt: string;
  note?: string;
}

export interface ConsoleActivityEvent {
  id: string;
  kind:
    | 'incoming_call'
    | 'outgoing_call'
    | 'whatsapp_sent'
    | 'speaker'
    | 'mute'
    | 'call_answered'
    | 'call_ended'
    | 'contact_selected';
  title: string;
  detail: string;
  statusLabel: string;
  timestamp: string;
}

export interface DeviceHardwareSnapshot {
  platform: string;
  cpuModel: string;
  cpuCores: number;
  cpuUsageLabel: string;
  gpuRenderer: string;
  ramTotalMb: number | null;
  ramFreeMb: number | null;
  storageTotalGb: number | null;
  storageFreeGb: number | null;
  batteryLevel: number | null;
  batteryCharging: boolean;
  batteryTempC: number | null;
  camerasCount: number;
  microphonesCount: number;
  usbDevices: string[];
  bluetoothEnabled: boolean | null;
  bluetoothDevices: string[];
  wifiEnabled: boolean | null;
  wifiSsid: string | null;
  wifiSignalDbm: number | null;
  hotspotEnabled: boolean | null;
  networkInterfaces: Array<{ name: string; address: string }>;
  flashlightOn: boolean;
  volumePercent: number;
  notificationsPaused: boolean;
}

export type JarvisActionType =
  | 'NONE'
  | 'SPEAK_ONLY'
  | 'ADD_TASK'
  | 'READ_TASKS'
  | 'COMPLETE_TASK'
  | 'ADD_NOTE'
  | 'READ_NOTES'
  | 'SET_ALARM'
  | 'SET_TIMER'
  | 'ADD_EVENT'
  | 'OPEN_APP'
  | 'CLOSE_APP'
  | 'SEARCH_WEB'
  | 'SYSTEM_STATUS'
  | 'HARDWARE_STATUS'
  | 'DEVICE_CONTROL'
  | 'TELL_TIME'
  | 'TELL_DATE'
  | 'PLAY_MUSIC'
  | 'DRAFT_MESSAGE'
  | 'CALL_CONTACT'
  | 'WHATSAPP_CALL'
  | 'WHATSAPP_VIDEO_CALL'
  | 'CALL_CONTROL'
  | 'CREATE_WORKFLOW'
  | 'START_WORK_MODE'
  | 'SAVE_PREFERENCE'
  | 'FORGET_MEMORY'
  | 'READ_NOTIFICATIONS'
  | 'CONFIRM_SHUTDOWN'
  | 'CONFIRM_CLEAR_TASKS'
  | 'CONFIRM_CLEAR_NOTES'
  | 'CONFIRM_DANGEROUS_ACTION';

export interface JarvisActionPlan {
  acknowledgement: string;
  intendedAction: string;
  resultText: string;
  actionType: JarvisActionType;
  requiresConfirmation: boolean;
  confirmationPrompt?: string;
  payload?: {
    taskText?: string;
    taskNumber?: number;
    noteTitle?: string;
    noteText?: string;
    alarmHour?: number;
    alarmMinute?: number;
    alarmLabel?: string;
    timerSeconds?: number;
    timerLabel?: string;
    eventTitle?: string;
    eventTime?: string;
    appName?: string;
    url?: string;
    searchQuery?: string;
    recipient?: string;
    contactQuery?: string;
    phoneNumber?: string;
    platform?: 'whatsapp' | 'telegram' | 'email' | 'sms';
    messageBody?: string;
    workflowGoal?: string;
    workflowSteps?: Array<{ title: string; detail: string }>;
    preferenceKey?: string;
    preferenceValue?: string;
    forgetTarget?: string;
    deviceControlTarget?:
      | 'flashlight'
      | 'volume'
      | 'brightness'
      | 'wifi'
      | 'bluetooth'
      | 'hotspot'
      | 'mobile_data'
      | 'notifications'
      | 'camera'
      | 'microphone'
      | 'files';
    deviceControlAction?: 'on' | 'off' | 'up' | 'down' | 'set' | 'mute' | 'unmute' | 'connect' | 'disconnect' | 'scan' | 'status' | 'forget' | 'open';
    deviceControlValue?: string;
    hardwareTopic?: 'all' | 'battery' | 'cpu' | 'ram' | 'storage' | 'gpu' | 'usb' | 'bluetooth' | 'wifi' | 'hotspot' | 'camera_mic';
    callControlAction?: 'mute' | 'unmute' | 'hold' | 'resume' | 'speaker_on' | 'speaker_off' | 'end' | 'answer' | 'dial';
    dialNumber?: string;
  };
}

export interface PendingConfirmation {
  id: string;
  title: string;
  description: string;
  actionType:
    | 'CONFIRM_SHUTDOWN'
    | 'CONFIRM_CLEAR_TASKS'
    | 'CONFIRM_CLEAR_NOTES'
    | 'CONFIRM_DANGEROUS_ACTION'
    | 'CONFIRM_CALL'
    | 'CONFIRM_WHATSAPP_CALL'
    | 'CONFIRM_WHATSAPP_VIDEO_CALL'
    | 'LAUNCH_EXTERNAL_MESSAGE';
  contacts?: ContactMatch[];
  selectedContactIndex?: number;
  selectedPhoneIndex?: number;
  metadata?: {
    url?: string;
    label?: string;
    phoneNumber?: string;
    contactName?: string;
    contactLabel?: string;
    email?: string;
    photoUri?: string;
    channel?: 'phone' | 'whatsapp_voice' | 'whatsapp_video' | 'whatsapp' | 'telegram' | 'email' | 'sms';
    messageBody?: string;
  };
}

export interface JarvisWorkspaceState {
  tasks: JarvisTask[];
  routines: JarvisRoutineItem[];
  notes: JarvisNote[];
  alarms: JarvisAlarm[];
  timers: JarvisTimer[];
  events: JarvisCalendarEvent[];
  preferences: JarvisPreference[];
  workflows: JarvisWorkflow[];
  notifications: JarvisNotification[];
  messages: ChatMessage[];
}

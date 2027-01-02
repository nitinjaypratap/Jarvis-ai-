export type AppMode = 'home' | 'ai';

export type WorkspaceTab =
  | 'app_chat'
  | 'command'
  | 'brain'
  | 'voice'
  | 'productivity'
  | 'contacts'
  | 'whatsapp'
  | 'connectivity'
  | 'hardware'
  | 'automation'
  | 'memory'
  | 'activity'
  | 'commands'
  | 'settings'
  | 'home_studio'
  | 'screencast_guide'
  | 'code';

export type OrbState =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'reasoning'
  | 'thinking'
  | 'responding'
  | 'error';

export type JarvisFeelPhase =
  | 'Idle'
  | 'Listening'
  | 'Thinking'
  | 'Responding'
  | 'Executing'
  | 'Monitoring'
  | 'Waiting'
  | 'Error';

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
  /**
   * Absolute epoch ms the timer fires at while running. Remaining time is derived
   * from this rather than decremented per tick, so a countdown keeps losing real
   * time while the app is backgrounded and resolves correctly after a reload/reboot.
   */
  endsAtMs?: number | null;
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

export type MemoryLayer = 'short_term' | 'long_term' | 'ai_context';

export type MemoryCategory =
  | 'preference'
  | 'important_info'
  | 'favorite_apps'
  | 'custom_commands'
  | 'tasks'
  | 'notes'
  | 'conversation_summaries'
  | 'contact'
  | 'frequent_command'
  | 'favorite_song'
  | 'workflow'
  | 'shortcut'
  | 'context';

export interface MemoryEntry {
  id: string;
  layer: MemoryLayer;
  category: MemoryCategory;
  key: string;
  value: string;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export type AgentRole =
  | 'planner'
  | 'device'
  | 'communication'
  | 'productivity'
  | 'automation'
  | 'memory'
  | 'coordinator';

export interface AgentCollaborationStep {
  id: string;
  agent: AgentRole;
  agentLabel: string;
  summary: string;
  status: 'pending' | 'active' | 'completed';
  timestamp: string;
}

export interface WorkflowStep {
  id: string;
  title: string;
  detail: string;
  agent?: AgentRole;
  status: 'pending' | 'running' | 'completed';
}

export interface JarvisWorkflow {
  id: string;
  title: string;
  goal: string;
  steps: WorkflowStep[];
  status: 'idle' | 'running' | 'completed';
  aiGenerated?: boolean;
  createdAt: string;
}

export interface JarvisNotification {
  id: string;
  app: string;
  sender: string;
  preview: string;
  timeLabel: string;
  unread: boolean;
  notificationKey?: string;
  hasQuickReply?: boolean;
  chatKey?: string;
  timestamp?: number;
  isGroup?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'jarvis';
  text: string;
  actionSummary?: string;
  timestamp: string;
  source: 'local' | 'gemini' | 'system' | 'multi_brain';
  providerLabel?: string;
  latencyMs?: number;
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
  whatsappAvailable?: boolean;
  telegramHandle?: string;
}

export interface JarvisContact {
  id: string;
  platformContactId?: string;
  name: string;
  phone: string;
  phones?: ContactPhoneEntry[];
  label?: string;
  email?: string;
  photoUri?: string;
  whatsappAvailable: boolean;
  whatsappAvailability?: 'available' | 'unavailable' | 'unknown';
  telegramHandle?: string;
  favorite: boolean;
  lastContacted?: string;
  notes?: string;
  createdAt: string;
}

export interface ContactMatch {
  platformContactId?: string;
  name: string;
  phone: string;
  label?: string;
  phones?: ContactPhoneEntry[];
  email?: string;
  photoUri?: string;
  whatsappAvailable?: boolean;
  whatsappAvailability?: 'available' | 'unavailable' | 'unknown';
  telegramHandle?: string;
}

export interface WhatsAppChatThread {
  id: string;
  contactId?: string;
  contactName: string;
  phone: string;
  lastMessage: string;
  timeLabel: string;
  unreadCount: number;
  photoUri?: string;
}

export type RewriteTone = 'formal' | 'friendly' | 'short' | 'professional';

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

export type ActivityCategory = 'system' | 'voice' | 'automation' | 'comms' | 'brain';

export interface ActivityLogEntry {
  id: string;
  title: string;
  detail: string;
  category: ActivityCategory;
  status: 'success' | 'warning' | 'error' | 'info';
  timeLabel: string;
  createdAt: string;
}

export type AiBrainProviderId = 'gemini' | 'ollama' | 'lmstudio' | 'custom';

export type ReasoningMode = 'fast' | 'balanced' | 'deep' | 'multi_agent';

export interface BrainSettings {
  primaryBrain: AiBrainProviderId;
  fallbackBrain: AiBrainProviderId;
  offlineBrain: 'ollama' | 'local_rules';
  reasoningMode: ReasoningMode;
  memorySizeTokens: number;
  autoSmartRouting?: boolean;
  selectedModels: Record<AiBrainProviderId, string>;
}

export interface BrainTelemetry {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  lastLatencyMs: number | null;
  avgLatencyMs: number | null;
  requestCount: number;
  activeProviderUsed: string;
  online: boolean;
}

export type SttEngineId = 'vosk' | 'whisper' | 'google_stt' | 'web_speech';
export type TtsEngineId = 'edge_tts' | 'coqui_tts' | 'pyttsx3' | 'system_tts';

export interface VoiceSettings {
  wakeWordsEnabled: boolean;
  wakeWords: string[];
  offlineFirst: boolean;
  sttEngine: SttEngineId;
  ttsEngine: TtsEngineId;
  selectedMicId: string;
  selectedMicLabel: string;
  language: 'en-IN' | 'hi-IN';
  voiceOutputEnabled: boolean;
}

export interface VoiceTelemetry {
  state: 'idle' | 'listening' | 'processing' | 'speaking' | 'error';
  lastCommand: string;
  confidenceScore: number | null;
  voiceLatencyMs: number | null;
  availableMicrophones: Array<{ id: string; label: string }>;
}

export interface HotspotDevice {
  id: string;
  deviceName: string;
  ipAddress: string;
  macAddress: string;
  connectedSince: string;
  durationMinutes: number;
  dataUsageMb: number;
  blocked: boolean;
}

export interface WifiNetworkEntry {
  ssid: string;
  bssid: string;
  signalDbm: number;
  security: 'WPA3' | 'WPA2' | 'Open';
  frequencyBand: '5 GHz' | '2.4 GHz';
  saved: boolean;
  connected: boolean;
}

export interface SpeedTestResult {
  downloadMbps: number;
  pingMs: number;
  testedAt: string;
  serverLabel: string;
}

export interface SecurityGates {
  confirmCalls: boolean;
  confirmVideoCalls: boolean;
  confirmMessages: boolean;
  confirmFileDeletes: boolean;
  confirmShutdown: boolean;
  confirmPayments: boolean;
  confirmCriticalAutomation: boolean;
}

export interface JarvisSettingsState {
  operatorName: string;
  offlineModeForced: boolean;
  autoRefreshHardwareSec: number;
  developerMode: boolean;
  privacyStrictPii: boolean;
  notificationsEnabled: boolean;
  notificationsSound: boolean;
  automationAutoRunSafe: boolean;
  themeAccent?: 'electric_blue' | 'cyan' | 'purple';
  lastQuotaError?: string | null;
  securityGates: SecurityGates;
  brain: BrainSettings;
  voice: VoiceSettings;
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
  storageHealthLabel?: string;
  batteryLevel: number | null;
  batteryCharging: boolean;
  batteryTempC: number | null;
  cpuTempC?: number | null;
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
  brightnessPercent?: number;
  notificationsPaused: boolean;
  focusModeEnabled?: boolean;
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
  | 'READ_ALARMS'
  | 'REMOVE_ALARM'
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
  | 'START_CODING_MODE'
  | 'START_STUDY_MODE'
  | 'NAVIGATE_TAB'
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
    alarmDaysLabel?: string;
    timerSeconds?: number;
    timerLabel?: string;
    eventTitle?: string;
    eventTime?: string;
    appName?: string;
    url?: string;
    targetTab?: WorkspaceTab;
    searchQuery?: string;
    recipient?: string;
    contactQuery?: string;
    phoneNumber?: string;
    platform?: 'whatsapp' | 'telegram' | 'email' | 'sms';
    messageBody?: string;
    workflowGoal?: string;
    workflowSteps?: Array<{ title: string; detail: string; agent?: AgentRole }>;
    preferenceKey?: string;
    preferenceValue?: string;
    memoryCategory?: MemoryCategory;
    forgetTarget?: string;
    /** Spoken alarm identifier used by REMOVE_ALARM ("delete the gym alarm"). */
    alarmLabelQuery?: string;
    /** Direct alarm id when the workspace already resolved a unique match. */
    alarmId?: string;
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
    | 'LAUNCH_EXTERNAL_MESSAGE'
    | 'CONFIRM_UNIVERSAL_ACTION';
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
    whatsappAvailable?: boolean;
    channel?: 'phone' | 'whatsapp_voice' | 'whatsapp_video' | 'whatsapp' | 'telegram' | 'email' | 'sms';
    messageBody?: string;
    universalRequest?: import('../utils/universalAutomation').UniversalAppActionRequest;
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
  memories: MemoryEntry[];
  contacts: JarvisContact[];
  whatsappThreads: WhatsAppChatThread[];
  workflows: JarvisWorkflow[];
  notifications: JarvisNotification[];
  activities: ActivityLogEntry[];
  messages: ChatMessage[];
}

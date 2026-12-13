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

export interface JarvisAlarm {
  id: string;
  label: string;
  hour: number;
  minute: number;
  enabled: boolean;
  daysLabel: string;
  createdAt: string;
}

export interface JarvisCalendarEvent {
  id: string;
  title: string;
  timeRange: string;
  dateLabel: string;
  location: string;
  notes: string;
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

export type JarvisActionType =
  | 'NONE'
  | 'SPEAK_ONLY'
  | 'ADD_TASK'
  | 'READ_TASKS'
  | 'COMPLETE_TASK'
  | 'ADD_NOTE'
  | 'READ_NOTES'
  | 'SET_ALARM'
  | 'ADD_EVENT'
  | 'OPEN_APP'
  | 'CLOSE_APP'
  | 'SEARCH_WEB'
  | 'SYSTEM_STATUS'
  | 'TELL_TIME'
  | 'TELL_DATE'
  | 'PLAY_MUSIC'
  | 'DRAFT_MESSAGE'
  | 'CREATE_WORKFLOW'
  | 'SAVE_PREFERENCE'
  | 'READ_NOTIFICATIONS'
  | 'CONFIRM_SHUTDOWN'
  | 'CONFIRM_CLEAR_TASKS'
  | 'CONFIRM_CLEAR_NOTES';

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
    eventTitle?: string;
    eventTime?: string;
    appName?: string;
    url?: string;
    searchQuery?: string;
    recipient?: string;
    platform?: 'whatsapp' | 'telegram' | 'email';
    messageBody?: string;
    workflowGoal?: string;
    workflowSteps?: Array<{ title: string; detail: string }>;
    preferenceKey?: string;
    preferenceValue?: string;
  };
}

export interface PendingConfirmation {
  id: string;
  title: string;
  description: string;
  actionType: 'CONFIRM_SHUTDOWN' | 'CONFIRM_CLEAR_TASKS' | 'CONFIRM_CLEAR_NOTES' | 'LAUNCH_EXTERNAL_MESSAGE';
  metadata?: {
    url?: string;
    label?: string;
  };
}

export interface JarvisWorkspaceState {
  tasks: JarvisTask[];
  notes: JarvisNote[];
  alarms: JarvisAlarm[];
  events: JarvisCalendarEvent[];
  preferences: JarvisPreference[];
  workflows: JarvisWorkflow[];
  notifications: JarvisNotification[];
  messages: ChatMessage[];
}

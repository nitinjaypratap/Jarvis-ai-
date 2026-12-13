import type { JarvisWorkspaceState } from '../types/jarvis';

export const INITIAL_WORKSPACE_STATE: JarvisWorkspaceState = {
  tasks: [
    {
      id: 'task-1',
      text: 'Finalize Q4 product launch checklist',
      completed: false,
      priority: 'high',
      dueLabel: 'Today · 11:00 AM',
      createdAt: '2026-12-13T07:30:00Z',
    },
    {
      id: 'task-2',
      text: 'Reply to client architecture review email',
      completed: false,
      priority: 'medium',
      dueLabel: 'Today · 2:30 PM',
      createdAt: '2026-12-13T08:00:00Z',
    },
    {
      id: 'task-3',
      text: 'Evening workout & hydration check',
      completed: false,
      priority: 'low',
      dueLabel: 'Today · 6:00 PM',
      createdAt: '2026-12-13T08:15:00Z',
    },
  ],
  notes: [
    {
      id: 'note-1',
      title: 'Meeting Takeaways',
      text: 'Focus on voice latency under 500ms and require explicit confirmation before destructive system operations.',
      category: 'Engineering',
      createdAt: '2026-12-13T07:45:00Z',
    },
    {
      id: 'note-2',
      title: 'Workout Routine',
      text: '45 min strength circuit followed by 15 min Zone 2 cardio. Preferred playlist: High-Tempo Instrumental.',
      category: 'Personal',
      createdAt: '2026-12-12T18:20:00Z',
    },
  ],
  alarms: [
    {
      id: 'alarm-1',
      label: 'Morning Briefing',
      hour: 6,
      minute: 0,
      enabled: true,
      daysLabel: 'Weekdays',
      createdAt: '2026-12-13T06:00:00Z',
    },
    {
      id: 'alarm-2',
      label: 'Deep Work Block',
      hour: 9,
      minute: 30,
      enabled: false,
      daysLabel: 'Daily',
      createdAt: '2026-12-13T06:00:00Z',
    },
  ],
  events: [
    {
      id: 'event-1',
      title: 'Engineering Standup',
      timeRange: '10:00 AM – 10:30 AM',
      dateLabel: 'Today',
      location: 'Video Call',
      notes: 'Review sprint deliverables and deployment status.',
    },
    {
      id: 'event-2',
      title: 'Design & UX Critique',
      timeRange: '3:00 PM – 4:00 PM',
      dateLabel: 'Today',
      location: 'Studio Room B',
      notes: 'Inspect desktop and mobile layouts.',
    },
  ],
  preferences: [
    {
      id: 'pref-1',
      key: 'Preferred Music Playlist',
      value: 'High-Tempo Workout Instrumental on YouTube',
      createdAt: '2026-12-13T06:00:00Z',
    },
    {
      id: 'pref-2',
      key: 'Response Style',
      value: 'Concise acknowledgement, clear action, next step',
      createdAt: '2026-12-13T06:00:00Z',
    },
  ],
  workflows: [
    {
      id: 'wf-morning',
      title: 'Morning Executive Briefing',
      goal: 'Prepare daily schedule, pending tasks, and unread messages',
      status: 'idle',
      createdAt: '2026-12-13T06:00:00Z',
      steps: [
        { id: 's-1', title: 'Review calendar schedule', detail: 'Summarize today’s meetings and time blocks', status: 'pending' },
        { id: 's-2', title: 'Audit priority tasks', detail: 'Surface high-priority items due today', status: 'pending' },
        { id: 's-3', title: 'Scan unread notifications', detail: 'Check WhatsApp, Telegram, and Email alerts', status: 'pending' },
      ],
    },
    {
      id: 'wf-focus',
      title: 'Deep Focus Session',
      goal: 'Eliminate distractions and launch 50-minute coding sprint',
      status: 'idle',
      createdAt: '2026-12-13T06:00:00Z',
      steps: [
        { id: 'f-1', title: 'Queue focus playlist', detail: 'Open instrumental focus track', status: 'pending' },
        { id: 'f-2', title: 'Lock primary task', detail: 'Pin top pending task to active focus slot', status: 'pending' },
        { id: 'f-3', title: 'Set completion alarm', detail: 'Schedule reminder for end of 50-minute sprint', status: 'pending' },
      ],
    },
  ],
  notifications: [
    {
      id: 'notif-1',
      app: 'WhatsApp',
      sender: 'Aarav Mehta',
      preview: 'Hey, can you confirm the deployment window for tonight?',
      timeLabel: '12m ago',
      unread: true,
    },
    {
      id: 'notif-2',
      app: 'Gmail',
      sender: 'Priya Nair',
      preview: 'Updated Q4 roadmap slides attached for your review.',
      timeLabel: '38m ago',
      unread: true,
    },
    {
      id: 'notif-3',
      app: 'Telegram',
      sender: 'DevOps Channel',
      preview: 'Staging build #412 passed all automated checks.',
      timeLabel: '1h ago',
      unread: false,
    },
  ],
  messages: [
    {
      id: 'msg-welcome',
      role: 'jarvis',
      text: 'JARVIS is online. All systems are operational. Say "Jarvis" or type a command below to manage tasks, alarms, communications, or complex workflows.',
      actionSummary: 'System initialized · Ready for voice or text commands',
      timestamp: '08:00 AM',
      source: 'system',
    },
  ],
};

export const QUICK_COMMAND_EXAMPLES = [
  'Jarvis, what are my tasks for today?',
  'Jarvis, set an alarm for 6:00 AM',
  'Jarvis, play my workout playlist',
  'Jarvis, open WhatsApp',
  'Jarvis, read my notifications',
  'Jarvis, shutdown computer',
];

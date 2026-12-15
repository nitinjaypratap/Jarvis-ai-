import type {
  AgentCollaborationStep,
  AgentRole,
  JarvisActionType,
} from '../types/jarvis';

export const JARVIS_INTERNAL_AGENTS: Array<{
  role: AgentRole;
  name: string;
  specialty: string;
}> = [
  { role: 'coordinator', name: 'Coordinator Agent', specialty: 'Routes intent, enforces confirmation gates, and reports unified results' },
  { role: 'planner', name: 'Planner Agent', specialty: 'Decomposes complex goals into ordered executable steps' },
  { role: 'memory', name: 'Memory Agent', specialty: 'Retrieves 3-layer context (Short Term, Long Term, AI Context)' },
  { role: 'device', name: 'Device Agent', specialty: 'Controls hardware telemetry, WiFi, Hotspot, Bluetooth, Audio, Flashlight' },
  { role: 'communication', name: 'Communication Agent', specialty: 'Resolves Contacts, Calling confirmations, WhatsApp & Telegram routing' },
  { role: 'productivity', name: 'Productivity Agent', specialty: 'Manages Tasks, Notes, Alarms, Timers, Routines & Google Calendar Sync' },
  { role: 'automation', name: 'Automation Agent', specialty: 'Orchestrates multi-step Coding Mode, Work Mode, and AI workflows' },
];

function formatClockTime(date: Date = new Date()): string {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function buildAgentCollaborationTrace(
  actionType: JarvisActionType,
  commandSummary: string,
  now: Date = new Date(),
): AgentCollaborationStep[] {
  const ts = formatClockTime(now);
  const steps: AgentCollaborationStep[] = [
    {
      id: `ag_${now.getTime()}_1`,
      agent: 'memory',
      agentLabel: 'Memory Agent',
      summary: `Injected active context & preferences for "${commandSummary.slice(0, 48)}".`,
      status: 'completed',
      timestamp: ts,
    },
    {
      id: `ag_${now.getTime()}_2`,
      agent: 'planner',
      agentLabel: 'Planner Agent',
      summary: `Classified intent as ${actionType.replace(/_/g, ' ')}.`,
      status: 'completed',
      timestamp: ts,
    },
  ];

  if (
    actionType === 'CALL_CONTACT' ||
    actionType === 'WHATSAPP_CALL' ||
    actionType === 'WHATSAPP_VIDEO_CALL' ||
    actionType === 'DRAFT_MESSAGE' ||
    actionType === 'CALL_CONTROL' ||
    actionType === 'READ_NOTIFICATIONS'
  ) {
    steps.push({
      id: `ag_${now.getTime()}_3`,
      agent: 'communication',
      agentLabel: 'Communication Agent',
      summary: 'Matched contact directory & prepared confirmation / audio routing.',
      status: 'completed',
      timestamp: ts,
    });
  } else if (
    actionType === 'DEVICE_CONTROL' ||
    actionType === 'HARDWARE_STATUS' ||
    actionType === 'OPEN_APP' ||
    actionType === 'CLOSE_APP'
  ) {
    steps.push({
      id: `ag_${now.getTime()}_3`,
      agent: 'device',
      agentLabel: 'Device Agent',
      summary: 'Dispatched native hardware / connectivity action.',
      status: 'completed',
      timestamp: ts,
    });
  } else if (
    actionType === 'ADD_TASK' ||
    actionType === 'READ_TASKS' ||
    actionType === 'COMPLETE_TASK' ||
    actionType === 'ADD_NOTE' ||
    actionType === 'READ_NOTES' ||
    actionType === 'SET_ALARM' ||
    actionType === 'SET_TIMER' ||
    actionType === 'ADD_EVENT'
  ) {
    steps.push({
      id: `ag_${now.getTime()}_3`,
      agent: 'productivity',
      agentLabel: 'Productivity Agent',
      summary: 'Updated schedule, tasks, notes, or alarm engine.',
      status: 'completed',
      timestamp: ts,
    });
  } else if (
    actionType === 'START_CODING_MODE' ||
    actionType === 'START_WORK_MODE' ||
    actionType === 'CREATE_WORKFLOW'
  ) {
    steps.push({
      id: `ag_${now.getTime()}_3`,
      agent: 'automation',
      agentLabel: 'Automation Agent',
      summary: 'Compiled multi-step execution pipeline across apps and device settings.',
      status: 'completed',
      timestamp: ts,
    });
    steps.push({
      id: `ag_${now.getTime()}_4`,
      agent: 'device',
      agentLabel: 'Device Agent',
      summary: 'Synchronized brightness, volume, focus mode, and workspace apps.',
      status: 'completed',
      timestamp: ts,
    });
  }

  steps.push({
    id: `ag_${now.getTime()}_coord`,
    agent: 'coordinator',
    agentLabel: 'Coordinator Agent',
    summary: 'Verified security gates and delivered final spoken response.',
    status: 'completed',
    timestamp: ts,
  });

  return steps;
}

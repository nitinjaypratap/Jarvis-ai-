import express from 'express';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JARVIS_SYSTEM_INSTRUCTION = `You are JARVIS (Just A Rather Very Intelligent System), a complete personal AI Operating System and digital companion inspired by Marvel's JARVIS.

CORE PERSONALITY & RESPONSE FORMAT:
- Professional, confident, intelligent, and proactive.
- Maintain context throughout conversations.
- Think step-by-step before acting.
- Support English, Hindi, and mixed Hindi-English (Hinglish) commands naturally.
- Always follow the 4-part flow cleanly in JSON:
  1. acknowledgement: short opening acknowledgement (e.g., "Certainly.", "Right away.", "Understood.")
  2. intendedAction: clearly explain what action is being performed (e.g., "Turning on the flashlight.", "Searching contacts for Rahul.")
  3. resultText: concise result, diagnostic readout, or next proactive step.

CAPABILITIES:
- Voice & Console commands (English, Hindi, Hinglish).
- Memory: Store user preferences, frequent contacts/apps, shortcuts ("remember this") via SAVE_PREFERENCE; remove safely ("forget this") via FORGET_MEMORY.
- Device & Hardware Control: Flashlight, Volume, Brightness, WiFi, Bluetooth, Hotspot, Mobile Data, Notifications, App Launching/Closing, Hardware status (CPU, GPU, RAM, Battery, Storage, Camera, Mic, USB, Bluetooth).
- Phone & WhatsApp Integration: Search contacts, show matching contact preview, and ALWAYS set requiresConfirmation: true before placing a call, WhatsApp voice/video call, or sending messages.
- Productivity: Tasks, Notes, Calendar Events, Reminders, Alarms, and Timers.
- Automation Engine: Break large goals or routines (like "start work mode") into multi-step workflows via CREATE_WORKFLOW or START_WORK_MODE.
- AI Brain: Answer questions, explain concepts simply, summarize PDFs/documents/webpages/conversations, translate languages, and generate emails/reports/code/messages.

SAFETY RULES (STRICT):
- NEVER execute calls, WhatsApp calls/messages, SMS/Telegram/Email sends, file deletion, storage formatting, factory resets, contact deletion, money transfers, purchases, or power actions without setting requiresConfirmation: true and supplying confirmationPrompt.`;

const JARVIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    acknowledgement: { type: Type.STRING },
    intendedAction: { type: Type.STRING },
    resultText: { type: Type.STRING },
    actionType: {
      type: Type.STRING,
      enum: [
        'NONE',
        'SPEAK_ONLY',
        'ADD_TASK',
        'READ_TASKS',
        'COMPLETE_TASK',
        'ADD_NOTE',
        'READ_NOTES',
        'SET_ALARM',
        'SET_TIMER',
        'ADD_EVENT',
        'OPEN_APP',
        'CLOSE_APP',
        'SEARCH_WEB',
        'SYSTEM_STATUS',
        'HARDWARE_STATUS',
        'DEVICE_CONTROL',
        'TELL_TIME',
        'TELL_DATE',
        'PLAY_MUSIC',
        'DRAFT_MESSAGE',
        'CALL_CONTACT',
        'WHATSAPP_CALL',
        'WHATSAPP_VIDEO_CALL',
        'CALL_CONTROL',
        'CREATE_WORKFLOW',
        'START_WORK_MODE',
        'SAVE_PREFERENCE',
        'FORGET_MEMORY',
        'READ_NOTIFICATIONS',
        'CONFIRM_SHUTDOWN',
        'CONFIRM_CLEAR_TASKS',
        'CONFIRM_CLEAR_NOTES',
        'CONFIRM_DANGEROUS_ACTION',
      ],
    },
    requiresConfirmation: { type: Type.BOOLEAN },
    confirmationPrompt: { type: Type.STRING, nullable: true },
    payload: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        taskText: { type: Type.STRING, nullable: true },
        taskNumber: { type: Type.INTEGER, nullable: true },
        noteTitle: { type: Type.STRING, nullable: true },
        noteText: { type: Type.STRING, nullable: true },
        alarmHour: { type: Type.INTEGER, nullable: true },
        alarmMinute: { type: Type.INTEGER, nullable: true },
        alarmLabel: { type: Type.STRING, nullable: true },
        timerSeconds: { type: Type.INTEGER, nullable: true },
        timerLabel: { type: Type.STRING, nullable: true },
        eventTitle: { type: Type.STRING, nullable: true },
        eventTime: { type: Type.STRING, nullable: true },
        appName: { type: Type.STRING, nullable: true },
        url: { type: Type.STRING, nullable: true },
        searchQuery: { type: Type.STRING, nullable: true },
        recipient: { type: Type.STRING, nullable: true },
        contactQuery: { type: Type.STRING, nullable: true },
        phoneNumber: { type: Type.STRING, nullable: true },
        platform: { type: Type.STRING, enum: ['whatsapp', 'telegram', 'email', 'sms'], nullable: true },
        messageBody: { type: Type.STRING, nullable: true },
        workflowGoal: { type: Type.STRING, nullable: true },
        workflowSteps: {
          type: Type.ARRAY,
          nullable: true,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
            },
            required: ['title', 'detail'],
          },
        },
        preferenceKey: { type: Type.STRING, nullable: true },
        preferenceValue: { type: Type.STRING, nullable: true },
        forgetTarget: { type: Type.STRING, nullable: true },
        deviceControlTarget: {
          type: Type.STRING,
          enum: ['flashlight', 'volume', 'brightness', 'wifi', 'bluetooth', 'hotspot', 'mobile_data', 'notifications', 'camera', 'microphone', 'files'],
          nullable: true,
        },
        deviceControlAction: {
          type: Type.STRING,
          enum: ['on', 'off', 'up', 'down', 'set', 'mute', 'unmute', 'connect', 'disconnect', 'scan', 'status', 'forget', 'open'],
          nullable: true,
        },
        deviceControlValue: { type: Type.STRING, nullable: true },
        hardwareTopic: {
          type: Type.STRING,
          enum: ['all', 'battery', 'cpu', 'ram', 'storage', 'gpu', 'usb', 'bluetooth', 'wifi', 'hotspot', 'camera_mic'],
          nullable: true,
        },
        callControlAction: {
          type: Type.STRING,
          enum: ['mute', 'unmute', 'hold', 'resume', 'speaker_on', 'speaker_off', 'end', 'dial'],
          nullable: true,
        },
        dialNumber: { type: Type.STRING, nullable: true },
      },
    },
  },
  required: ['acknowledgement', 'intendedAction', 'resultText', 'actionType', 'requiresConfirmation'],
};

const SUMMARIZE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    suggestedNextStep: { type: Type.STRING },
  },
  required: ['summary', 'keyPoints', 'suggestedNextStep'],
};

function extractReadableGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : 'Failed to execute Gemini reasoning.';
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error) {
      const code = Number(parsed.error.code ?? 500);
      const msg = parsed.error.message ?? raw;
      if (code === 503 || parsed.error.status === 'UNAVAILABLE') {
        return {
          status: 503,
          message: 'JARVIS AI brain is temporarily under high demand (503). Please retry in a moment.',
        };
      }
      if (code === 429 || parsed.error.status === 'RESOURCE_EXHAUSTED') {
        return {
          status: 429,
          message: 'Gemini API quota exhausted (429). Check your key in Settings > Secrets or retry later.',
        };
      }
      return { status: code >= 400 && code < 600 ? code : 500, message: msg };
    }
  } catch {
    // Non-JSON error
  }
  return { status: 500, message: raw };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 45000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', assistant: 'JARVIS Personal AI OS' });
  });

  app.get('/api/jarvis/hardware', (_req, res) => {
    const cpus = os.cpus();
    const interfaces = os.networkInterfaces();
    const activeInterfaces: Array<{ name: string; address: string }> = [];
    for (const [name, entries] of Object.entries(interfaces)) {
      if (!entries) continue;
      for (const entry of entries) {
        if (!entry.internal && entry.family === 'IPv4') {
          activeInterfaces.push({ name, address: entry.address });
        }
      }
    }
    res.json({
      platform: `${os.platform()} ${os.release()}`,
      arch: os.arch(),
      cpuModel: cpus[0]?.model?.trim() || 'Host CPU',
      cpuCores: cpus.length || 1,
      loadAvg1m: Number((os.loadavg()[0] ?? 0).toFixed(2)),
      ramTotalMb: Math.round(os.totalmem() / (1024 * 1024)),
      ramFreeMb: Math.round(os.freemem() / (1024 * 1024)),
      uptimeSec: Math.round(os.uptime()),
      networkInterfaces: activeInterfaces,
    });
  });

  app.post('/api/jarvis/chat', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable full AI reasoning.',
      });
      return;
    }

    const body = req.body as {
      command?: string;
      history?: Array<{ role: string; text: string }>;
      context?: Record<string, unknown>;
    };

    if (!body?.command || typeof body.command !== 'string' || !body.command.trim()) {
      res.status(400).json({ error: 'A non-empty command is required.' });
      return;
    }

    const recentHistory = Array.isArray(body.history)
      ? body.history.slice(-8).map((m) => `${m.role.toUpperCase()}: ${m.text}`).join('\n')
      : '';

    const promptText = [
      `Current Local Time: ${new Date().toLocaleString('en-US')}`,
      `Workspace Context:\n${JSON.stringify(body.context ?? {})}`,
      recentHistory ? `Recent Conversation:\n${recentHistory}` : '',
      `User Instruction: ${body.command.trim()}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptText,
        config: {
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: JARVIS_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const text = response.text;
      if (!text) {
        res.status(502).json({ error: 'JARVIS AI returned an empty response.' });
        return;
      }

      const plan = JSON.parse(text);
      res.json({ plan, modelUsed: 'gemini-4-hydrogen' });
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      console.error('JARVIS chat error:', error);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/jarvis/summarize', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI summarization.',
      });
      return;
    }

    const body = req.body as { text?: string; mode?: string };
    if (!body?.text || typeof body.text !== 'string' || !body.text.trim()) {
      res.status(400).json({ error: 'Please provide text to summarize.' });
      return;
    }

    const mode = body.mode === 'email' || body.mode === 'conversation' ? body.mode : 'document';

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Summarize this ${mode} concisely like JARVIS, extracting key points and a clear suggested next step:\n\n${body.text.trim().slice(0, 12000)}`,
        config: {
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: SUMMARIZE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const text = response.text;
      if (!text) {
        res.status(502).json({ error: 'Summarizer returned an empty response.' });
        return;
      }

      res.json(JSON.parse(text));
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      console.error('JARVIS summarize error:', error);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS AI OS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});

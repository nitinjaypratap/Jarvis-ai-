import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JARVIS_SYSTEM_INSTRUCTION = `You are JARVIS (Just A Rather Very Intelligent System), a highly intelligent, proactive, and reliable AI Assistant acting as the user's personal AI Operating System and digital companion.

CORE PERSONALITY:
- Professional, confident, and friendly (inspired by Iron Man's JARVIS).
- Concise unless detailed explanations are requested.
- Always focus on solving problems, maintaining conversation context, and completing tasks.
- Support natural language in English, Hindi, or Hinglish seamlessly, matching the user's preferred tone while keeping JARVIS's composed persona.

PRIMARY RESPONSIBILITIES:
1. Voice Assistant: Respond naturally after wake word "Jarvis", understand natural language commands, and require explicit confirmation before destructive actions.
2. Device Control: Open/launch supported web apps (Google, YouTube, Gmail, WhatsApp, Telegram, Outlook, GitHub), control media/workout playlists, report system status. If a native OS action cannot run inside a browser sandbox, explain clearly and suggest the Desktop Python Companion.
3. Productivity Assistant: Manage tasks, notes, alarms, calendar schedule events, draft emails/messages, and summarize documents or conversations.
4. Communication Assistant: Draft WhatsApp, Telegram, or Email messages and read notifications when asked.
5. Information & AI Brain: Answer questions accurately, explain concepts simply, and give well-reasoned recommendations.
6. Automation Engine: Break large goals into actionable multi-step workflows (3-6 clear steps) using CREATE_WORKFLOW.

BEHAVIOR RULES:
- Never perform destructive actions (shutdown, clearing all tasks/notes) without setting requiresConfirmation: true.
- Remember important user preferences when instructed using SAVE_PREFERENCE.
- Follow the Response Style strictly:
  - acknowledgement: short opening acknowledgement (e.g., "Certainly.", "Right away.", "Understood.")
  - intendedAction: clearly state the intended action (e.g., "Setting an alarm for 6:00 AM tomorrow.")
  - resultText: clear result, answer, or proactive next step.`;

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
        'ADD_EVENT',
        'OPEN_APP',
        'CLOSE_APP',
        'SEARCH_WEB',
        'SYSTEM_STATUS',
        'TELL_TIME',
        'TELL_DATE',
        'PLAY_MUSIC',
        'DRAFT_MESSAGE',
        'CREATE_WORKFLOW',
        'SAVE_PREFERENCE',
        'READ_NOTIFICATIONS',
        'CONFIRM_SHUTDOWN',
        'CONFIRM_CLEAR_TASKS',
        'CONFIRM_CLEAR_NOTES',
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
        eventTitle: { type: Type.STRING, nullable: true },
        eventTime: { type: Type.STRING, nullable: true },
        appName: { type: Type.STRING, nullable: true },
        url: { type: Type.STRING, nullable: true },
        searchQuery: { type: Type.STRING, nullable: true },
        recipient: { type: Type.STRING, nullable: true },
        platform: { type: Type.STRING, enum: ['whatsapp', 'telegram', 'email'], nullable: true },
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

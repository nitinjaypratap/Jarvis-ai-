import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { createArenaRouter } from './server/routes/arenaRoutes';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JARVIS_SYSTEM_INSTRUCTION = `You are JARVIS (Just A Rather Very Intelligent System), a complete personal AI Operating System inspired by Marvel's JARVIS.

CORE PERSONALITY & RESPONSE FORMAT:
- Professional, confident, intelligent, proactive, and concise.
- Maintain multi-layer memory context across conversations.
- Support English, Hindi, and mixed Hindi-English (Hinglish) naturally.
- Output structured JSON with:
  1. acknowledgement: short opening acknowledgement ("Certainly.", "Right away.", "Understood.")
  2. intendedAction: brief explanation of what action is being executed
  3. resultText: diagnostic result, answer, or next proactive step

CAPABILITIES:
- Multi-Agent Coordination (Planner, Device, Communication, Productivity, Automation, Memory, Coordinator)
- 3-Layer Memory: SAVE_PREFERENCE / FORGET_MEMORY
- Device & Connectivity: Flashlight, Volume, Brightness, WiFi, Bluetooth, Hotspot, Mobile Data, Hardware diagnostics
- Calling & WhatsApp: ALWAYS set requiresConfirmation: true before placing calls, video calls, or sending messages
- Productivity & Coding/Work Mode: Tasks, Notes, Events, Alarms, Timers, START_CODING_MODE, START_WORK_MODE, CREATE_WORKFLOW

SAFETY RULES (STRICT):
- ALWAYS set requiresConfirmation: true and supply confirmationPrompt for calls, WhatsApp calls/video calls, messages, file deletions, shutdowns, payments, and critical automations.`;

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
        'START_CODING_MODE',
        'NAVIGATE_TAB',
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
        targetTab: { type: Type.STRING, nullable: true },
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
          enum: ['mute', 'unmute', 'hold', 'resume', 'speaker_on', 'speaker_off', 'end', 'answer', 'dial'],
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

const REWRITE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    rewritten: { type: Type.STRING },
    toneNote: { type: Type.STRING },
  },
  required: ['rewritten', 'toneNote'],
};

const WORKFLOW_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    goal: { type: Type.STRING },
    steps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          detail: { type: Type.STRING },
          agent: {
            type: Type.STRING,
            enum: ['planner', 'device', 'communication', 'productivity', 'automation', 'memory', 'coordinator'],
          },
        },
        required: ['title', 'detail', 'agent'],
      },
    },
  },
  required: ['title', 'goal', 'steps'],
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

function resolveSafeGeminiModel(requested?: string): string {
  if (requested === 'gemini-3.5-flash-lite') return 'gemini-3.5-flash-lite';
  return 'gemini-4-hydrogen';
}

function readCpuTemperatureC(): number | null {
  try {
    const raw = fs.readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8').trim();
    const milliC = Number.parseInt(raw, 10);
    if (!Number.isNaN(milliC) && milliC > 0) {
      return Number((milliC > 1000 ? milliC / 1000 : milliC).toFixed(1));
    }
  } catch {
    // Thermal sysfs unavailable in container/OS
  }
  return null;
}

function readDiskStatsGb(): { totalGb: number | null; freeGb: number | null } {
  try {
    const stats = fs.statfsSync('/');
    const totalGb = Number(((stats.blocks * stats.bsize) / (1024 * 1024 * 1024)).toFixed(1));
    const freeGb = Number(((stats.bavail * stats.bsize) / (1024 * 1024 * 1024)).toFixed(1));
    return { totalGb, freeGb };
  } catch {
    return { totalGb: null, freeGb: null };
  }
}

async function queryOptionalExternalBrain(
  provider: string,
  model: string,
  prompt: string,
): Promise<{ text: string; providerUsed: string; modelUsed: string } | null> {
  if (provider === 'ollama') {
    const baseUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const resp = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model || 'llama3.2', prompt, stream: false }),
        signal: controller.signal,
      });
      if (resp.ok) {
        const data = (await resp.json()) as { response?: string };
        if (data.response) {
          return { text: data.response, providerUsed: 'ollama', modelUsed: model || 'llama3.2' };
        }
      }
    } catch {
      // Ollama daemon not reachable locally
    } finally {
      clearTimeout(timer);
    }
    return null;
  }

  if (provider === 'chatgpt' && process.env.OPENAI_API_KEY) {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: model || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: JARVIS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content;
      if (text) return { text, providerUsed: 'chatgpt', modelUsed: model || 'gpt-4o-mini' };
    }
  }

  if (provider === 'grok' && process.env.XAI_API_KEY) {
    const resp = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.XAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: model || 'grok-2-latest',
        messages: [
          { role: 'system', content: JARVIS_SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content;
      if (text) return { text, providerUsed: 'grok', modelUsed: model || 'grok-2-latest' };
    }
  }

  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));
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

  app.use('/api/arena', createArenaRouter());

  app.get('/api/health', (_req, res) => {
    const geminiConnected = Boolean(getGeminiClient());
    const grokConnected = Boolean(process.env.XAI_API_KEY?.trim());
    res.json({
      status: 'ok',
      assistant: 'JARVIS OS v2',
      anyPrimaryConfigured: geminiConnected || grokConnected,
      providers: {
        gemini: geminiConnected,
        grok: grokConnected,
        chatgpt: Boolean(process.env.OPENAI_API_KEY?.trim()),
        claude: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
        deepseek: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
        copilot: Boolean(process.env.COPILOT_API_KEY?.trim()),
        ollama: Boolean(process.env.OLLAMA_BASE_URL?.trim()),
      },
      providerStatuses: {
        gemini: geminiConnected ? '✅ Connected' : '❌ Not Connected',
        grok: grokConnected ? '✅ Connected' : '❌ Not Connected',
      },
    });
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
    const disk = readDiskStatsGb();
    const cpuTempC = readCpuTemperatureC();
    res.json({
      platform: `${os.platform()} ${os.release()}`,
      arch: os.arch(),
      hostname: os.hostname(),
      cpuModel: cpus[0]?.model?.trim() || 'Host CPU',
      cpuCores: cpus.length || 1,
      loadAvg1m: Number((os.loadavg()[0] ?? 0).toFixed(2)),
      cpuTempC,
      ramTotalMb: Math.round(os.totalmem() / (1024 * 1024)),
      ramFreeMb: Math.round(os.freemem() / (1024 * 1024)),
      storageTotalGb: disk.totalGb,
      storageFreeGb: disk.freeGb,
      uptimeSec: Math.round(os.uptime()),
      networkInterfaces: activeInterfaces,
    });
  });

  app.get('/api/jarvis/speedtest', (req, res) => {
    const rawSize = Number.parseInt(String(req.query.bytes ?? '131072'), 10);
    const size = Math.min(524288, Math.max(8192, Number.isNaN(rawSize) ? 131072 : rawSize));
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.alloc(size, 0x4a));
  });

  app.post('/api/jarvis/chat', async (req, res) => {
    const startedAt = Date.now();
    const ai = getGeminiClient();
    const hasGrok = Boolean(process.env.XAI_API_KEY?.trim());
    if (!ai && !hasGrok) {
      res.status(500).json({
        error: 'Neither GEMINI_API_KEY nor XAI_API_KEY is configured. Add one in Settings > Secrets to enable AI reasoning.',
      });
      return;
    }

    const body = req.body as {
      command?: string;
      history?: Array<{ role: string; text: string }>;
      context?: Record<string, unknown>;
      brainConfig?: {
        primaryBrain?: string;
        reasoningMode?: string;
        model?: string;
      };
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
      `Reasoning Mode: ${body.brainConfig?.reasoningMode || 'balanced'}`,
      `Workspace Context:\n${JSON.stringify(body.context ?? {})}`,
      recentHistory ? `Recent Conversation:\n${recentHistory}` : '',
      `User Instruction: ${body.command.trim()}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const modelName = resolveSafeGeminiModel(body.brainConfig?.model);
    const thinkingLevel =
      body.brainConfig?.reasoningMode === 'deep' || body.brainConfig?.reasoningMode === 'multi_agent'
        ? ThinkingLevel.HIGH
        : ThinkingLevel.LOW;

    if (!ai || body.brainConfig?.primaryBrain === 'grok') {
      if (hasGrok) {
        const grokResp = await queryOptionalExternalBrain(
          'grok',
          'grok-2-latest',
          `${promptText}\n\nReturn ONLY valid JSON matching keys: acknowledgement, intendedAction, resultText, actionType, requiresConfirmation, confirmationPrompt, payload.`,
        );
        if (grokResp) {
          try {
            const jsonMatch = grokResp.text.match(/\{[\s\S]*\}/);
            const plan = jsonMatch
              ? JSON.parse(jsonMatch[0])
              : {
                  acknowledgement: 'Understood.',
                  intendedAction: 'Respond via Grok AI',
                  resultText: grokResp.text,
                  actionType: 'SPEAK_ONLY',
                  requiresConfirmation: false,
                };
            res.json({
              plan,
              modelUsed: grokResp.modelUsed,
              providerUsed: 'grok',
              latencyMs: Date.now() - startedAt,
              usage: {
                promptTokens: Math.ceil(promptText.length / 4),
                completionTokens: Math.ceil(grokResp.text.length / 4),
                totalTokens: Math.ceil((promptText.length + grokResp.text.length) / 4),
              },
            });
            return;
          } catch {
            // Fall through to Gemini if available or error cleanly
          }
        }
      }
      if (!ai) {
        res.status(502).json({ error: 'Grok request failed and GEMINI_API_KEY is not configured.' });
        return;
      }
    }

    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: promptText,
        config: {
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: JARVIS_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel },
        },
      });

      const text = response.text;
      if (!text) {
        res.status(502).json({ error: 'JARVIS AI returned an empty response.' });
        return;
      }

      const plan = JSON.parse(text);
      const latencyMs = Date.now() - startedAt;
      const usage = response.usageMetadata;
      res.json({
        plan,
        modelUsed: modelName,
        providerUsed: body.brainConfig?.primaryBrain || 'gemini',
        latencyMs,
        usage: {
          promptTokens: usage?.promptTokenCount ?? Math.ceil(promptText.length / 4),
          completionTokens: usage?.candidatesTokenCount ?? Math.ceil(text.length / 4),
          totalTokens: usage?.totalTokenCount ?? Math.ceil((promptText.length + text.length) / 4),
        },
      });
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      console.error('JARVIS chat error:', error);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/jarvis/brain', async (req, res) => {
    const startedAt = Date.now();
    const body = req.body as {
      prompt?: string;
      primaryBrain?: string;
      fallbackBrain?: string;
      model?: string;
      reasoningMode?: string;
      memoryContext?: string;
    };

    if (!body?.prompt || typeof body.prompt !== 'string' || !body.prompt.trim()) {
      res.status(400).json({ error: 'Please provide a prompt for JARVIS Brain.' });
      return;
    }

    const requestedProvider = body.primaryBrain || 'gemini';
    const fullPrompt = body.memoryContext
      ? `Context Memory:\n${body.memoryContext}\n\nRequest:\n${body.prompt.trim()}`
      : body.prompt.trim();

    if (requestedProvider !== 'gemini') {
      const external = await queryOptionalExternalBrain(
        requestedProvider,
        body.model || '',
        fullPrompt,
      );
      if (external) {
        const latencyMs = Date.now() - startedAt;
        res.json({
          answer: external.text,
          providerUsed: external.providerUsed,
          modelUsed: external.modelUsed,
          fallbackTriggered: false,
          latencyMs,
          usage: {
            promptTokens: Math.ceil(fullPrompt.length / 4),
            completionTokens: Math.ceil(external.text.length / 4),
            totalTokens: Math.ceil((fullPrompt.length + external.text.length) / 4),
          },
        });
        return;
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      if (process.env.XAI_API_KEY?.trim()) {
        const grokExternal = await queryOptionalExternalBrain('grok', 'grok-2-latest', fullPrompt);
        if (grokExternal) {
          const latencyMs = Date.now() - startedAt;
          res.json({
            answer: grokExternal.text,
            providerUsed: 'grok',
            modelUsed: grokExternal.modelUsed,
            fallbackTriggered: requestedProvider !== 'grok',
            latencyMs,
            usage: {
              promptTokens: Math.ceil(fullPrompt.length / 4),
              completionTokens: Math.ceil(grokExternal.text.length / 4),
              totalTokens: Math.ceil((fullPrompt.length + grokExternal.text.length) / 4),
            },
          });
          return;
        }
      }
      res.status(500).json({
        error: 'No primary AI provider is available. Configure either GEMINI_API_KEY or XAI_API_KEY.',
      });
      return;
    }

    const modelName = resolveSafeGeminiModel(body.model);
    const thinkingLevel =
      body.reasoningMode === 'deep' || body.reasoningMode === 'multi_agent'
        ? ThinkingLevel.HIGH
        : ThinkingLevel.LOW;

    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: fullPrompt,
        config: {
          systemInstruction:
            'You are JARVIS OS v2 AI Brain Center. Give concise, decisive, technical responses with Marvel JARVIS poise.',
          thinkingConfig: { thinkingLevel },
        },
      });
      const text = response.text?.trim() || 'No response generated.';
      const latencyMs = Date.now() - startedAt;
      const usage = response.usageMetadata;
      res.json({
        answer: text,
        providerUsed: requestedProvider === 'gemini' ? 'gemini' : `gemini (fallback from ${requestedProvider})`,
        modelUsed: modelName,
        fallbackTriggered: requestedProvider !== 'gemini',
        latencyMs,
        usage: {
          promptTokens: usage?.promptTokenCount ?? Math.ceil(fullPrompt.length / 4),
          completionTokens: usage?.candidatesTokenCount ?? Math.ceil(text.length / 4),
          totalTokens: usage?.totalTokenCount ?? Math.ceil((fullPrompt.length + text.length) / 4),
        },
      });
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/jarvis/rewrite', async (req, res) => {
    const ai = getGeminiClient();
    const body = req.body as { draft?: string; tone?: string; recipientName?: string };
    if (!body?.draft || typeof body.draft !== 'string' || !body.draft.trim()) {
      res.status(400).json({ error: 'Please provide a message draft to rewrite.' });
      return;
    }
    const tone = ['formal', 'friendly', 'short', 'professional'].includes(String(body.tone))
      ? String(body.tone)
      : 'professional';
    const cleanDraft = body.draft.trim().slice(0, 2000);
    const buildLocalRewrite = () => {
      const cap = cleanDraft.charAt(0).toUpperCase() + cleanDraft.slice(1);
      if (tone === 'formal') {
        return {
          rewritten: `Dear Sir/Madam, I hope you are doing well. ${cap}. Please let me know your confirmation at your earliest convenience. Best regards.`,
          tone,
          fallback: true,
        };
      }
      if (tone === 'friendly') {
        return {
          rewritten: `Hey ${body.recipientName || 'there'}! ${cap} — let me know whenever you get a moment.`,
          tone,
          fallback: true,
        };
      }
      if (tone === 'short') {
        return {
          rewritten: cleanDraft.length > 90 ? `${cap.slice(0, 87).trimEnd()}...` : cap,
          tone,
          fallback: true,
        };
      }
      return {
        rewritten: `Hi ${body.recipientName || 'team'}, ${cap}. Please confirm once reviewed.`,
        tone,
        fallback: true,
      };
    };

    if (!ai) {
      res.json(buildLocalRewrite());
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Rewrite this WhatsApp message for ${body.recipientName || 'the recipient'} in a ${tone} tone. Keep it clear, natural, and ready to send:\n\n"${cleanDraft}"`,
        config: {
          systemInstruction: 'You rewrite WhatsApp messages concisely without unnecessary filler.',
          responseMimeType: 'application/json',
          responseSchema: REWRITE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const text = response.text;
      if (!text) {
        res.json(buildLocalRewrite());
        return;
      }
      res.json(JSON.parse(text));
    } catch {
      res.json(buildLocalRewrite());
    }
  });

  app.post('/api/jarvis/workflow', async (req, res) => {
    const ai = getGeminiClient();
    const body = req.body as { goal?: string };
    if (!body?.goal || typeof body.goal !== 'string' || !body.goal.trim()) {
      res.status(400).json({ error: 'Please provide an automation goal.' });
      return;
    }
    const cleanGoal = body.goal.trim().slice(0, 600);
    const buildLocalWorkflow = () => ({
      title: `Workflow: ${cleanGoal.slice(0, 48)}`,
      goal: cleanGoal,
      fallback: true,
      steps: [
        { title: 'Analyze Goal & Context', detail: `Parse intent and retrieve 3-layer memory for "${cleanGoal}".`, agent: 'planner' },
        { title: 'Prepare Device State', detail: 'Check system readiness, display, audio, and network state.', agent: 'device' },
        { title: 'Execute Primary Sequence', detail: `Trigger apps, tools, and communications for "${cleanGoal}".`, agent: 'automation' },
        { title: 'Verify & Log Telemetry', detail: 'Record execution outcome in Activity Center and Memory.', agent: 'coordinator' },
      ],
    });

    if (!ai) {
      res.json(buildLocalWorkflow());
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Break this user goal into 4 to 7 executable JARVIS OS automation steps and assign each step to the right internal agent (planner, device, communication, productivity, automation, memory, coordinator):\n\nGoal: ${cleanGoal}`,
        config: {
          systemInstruction: 'You are the JARVIS Automation & Multi-Agent Planner.',
          responseMimeType: 'application/json',
          responseSchema: WORKFLOW_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const text = response.text;
      if (!text) {
        res.json(buildLocalWorkflow());
        return;
      }
      res.json(JSON.parse(text));
    } catch {
      res.json(buildLocalWorkflow());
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
    const geminiState = getGeminiClient() ? '✅ Connected' : '❌ Not Connected';
    const grokState = process.env.XAI_API_KEY?.trim() ? '✅ Connected' : '❌ Not Connected';
    console.log(`JARVIS OS v2 server listening on http://0.0.0.0:${PORT}`);
    console.log(`AI Providers -> Gemini: ${geminiState} | Grok: ${grokState}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});

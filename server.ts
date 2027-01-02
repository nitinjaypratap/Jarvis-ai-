import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { createPersonalAiRouter } from './server/routes/aiRoutes';
import {
  DEFAULT_GEMINI_MODEL,
  extractHttpStatusCode,
  formatGeminiUserError,
  isQuotaExhaustedError,
  resolveGeminiModel,
  resolveServerGeminiApiKey,
} from './server/providers/validation';
import {
  discoverAllFreeAndLocalModels,
  getDiscoveredGeminiModelSet,
} from './server/providers/registry';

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
  type: 'object',
  properties: {
    acknowledgement: { type: 'string' },
    intendedAction: { type: 'string' },
    resultText: { type: 'string' },
    actionType: {
      type: 'string',
      enum: [
        'NONE',
        'SPEAK_ONLY',
        'ADD_TASK',
        'READ_TASKS',
        'COMPLETE_TASK',
        'ADD_NOTE',
        'READ_NOTES',
        'SET_ALARM',
        'READ_ALARMS',
        'REMOVE_ALARM',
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
        'START_STUDY_MODE',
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
    requiresConfirmation: { type: 'boolean' },
    confirmationPrompt: { type: 'string' },
    payload: {
      type: 'object',
      properties: {
        taskText: { type: 'string' },
        taskNumber: { type: 'integer' },
        noteTitle: { type: 'string' },
        noteText: { type: 'string' },
        alarmHour: { type: 'integer' },
        alarmMinute: { type: 'integer' },
        alarmLabel: { type: 'string' },
        alarmLabelQuery: { type: 'string' },
        timerSeconds: { type: 'integer' },
        timerLabel: { type: 'string' },
        eventTitle: { type: 'string' },
        eventTime: { type: 'string' },
        appName: { type: 'string' },
        url: { type: 'string' },
        targetTab: { type: 'string' },
        searchQuery: { type: 'string' },
        recipient: { type: 'string' },
        contactQuery: { type: 'string' },
        phoneNumber: { type: 'string' },
        platform: { type: 'string', enum: ['whatsapp', 'telegram', 'email', 'sms'] },
        messageBody: { type: 'string' },
        workflowGoal: { type: 'string' },
        workflowSteps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              detail: { type: 'string' },
            },
            required: ['title', 'detail'],
          },
        },
        preferenceKey: { type: 'string' },
        preferenceValue: { type: 'string' },
        forgetTarget: { type: 'string' },
        deviceControlTarget: {
          type: 'string',
          enum: ['flashlight', 'volume', 'brightness', 'wifi', 'bluetooth', 'hotspot', 'mobile_data', 'notifications', 'camera', 'microphone', 'files'],
        },
        deviceControlAction: {
          type: 'string',
          enum: ['on', 'off', 'up', 'down', 'set', 'mute', 'unmute', 'connect', 'disconnect', 'scan', 'status', 'forget', 'open'],
        },
        deviceControlValue: { type: 'string' },
        hardwareTopic: {
          type: 'string',
          enum: ['all', 'battery', 'cpu', 'ram', 'storage', 'gpu', 'usb', 'bluetooth', 'wifi', 'hotspot', 'camera_mic'],
        },
        callControlAction: {
          type: 'string',
          enum: ['mute', 'unmute', 'hold', 'resume', 'speaker_on', 'speaker_off', 'end', 'answer', 'dial'],
        },
        dialNumber: { type: 'string' },
      },
    },
  },
  required: ['acknowledgement', 'intendedAction', 'resultText', 'actionType', 'requiresConfirmation'],
};

const SUMMARIZE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    keyPoints: {
      type: 'array',
      items: { type: 'string' },
    },
    suggestedNextStep: { type: 'string' },
  },
  required: ['summary', 'keyPoints', 'suggestedNextStep'],
};

const REWRITE_SCHEMA = {
  type: 'object',
  properties: {
    rewritten: { type: 'string' },
    toneNote: { type: 'string' },
  },
  required: ['rewritten', 'toneNote'],
};

const WORKFLOW_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    goal: { type: 'string' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          detail: { type: 'string' },
          agent: {
            type: 'string',
            enum: ['planner', 'device', 'communication', 'productivity', 'automation', 'memory', 'coordinator'],
          },
        },
        required: ['title', 'detail', 'agent'],
      },
    },
  },
  required: ['title', 'goal', 'steps'],
};

const MONITORING_CHECKIN_SCHEMA = {
  type: 'object',
  properties: {
    conversational_reply: { type: 'string' },
    detected_tasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          time: { type: 'string' },
          category: { type: 'string', enum: ['Work', 'Personal', 'Health'] },
        },
        required: ['title', 'time', 'category'],
      },
    },
  },
  required: ['conversational_reply', 'detected_tasks'],
};

function withPersonaInstruction(baseInstruction: string, personaDirective?: string): string {
  const clean = typeof personaDirective === 'string' ? personaDirective.trim().slice(0, 1200) : '';
  if (!clean) return baseInstruction;
  return `${clean}\n\nIMPORTANT: Every user-facing response text MUST stay 100% strictly in this persona's exact tone, vocabulary, slang, and emotional cadence. Never revert to a generic assistant voice.\n\n${baseInstruction}`;
}

function extractReadableGeminiError(error: unknown): { status: number; message: string } {
  if (isQuotaExhaustedError(error)) {
    return {
      status: 429,
      message: '429 Rate Limit Exceeded: Free AI limit reached. Free limit hit (15 requests/min).',
    };
  }
  const friendly = formatGeminiUserError(error);
  const status = extractHttpStatusCode(error);
  return { status, message: friendly };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = resolveServerGeminiApiKey(process.env);
  if (!apiKey) return null;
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
  const resolved = resolveGeminiModel(requested, getDiscoveredGeminiModelSet());
  return resolved.ok ? resolved.model : DEFAULT_GEMINI_MODEL;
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

async function queryOptionalLocalBrain(
  provider: string,
  model: string,
  prompt: string,
): Promise<{ text: string; providerUsed: string; modelUsed: string } | null> {
  if (provider === 'ollama') {
    const baseUrl = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const resp = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model || 'llama3.2:latest', prompt, stream: false }),
        signal: controller.signal,
      });
      if (resp.ok) {
        const data = (await resp.json()) as { response?: string };
        if (data.response) {
          return { text: data.response, providerUsed: 'ollama', modelUsed: model || 'llama3.2:latest' };
        }
      }
    } catch {
      // Ollama daemon not reachable locally
    } finally {
      clearTimeout(timer);
    }
    return null;
  }

  if (provider === 'lmstudio' && process.env.LMSTUDIO_BASE_URL?.trim()) {
    const baseUrl = process.env.LMSTUDIO_BASE_URL.trim().replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model || 'local-model',
          messages: [
            { role: 'system', content: JARVIS_SYSTEM_INSTRUCTION },
            { role: 'user', content: prompt },
          ],
        }),
        signal: controller.signal,
      });
      if (resp.ok) {
        const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = data.choices?.[0]?.message?.content;
        if (text) return { text, providerUsed: 'lmstudio', modelUsed: model || 'local-model' };
      }
    } catch {
      // LM Studio endpoint unreachable
    } finally {
      clearTimeout(timer);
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

  app.use('/api/ai', createPersonalAiRouter());

  app.get('/api/health', async (_req, res) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    try {
      const discovery = await discoverAllFreeAndLocalModels(controller.signal);
      const geminiConnected = discovery.gemini.configured;
      const ollamaReachable = discovery.local.ollamaReachable;
      const lmstudioReachable = discovery.local.lmStudioReachable;
      res.json({
        status: 'ok',
        assistant: 'JARVIS Personal AI',
        zeroBudgetOnly: true,
        anyPrimaryConfigured: geminiConnected || ollamaReachable || lmstudioReachable,
        providers: {
          gemini: geminiConnected,
          ollama: ollamaReachable,
          lmstudio: lmstudioReachable,
        },
      });
    } finally {
      clearTimeout(timer);
    }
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

    const body = req.body as {
      command?: string;
      personaId?: string;
      personaDirective?: string;
      history?: Array<{ role: string; text: string }>;
      context?: Record<string, unknown>;
      brainConfig?: {
        primaryBrain?: string;
        reasoningMode?: string;
        model?: string;
      };
      brainSettings?: {
        primaryBrain?: string;
        reasoningMode?: string;
        selectedModels?: Record<string, string>;
      };
    };

    if (!body?.command || typeof body.command !== 'string' || !body.command.trim()) {
      res.status(400).json({ error: 'A non-empty command is required.' });
      return;
    }

    const recentHistory = Array.isArray(body.history)
      ? body.history.slice(-8).map((m) => `${m.role.toUpperCase()}: ${m.text}`).join('\n')
      : '';

    const brainCfg = body.brainConfig || body.brainSettings;
    const requestedBrain = brainCfg?.primaryBrain || 'gemini';
    const selectedModel =
      body.brainConfig?.model ||
      body.brainSettings?.selectedModels?.[requestedBrain] ||
      '';

    const promptText = [
      `Current Local Time: ${new Date().toLocaleString('en-US')}`,
      `Reasoning Mode: ${brainCfg?.reasoningMode || 'balanced'}`,
      `Workspace Context:\n${JSON.stringify(body.context ?? {})}`,
      recentHistory ? `Recent Conversation:\n${recentHistory}` : '',
      `User Instruction: ${body.command.trim()}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    if (requestedBrain === 'ollama' || requestedBrain === 'lmstudio' || requestedBrain === 'custom') {
      const localResp = await queryOptionalLocalBrain(
        requestedBrain === 'lmstudio' ? 'lmstudio' : 'ollama',
        selectedModel,
        `${promptText}\n\nReturn ONLY valid JSON matching keys: acknowledgement, intendedAction, resultText, actionType, requiresConfirmation, confirmationPrompt, payload.`,
      );
      if (localResp) {
        try {
          const jsonMatch = localResp.text.match(/\{[\s\S]*\}/);
          const plan = jsonMatch
            ? JSON.parse(jsonMatch[0])
            : {
                acknowledgement: 'Understood.',
                intendedAction: `Respond via ${localResp.providerUsed}`,
                resultText: localResp.text,
                actionType: 'SPEAK_ONLY',
                requiresConfirmation: false,
              };
          res.json({
            plan,
            modelUsed: localResp.modelUsed,
            providerUsed: localResp.providerUsed,
            latencyMs: Date.now() - startedAt,
            usage: {
              promptTokens: Math.ceil(promptText.length / 4),
              completionTokens: Math.ceil(localResp.text.length / 4),
              totalTokens: Math.ceil((promptText.length + localResp.text.length) / 4),
            },
          });
          return;
        } catch {
          // Fall through
        }
      }
      res.status(503).json({
        error: 'Local AI Not Connected: Local AI server not running. Start Ollama or LM Studio first.',
      });
      return;
    }

    if (!ai) {
      res.status(401).json({
        error:
          '401 Invalid API Key: API key galat hai. AI Studio ke top-right ⚙️ (Settings) > Secrets me free Gemini key update karo.',
      });
      return;
    }

    const modelName = resolveSafeGeminiModel(selectedModel);

    try {
      const interaction = await ai.interactions.create({
        model: modelName,
        input: promptText,
        system_instruction: withPersonaInstruction(JARVIS_SYSTEM_INSTRUCTION, body.personaDirective),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: JARVIS_RESPONSE_SCHEMA,
        },
      });

      const text = interaction.output_text;
      if (!text) {
        res.status(502).json({ error: 'JARVIS AI returned an empty response.' });
        return;
      }

      const plan = JSON.parse(text);
      const latencyMs = Date.now() - startedAt;
      const usage = interaction.usage;
      res.json({
        plan,
        modelUsed: modelName,
        providerUsed: 'gemini',
        latencyMs,
        usage: {
          promptTokens: usage?.total_input_tokens ?? Math.ceil(promptText.length / 4),
          completionTokens: usage?.total_output_tokens ?? Math.ceil(text.length / 4),
          totalTokens: usage?.total_tokens ?? Math.ceil((promptText.length + text.length) / 4),
        },
      });
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      console.error('JARVIS chat error:', parsed.message);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/jarvis/brain', async (req, res) => {
    const startedAt = Date.now();
    const body = req.body as {
      prompt?: string;
      personaId?: string;
      personaDirective?: string;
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

    if (requestedProvider === 'ollama' || requestedProvider === 'lmstudio') {
      const external = await queryOptionalLocalBrain(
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
      res.status(424).json({
        error: `Local provider (${requestedProvider}) is not reachable locally.`,
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(401).json({
        error:
          '401 Invalid API Key: API key galat hai. AI Studio ke top-right ⚙️ (Settings) > Secrets me free Gemini key update karo.',
      });
      return;
    }

    const modelName = resolveSafeGeminiModel(body.model);

    try {
      const interaction = await ai.interactions.create({
        model: modelName,
        input: fullPrompt,
        system_instruction: withPersonaInstruction(
          'You are JARVIS Personal AI Brain. Give concise, decisive, helpful responses in the user language (English, Hindi, or Hinglish).',
          body.personaDirective,
        ),
        store: false,
      });
      const text = interaction.output_text?.trim() || 'No response generated.';
      const latencyMs = Date.now() - startedAt;
      const usage = interaction.usage;
      res.json({
        answer: text,
        providerUsed: 'gemini',
        modelUsed: modelName,
        fallbackTriggered: false,
        latencyMs,
        usage: {
          promptTokens: usage?.total_input_tokens ?? Math.ceil(fullPrompt.length / 4),
          completionTokens: usage?.total_output_tokens ?? Math.ceil(text.length / 4),
          totalTokens: usage?.total_tokens ?? Math.ceil((fullPrompt.length + text.length) / 4),
        },
      });
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/jarvis/rewrite', async (req, res) => {
    const ai = getGeminiClient();
    const body = req.body as {
      draft?: string;
      tone?: string;
      recipientName?: string;
      personaId?: string;
      personaDirective?: string;
    };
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
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: `Rewrite this WhatsApp message for ${body.recipientName || 'the recipient'} in a ${tone} tone. Keep it clear, natural, and ready to send:\n\n"${cleanDraft}"`,
        system_instruction: withPersonaInstruction(
          'You rewrite WhatsApp messages concisely without unnecessary filler.',
          body.personaDirective,
        ),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: REWRITE_SCHEMA,
        },
      });
      const text = interaction.output_text;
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
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: `Break this user goal into 4 to 7 executable JARVIS OS automation steps and assign each step to the right internal agent (planner, device, communication, productivity, automation, memory, coordinator):\n\nGoal: ${cleanGoal}`,
        system_instruction: 'You are the JARVIS Automation & Multi-Agent Planner.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: WORKFLOW_SCHEMA,
        },
      });
      const text = interaction.output_text;
      if (!text) {
        res.json(buildLocalWorkflow());
        return;
      }
      res.json(JSON.parse(text));
    } catch {
      res.json(buildLocalWorkflow());
    }
  });

  app.post('/api/jarvis/commands/decompose', async (req, res) => {
    const ai = getGeminiClient();
    const body = req.body as { goal?: string };
    if (!body?.goal || typeof body.goal !== 'string' || !body.goal.trim()) {
      res.status(400).json({ error: 'Please provide a goal to decompose.' });
      return;
    }
    const cleanGoal = body.goal.trim().slice(0, 600);
    const allowedActions = [
      'summarize_notes',
      'clipboard_copy',
      'open_app',
      'search',
      'youtube_search',
      'call',
      'whatsapp',
      'alarm',
      'timer',
      'brightness',
      'volume',
      'wifi',
      'note',
    ] as const;

    const buildFallback = () => ({
      title: cleanGoal.slice(0, 48),
      fallback: true,
      steps: [],
    });

    if (!ai) {
      res.json(buildFallback());
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: `Break this user goal into 2 to 8 numbered executable steps for JARVIS Multi-Agent Orchestrator. Use ONLY these action values: ${allowedActions.join(', ')}. Include concise label, param (use "{{last_output}}" to chain output into clipboard_copy or whatsapp), stage ("reason_fetch" | "buffer_stage" | "execute_native"), and agent ("Brain Agent" | "Device Agent" | "Communication Agent" | "Coordinator").\n\nGoal: ${cleanGoal}`,
        system_instruction: 'You decompose user goals into clean chained multi-agent JARVIS pipeline steps.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    action: { type: 'string', enum: [...allowedActions] },
                    label: { type: 'string' },
                    param: { type: 'string' },
                  },
                  required: ['action', 'label', 'param'],
                },
              },
            },
            required: ['title', 'steps'],
          },
        },
      });
      const text = interaction.output_text;
      if (!text) {
        res.json(buildFallback());
        return;
      }
      res.json({ ...JSON.parse(text), fallback: false });
    } catch {
      res.json(buildFallback());
    }
  });

  app.post('/api/jarvis/summarize', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured. Add it in AI Studio top-right ⚙️ (Settings) > Secrets to enable AI summarization.',
      });
      return;
    }

    const body = req.body as {
      text?: string;
      mode?: string;
      personaId?: string;
      personaDirective?: string;
    };
    if (!body?.text || typeof body.text !== 'string' || !body.text.trim()) {
      res.status(400).json({ error: 'Please provide text to summarize.' });
      return;
    }

    const mode = body.mode === 'email' || body.mode === 'conversation' ? body.mode : 'document';

    try {
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: `Summarize this ${mode} concisely like JARVIS, extracting key points and a clear suggested next step:\n\n${body.text.trim().slice(0, 12000)}`,
        system_instruction: withPersonaInstruction(JARVIS_SYSTEM_INSTRUCTION, body.personaDirective),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SUMMARIZE_SCHEMA,
        },
      });

      const text = interaction.output_text;
      if (!text) {
        res.status(502).json({ error: 'Summarizer returned an empty response.' });
        return;
      }

      res.json(JSON.parse(text));
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      console.error('JARVIS summarize error:', parsed.message);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/jarvis/monitoring-checkin', async (req, res) => {
    const ai = getGeminiClient();
    const body = req.body as {
      transcript?: string;
      personaId?: string;
      personaDirective?: string;
      greetingWindow?: string;
    };

    const transcript = typeof body?.transcript === 'string' ? body.transcript.trim() : '';
    if (!transcript) {
      res.status(400).json({ error: 'A non-empty spoken transcript is required.' });
      return;
    }

    if (!ai) {
      res.status(401).json({
        error: 'GEMINI_API_KEY is not configured. Add it in AI Studio top-right ⚙️ (Settings) > Secrets.',
      });
      return;
    }

    const baseInstruction = `You are the JARVIS Interactive Life Companion during a ${body.greetingWindow || 'daily'} voice check-in.
Your job is two-fold:
1. conversational_reply: Give a natural, warm, concise 1-2 sentence response reacting directly to what the user shared or felt (strictly obeying your active persona).
2. detected_tasks: Extract EVERY actionable task, errand, habit, reminder, workout, meeting, or deadline mentioned in the user's words. Return an empty array [] if no tasks were mentioned.
Each task must have: title (short clean task name), time (extracted time like "5pm", "tomorrow morning", or "today"), and category ("Work" | "Personal" | "Health").`;

    try {
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: `User reply during check-in (${new Date().toLocaleTimeString('en-US')}):\n"${transcript.slice(0, 1500)}"`,
        system_instruction: withPersonaInstruction(baseInstruction, body.personaDirective),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MONITORING_CHECKIN_SCHEMA,
        },
      });

      const text = interaction.output_text;
      if (!text) {
        res.status(502).json({ error: 'Monitoring check-in returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(text) as {
        conversational_reply?: string;
        detected_tasks?: Array<{ title?: string; time?: string; category?: string }>;
      };

      const safeTasks = Array.isArray(parsed.detected_tasks)
        ? parsed.detected_tasks
            .filter((t) => t && typeof t.title === 'string' && t.title.trim())
            .slice(0, 5)
            .map((t) => ({
              title: String(t.title).trim().slice(0, 90),
              time: typeof t.time === 'string' && t.time.trim() ? t.time.trim().slice(0, 40) : 'today',
              category:
                t.category === 'Work' || t.category === 'Personal' || t.category === 'Health'
                  ? t.category
                  : ('Personal' as const),
            }))
        : [];

      res.json({
        conversational_reply: String(parsed.conversational_reply || '').trim() || 'Got it — I am right here with you.',
        detected_tasks: safeTasks,
      });
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      console.error('JARVIS monitoring check-in error:', parsed.message);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/jarvis/math-ocr', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(401).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI Math OCR.',
      });
      return;
    }

    const body = req.body as {
      imageDataUrl?: string;
      angleMode?: string;
    };
    const rawUrl = typeof body?.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    const match = rawUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      res.status(400).json({ error: 'Please provide a valid base64 PNG, JPEG, or WebP image.' });
      return;
    }

    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const base64Data = match[2];
    if (base64Data.length > 8_000_000) {
      res.status(413).json({ error: 'Captured image is too large. Please scan closer or lower resolution.' });
      return;
    }

    const angleMode = body?.angleMode === 'RAD' ? 'RAD' : 'DEG';
    const mathOcrSchema = {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description: 'Clean ASCII/calculator expression extracted from the image using standard operators +, -, *, /, ^, sqrt(), sin(), cos(), tan(), log(), ln(), π, ()',
        },
        result: {
          type: 'string',
          description: 'Concise final numerical or symbolic result',
        },
        steps: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ordered step-by-step mathematical derivation',
        },
        latex: {
          type: 'string',
          description: 'Clean LaTeX representation of the extracted equation',
        },
        summary: {
          type: 'string',
          description: 'One short spoken-friendly summary sentence',
        },
        confidence: {
          type: 'string',
          enum: ['high', 'medium', 'low'],
        },
      },
      required: ['expression', 'result', 'steps', 'summary', 'confidence'],
    };

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: `You are JARVIS Quantum Math OCR. Inspect the image carefully, extract the handwritten or printed mathematical equation or formula, and solve it accurately using ${angleMode} angle mode for trigonometry. If multiple equations exist, solve the primary highlighted/centered one. If no readable math expression is visible, set expression to "", result to "", summary explaining why, and confidence to "low".`,
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          },
          {
            type: 'text',
            text: `Extract and solve the mathematical expression in this image (${angleMode} mode). Return clean structured JSON.`,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: mathOcrSchema,
        },
      });

      const text = interaction.output_text?.trim();
      if (!text) {
        res.status(502).json({ error: 'Gemini Vision returned an empty OCR response.' });
        return;
      }

      const parsed = JSON.parse(text) as {
        expression?: string;
        result?: string;
        steps?: string[];
        latex?: string;
        summary?: string;
        confidence?: string;
      };

      res.json({
        expression: String(parsed.expression ?? '').trim(),
        result: String(parsed.result ?? '').trim(),
        steps: Array.isArray(parsed.steps)
          ? parsed.steps.filter((s) => typeof s === 'string' && s.trim()).slice(0, 12)
          : [],
        latex: typeof parsed.latex === 'string' ? parsed.latex.trim() : '',
        summary: String(parsed.summary ?? '').trim() || 'Scan complete.',
        confidence:
          parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
            ? parsed.confidence
            : 'medium',
      });
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      console.error('JARVIS math-ocr error:', parsed.message);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // Phase 03.5 — Real Multimodal Vision, OCR & Document Intelligence (server-side proxy only)
  const VISION_MODEL_NAME = 'gemini-helium';
  const VISION_ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const VISION_MAX_BASE64_CHARS = 6_000_000;

  const VISION_ANALYSIS_SCHEMA = {
    type: 'object',
    properties: {
      description: {
        type: 'string',
        description: 'Concise factual visual description based strictly on pixels visible in the image.',
      },
      objects: {
        type: 'array',
        items: { type: 'string' },
        description: 'Visible objects/items detected in the image (short lowercase nouns).',
      },
      scene: {
        type: 'string',
        description: 'Short scene label (e.g., outdoor street, office desk, screenshot, document scan).',
      },
      dominantColors: {
        type: 'array',
        items: { type: 'string' },
        description: 'Primary visible colors in lowercase English (e.g., red, black, cyan, white).',
      },
      isDocument: {
        type: 'boolean',
        description: 'True if the image primarily depicts a document, receipt, invoice, note, form, or text screenshot.',
      },
      documentType: {
        type: 'string',
        enum: ['none', 'receipt', 'invoice', 'notes', 'screenshot', 'form', 'id_document', 'letter', 'other'],
      },
      extractedText: {
        type: 'string',
        description: 'All clearly readable visible text preserving natural reading order. Empty string if no text is readable. Never fabricate unreadable text.',
      },
      detectedLanguages: {
        type: 'array',
        items: { type: 'string' },
        description: 'Languages visibly present in extracted text (e.g., en, hi, hinglish).',
      },
      documentSummary: {
        type: 'string',
        description: 'Short factual summary when the image is a document or text screenshot.',
      },
      importantInfo: {
        type: 'array',
        items: { type: 'string' },
        description: 'Key facts/lines extracted from the document or image.',
      },
      dates: {
        type: 'array',
        items: { type: 'string' },
        description: 'Visible dates found in text.',
      },
      amounts: {
        type: 'array',
        items: { type: 'string' },
        description: 'Visible currency amounts or totals found in text.',
      },
      answer: {
        type: 'string',
        description: 'Direct concise answer to the user question in the user language (English, Hindi, or Hinglish).',
      },
      confidence: {
        type: 'string',
        enum: ['high', 'medium', 'low'],
      },
      ocrConfidence: {
        type: 'string',
        enum: ['high', 'medium', 'low', 'none'],
      },
      lowConfidenceNotes: {
        type: 'array',
        items: { type: 'string' },
        description: 'Honest notes about blurry, cropped, rotated, or unreadable regions.',
      },
    },
    required: [
      'description',
      'objects',
      'scene',
      'dominantColors',
      'isDocument',
      'documentType',
      'extractedText',
      'detectedLanguages',
      'documentSummary',
      'importantInfo',
      'dates',
      'amounts',
      'answer',
      'confidence',
      'ocrConfidence',
      'lowConfidenceNotes',
    ],
  };

  app.get('/api/jarvis/vision/capabilities', (_req, res) => {
    const configured = Boolean(getGeminiClient());
    res.json({
      cloudVisionAvailable: configured,
      cloudOcrAvailable: configured,
      cloudProvider: configured ? 'gemini' : null,
      cloudModel: configured ? VISION_MODEL_NAME : null,
      cloudRequiresConsent: true,
      onDeviceVisionAvailable: false,
      onDeviceOcrAvailable: false,
      faceRecognitionSupported: false,
      allowedMimeTypes: Array.from(VISION_ALLOWED_MIMES),
      maxBase64Chars: VISION_MAX_BASE64_CHARS,
      note: configured
        ? 'Cloud vision & OCR ready via server-side Gemini (requires explicit user consent per image; store=false).'
        : 'Cloud vision is unavailable until GEMINI_API_KEY is configured in Settings > Secrets.',
    });
  });

  app.post('/api/jarvis/vision/analyze', async (req, res) => {
    const body = req.body as {
      imageDataUrl?: string;
      task?: string;
      question?: string;
      cloudConsentGranted?: boolean;
      followUpHistory?: Array<{ role?: string; text?: string }>;
    };

    if (body?.cloudConsentGranted !== true) {
      res.status(403).json({
        code: 'consent_required',
        error: 'Explicit user consent is required before sending an image for cloud AI vision analysis.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        code: 'provider_unavailable',
        error: 'Cloud vision provider is not configured. Check GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const rawUrl = typeof body?.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    const match = rawUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      res.status(400).json({
        code: 'invalid_image',
        error: 'Please provide a valid base64 image payload (JPEG, PNG, WebP, or GIF).',
      });
      return;
    }

    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    if (!VISION_ALLOWED_MIMES.has(mimeType)) {
      res.status(415).json({
        code: 'unsupported_format',
        error: `Unsupported image format "${mimeType}". Allowed: JPEG, PNG, WebP, GIF.`,
      });
      return;
    }

    const base64Data = match[2];
    if (base64Data.length < 16 || base64Data.length > VISION_MAX_BASE64_CHARS) {
      res.status(base64Data.length > VISION_MAX_BASE64_CHARS ? 413 : 400).json({
        code: base64Data.length > VISION_MAX_BASE64_CHARS ? 'image_too_large' : 'invalid_image',
        error:
          base64Data.length > VISION_MAX_BASE64_CHARS
            ? 'Image is too large for analysis. Please resize or pick a smaller photo.'
            : 'Image payload appears empty or corrupted.',
      });
      return;
    }

    const allowedTasks = new Set([
      'analyze',
      'describe',
      'objects',
      'ocr',
      'document',
      'question',
    ]);
    const task = allowedTasks.has(String(body?.task)) ? String(body.task) : 'analyze';
    const question =
      typeof body?.question === 'string' && body.question.trim()
        ? body.question.trim().slice(0, 600)
        : task === 'ocr'
          ? 'Extract all clearly readable text from this image in reading order.'
          : task === 'document'
            ? 'Identify whether this is a document, classify it, extract visible text, summarize it, and list key dates/amounts/facts.'
            : task === 'objects'
              ? 'List and count the clearly visible objects in this image.'
              : 'Describe what is actually visible in this image and summarize key details.';

    const priorTurns = Array.isArray(body?.followUpHistory)
      ? body.followUpHistory
          .slice(-6)
          .filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string')
          .map((t) => `${String(t.role).toUpperCase()}: ${String(t.text).trim().slice(0, 400)}`)
          .join('\n')
      : '';

    const systemInstruction = [
      'You are JARVIS Vision & OCR Intelligence.',
      'Analyze ONLY the actual pixels visible in the supplied image.',
      'NEVER fabricate, guess, or infer hidden text, objects, faces, or identities.',
      'Do NOT identify or name real people from faces; describe appearance generically only if asked.',
      'Preserve reading order for OCR (support both Hindi Devanagari and English where visible).',
      'If text or regions are blurry, cropped, rotated, or unreadable, report them honestly in lowConfidenceNotes and set ocrConfidence/confidence accordingly.',
      'Reply clearly in the same language as the user question (English, Hindi, or Hinglish).',
    ].join(' ');

    const userPrompt = [
      `Task: ${task}`,
      priorTurns ? `Previous Q&A about this same image:\n${priorTurns}` : '',
      `Question: ${question}`,
      'Return structured JSON matching the schema strictly.',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const interaction = await ai.interactions.create({
        model: VISION_MODEL_NAME,
        system_instruction: systemInstruction,
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: VISION_ANALYSIS_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          code: 'empty_response',
          error: 'Vision provider returned an empty response.',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const toStrList = (val: unknown, max = 20): string[] =>
        Array.isArray(val)
          ? val
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim().slice(0, 120))
              .slice(0, max)
          : [];

      res.json({
        description: String(parsed.description ?? '').trim(),
        objects: toStrList(parsed.objects, 24),
        scene: String(parsed.scene ?? '').trim(),
        dominantColors: toStrList(parsed.dominantColors, 10).map((c) => c.toLowerCase()),
        isDocument: Boolean(parsed.isDocument),
        documentType: String(parsed.documentType ?? 'none'),
        extractedText: String(parsed.extractedText ?? '').trim().slice(0, 12_000),
        detectedLanguages: toStrList(parsed.detectedLanguages, 8),
        documentSummary: String(parsed.documentSummary ?? '').trim(),
        importantInfo: toStrList(parsed.importantInfo, 12),
        dates: toStrList(parsed.dates, 10),
        amounts: toStrList(parsed.amounts, 10),
        answer: String(parsed.answer ?? parsed.description ?? '').trim(),
        confidence:
          parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
            ? parsed.confidence
            : 'medium',
        ocrConfidence:
          parsed.ocrConfidence === 'high' ||
          parsed.ocrConfidence === 'medium' ||
          parsed.ocrConfidence === 'low' ||
          parsed.ocrConfidence === 'none'
            ? parsed.ocrConfidence
            : 'none',
        lowConfidenceNotes: toStrList(parsed.lowConfidenceNotes, 8),
        processingMode: 'cloud',
        provider: 'gemini',
        model: VISION_MODEL_NAME,
        timestampMs: Date.now(),
      });
    } catch (error: unknown) {
      const parsed = extractReadableGeminiError(error);
      // Do NOT log image data, extracted text, or sensitive contents
      console.error(`JARVIS vision error (${parsed.status}): ${parsed.message}`);
      res.status(parsed.status).json({
        code: parsed.status === 429 ? 'rate_limited' : 'provider_error',
        error: parsed.message,
      });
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
    const geminiState = getGeminiClient() ? 'Configured' : 'Not Configured';
    const localBase = process.env.LOCAL_AI_BASE_URL?.trim() || 'http://localhost:11434/v1';
    const localModel = process.env.LOCAL_AI_MODEL?.trim() || 'llama3';
    console.log(`JARVIS Personal AI server listening on http://0.0.0.0:${PORT}`);
    console.log(
      `Zero-Budget AI -> Gemini Free Tier: ${geminiState} | Local AI: ${localBase} (${localModel})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});

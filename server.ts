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
        system_instruction: JARVIS_SYSTEM_INSTRUCTION,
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
        system_instruction:
          'You are JARVIS Personal AI Brain. Give concise, decisive, helpful responses in the user language (English, Hindi, or Hinglish).',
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
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: `Rewrite this WhatsApp message for ${body.recipientName || 'the recipient'} in a ${tone} tone. Keep it clear, natural, and ready to send:\n\n"${cleanDraft}"`,
        system_instruction: 'You rewrite WhatsApp messages concisely without unnecessary filler.',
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

    const body = req.body as { text?: string; mode?: string };
    if (!body?.text || typeof body.text !== 'string' || !body.text.trim()) {
      res.status(400).json({ error: 'Please provide text to summarize.' });
      return;
    }

    const mode = body.mode === 'email' || body.mode === 'conversation' ? body.mode : 'document';

    try {
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: `Summarize this ${mode} concisely like JARVIS, extracting key points and a clear suggested next step:\n\n${body.text.trim().slice(0, 12000)}`,
        system_instruction: JARVIS_SYSTEM_INSTRUCTION,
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

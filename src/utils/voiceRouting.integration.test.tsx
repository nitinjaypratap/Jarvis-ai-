/**
 * Headless voice-routing integration harness (jsdom).
 *
 * Covers STEP 2 of docs/ai-studio-prompt.txt without requiring a physical microphone:
 *   1. The four shouldExecuteVoiceTranscript() decision cases stated in the prompt.
 *   2. Mounting CommandCenterView with the hands-free wake loop enabled and dispatching
 *      synthetic 'jarvis-native-speech' CustomEvents (both bare and after a user tap).
 *   3. Verifying useWakeWordLoop exposes pause()/resume(), and verifying whether
 *      user-initiated capture ever allows >1 concurrent live SpeechRecognition session.
 */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ALWAYS_WAKE_STORAGE_KEY, shouldExecuteVoiceTranscript } from './wakeWordEngine';

// ── jsdom environment must be installed before importing React components ──
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://localhost/',
  pretendToBeVisual: true,
});
const g = globalThis as unknown as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
Object.defineProperty(g, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
  writable: true,
});
g.localStorage = dom.window.localStorage;
g.CustomEvent = dom.window.CustomEvent;
g.Event = dom.window.Event;
g.HTMLElement = dom.window.HTMLElement;
g.SVGElement = dom.window.SVGElement;
g.Node = dom.window.Node;
g.MutationObserver = dom.window.MutationObserver;
g.requestAnimationFrame = (cb: FrameRequestCallback) => dom.window.setTimeout(() => cb(Date.now()), 16);
g.cancelAnimationFrame = (id: number) => dom.window.clearTimeout(id);
g.IS_REACT_ACT_ENVIRONMENT = true;
if (!dom.window.matchMedia) {
  dom.window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// ── Fake SpeechRecognition tracking concurrent live sessions ──
interface FakeRecEvent {
  resultIndex: number;
  results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
}

const sessionStats = {
  active: 0,
  maxConcurrent: 0,
  totalStarted: 0,
  totalStopped: 0,
  totalAborted: 0,
  instances: [] as FakeSpeechRecognition[],
  log: [] as string[],
  reset() {
    this.active = 0;
    this.maxConcurrent = 0;
    this.totalStarted = 0;
    this.totalStopped = 0;
    this.totalAborted = 0;
    this.instances = [];
    this.log = [];
  },
};

class FakeSpeechRecognition {
  continuous = false;
  interimResults = false;
  lang = 'en-IN';
  onresult: ((ev: FakeRecEvent) => void) | null = null;
  onerror: ((ev: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  isLive = false;
  readonly id: number;

  constructor() {
    this.id = sessionStats.instances.length + 1;
    sessionStats.instances.push(this);
    sessionStats.log.push(`ctor#${this.id}`);
  }

  start() {
    if (!this.isLive) {
      this.isLive = true;
      sessionStats.active += 1;
      sessionStats.totalStarted += 1;
      if (sessionStats.active > sessionStats.maxConcurrent) {
        sessionStats.maxConcurrent = sessionStats.active;
      }
    }
    sessionStats.log.push(`start#${this.id}(cont=${this.continuous},active=${sessionStats.active})`);
  }

  stop() {
    if (this.isLive) {
      this.isLive = false;
      sessionStats.active -= 1;
      sessionStats.totalStopped += 1;
    }
    sessionStats.log.push(`stop#${this.id}(active=${sessionStats.active})`);
  }

  abort() {
    if (this.isLive) {
      this.isLive = false;
      sessionStats.active -= 1;
      sessionStats.totalAborted += 1;
    }
    sessionStats.log.push(`abort#${this.id}(active=${sessionStats.active})`);
  }

  emitFinalTranscript(transcript: string) {
    this.onresult?.({
      resultIndex: 0,
      results: [{ 0: { transcript }, isFinal: true }],
    });
  }
}

let mountedRoot: Root | null = null;

beforeEach(() => {
  sessionStats.reset();
  dom.window.localStorage.clear();
  const win = dom.window as unknown as Record<string, unknown>;
  win.SpeechRecognition = FakeSpeechRecognition;
  win.webkitSpeechRecognition = FakeSpeechRecognition;
});

after(() => {
  dom.window.close();
});

async function unmount() {
  const r = mountedRoot;
  mountedRoot = null;
  if (r) {
    await act(async () => {
      r.unmount();
    });
  }
  for (const el of Array.from(dom.window.document.body.children)) el.remove();
}

function makeCommandCenterProps(onSendCommand: (cmd: string, opts?: { fromVoice?: boolean }) => Promise<void>) {
  return {
    messages: [],
    tasks: [],
    alarms: [],
    preferences: [],
    hardware: {
      batteryLevel: 80,
      isCharging: false,
      online: true,
      networkType: 'wifi',
      flashlightOn: false,
      volumePercent: 50,
    },
    activeCall: null,
    consoleEvents: [],
    inlineConfirmation: null,
    autoListenForConfirmation: false,
    isProcessing: false,
    voiceOutputEnabled: false,
    orbState: 'idle',
    feelPhase: 'idle',
    activeProviderLabel: 'Local',
    agentTrace: [],
    onToggleVoiceOutput: () => undefined,
    onSendCommand,
    onSelectConfirmContact: () => undefined,
    onSelectConfirmPhone: () => undefined,
    onConfirmInlineAction: () => undefined,
    onCancelInlineAction: () => undefined,
    onDirectCallFromCard: () => undefined,
    onDirectWhatsAppCallFromCard: () => undefined,
    onDirectVideoFromCard: () => undefined,
    onDirectMessageFromCard: () => undefined,
    onAddPreference: () => undefined,
    onDeletePreference: () => undefined,
    onRefreshHardware: () => undefined,
    onToggleFlashlight: () => undefined,
    onSetVolumePercent: () => undefined,
    onOpenDevicePanel: () => undefined,
    onCallControl: () => undefined,
  };
}

// ── 1. Pure decision gate (exact 4 cases from STEP 2a) ──
test('1a. shouldExecuteVoiceTranscript: userInitiated=true, wakeLoopEnabled=true, hasWakeWord=false => true', () => {
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: true, wakeLoopEnabled: true, hasWakeWord: false }),
    true,
  );
});

test('1b. shouldExecuteVoiceTranscript: userInitiated=false, wakeLoopEnabled=true, hasWakeWord=true => true', () => {
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: false, wakeLoopEnabled: true, hasWakeWord: true }),
    true,
  );
});

test('1c. shouldExecuteVoiceTranscript: userInitiated=false, wakeLoopEnabled=true, hasWakeWord=false => false', () => {
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: false, wakeLoopEnabled: true, hasWakeWord: false }),
    false,
  );
});

test('1d. shouldExecuteVoiceTranscript: userInitiated=false, wakeLoopEnabled=false, hasWakeWord=false => true (wake loop off executes all transcripts)', () => {
  // Matches src/utils/wakeWordEngine.ts and wakeWordEngine.test.ts: when the hands-free
  // wake loop is disabled, everything returned by the recognizer is treated as a command.
  assert.equal(
    shouldExecuteVoiceTranscript({ userInitiated: false, wakeLoopEnabled: false, hasWakeWord: false }),
    true,
  );
});

// ── 2. CommandCenterView headless mount + synthetic 'jarvis-native-speech' ──
test('2a. CommandCenterView: bare jarvis-native-speech with wake loop ON gates non-wake chatter and executes wake-worded commands', async () => {
  dom.window.localStorage.setItem(ALWAYS_WAKE_STORAGE_KEY, 'true');
  const sent: Array<{ cmd: string; opts?: { fromVoice?: boolean } }> = [];
  const { CommandCenterView } = await import('../components/CommandCenterView');
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);

  await act(async () => {
    mountedRoot = createRoot(container);
    mountedRoot.render(
      createElement(
        CommandCenterView as unknown as ComponentType<Record<string, unknown>>,
        makeCommandCenterProps(async (cmd, opts) => {
          sent.push({ cmd, opts });
        }),
      ),
    );
  });

  // Without a prior tap or wake word, the hands-free wake gate must block background chatter.
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.CustomEvent('jarvis-native-speech', { detail: { text: 'open youtube' } }),
    );
  });
  const noticeText = container.textContent ?? '';
  assert.deepEqual(sent, [], 'Untapped non-wake speech while wake loop is ON must not execute');
  assert.ok(noticeText.includes('Say "Jarvis" first'), 'Expected wake-word guidance notice');

  // With the wake word present, the app-level handler executes immediately.
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.CustomEvent('jarvis-native-speech', { detail: { text: 'jarvis open youtube' } }),
    );
  });
  await unmount();

  assert.deepEqual(sent, [{ cmd: 'jarvis open youtube', opts: { fromVoice: true } }]);
});

test('2b. CommandCenterView: user taps mic then jarvis-native-speech {text:"open youtube"} executes directly with wake loop ON', async () => {
  dom.window.localStorage.setItem(ALWAYS_WAKE_STORAGE_KEY, 'true');
  const sent: Array<{ cmd: string; opts?: { fromVoice?: boolean } }> = [];
  const { CommandCenterView } = await import('../components/CommandCenterView');
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);

  await act(async () => {
    mountedRoot = createRoot(container);
    mountedRoot.render(
      createElement(
        CommandCenterView as unknown as ComponentType<Record<string, unknown>>,
        makeCommandCenterProps(async (cmd, opts) => {
          sent.push({ cmd, opts });
        }),
      ),
    );
  });

  // When wakeLoop.enabled is true, CommandCenterView passes isListening={isListening || wakeLoop.enabled}
  // so the mic toggle renders aria-label="Stop voice listening" even before the user taps it.
  const micBtn = container.querySelector(
    'button[aria-label="Start voice listening"], button[aria-label="Stop voice listening"]',
  ) as HTMLButtonElement | null;
  assert.ok(micBtn, 'Expected mic button in NeonCommandBar');

  await act(async () => {
    micBtn.click();
  });

  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.CustomEvent('jarvis-native-speech', { detail: { text: 'open youtube' } }),
    );
  });

  const observedMax = sessionStats.maxConcurrent;
  const observedLog = [...sessionStats.log];
  await unmount();

  assert.deepEqual(sent, [{ cmd: 'open youtube', opts: { fromVoice: true } }]);
  assert.ok(
    observedMax <= 1,
    `Expected at most 1 concurrent live SpeechRecognition session, observed maxConcurrent=${observedMax}; log=${observedLog.join(' -> ')}`,
  );
});

// ── 3. useWakeWordLoop pause()/resume() contract + single live session ──
test('3. useWakeWordLoop exposes pause()/resume() and releases its live session while paused', async () => {
  dom.window.localStorage.setItem(ALWAYS_WAKE_STORAGE_KEY, 'true');
  const { useWakeWordLoop } = await import('../lib/useWakeWordLoop');
  let api: ReturnType<typeof useWakeWordLoop> | null = null;
  const wakeCommands: string[] = [];

  function Harness() {
    api = useWakeWordLoop({
      lang: 'en-IN',
      onCommand: (cmd) => wakeCommands.push(cmd),
    });
    return null;
  }

  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  await act(async () => {
    mountedRoot = createRoot(container);
    mountedRoot.render(createElement(Harness));
  });

  assert.equal(typeof api!.pause, 'function', 'useWakeWordLoop must expose pause()');
  assert.equal(typeof api!.resume, 'function', 'useWakeWordLoop must expose resume()');
  assert.equal(sessionStats.active, 1, 'Wake loop should hold 1 active session when enabled');
  assert.equal(sessionStats.maxConcurrent, 1);

  // Hand mic to a user-initiated capture session
  await act(async () => {
    api!.pause();
  });
  assert.equal(sessionStats.active, 0, 'pause() must abort/release the wake loop session before PTT starts');

  const userRec = new FakeSpeechRecognition();
  userRec.continuous = false;
  userRec.start();
  assert.equal(sessionStats.maxConcurrent, 1, 'Only 1 live session during user capture');

  // Result arrives, stop user session, then resume wake loop
  userRec.emitFinalTranscript('open youtube');
  userRec.stop();
  assert.equal(sessionStats.active, 0);

  await act(async () => {
    api!.resume();
  });
  assert.equal(sessionStats.active, 1, 'resume() must re-arm the wake loop session');
  assert.equal(sessionStats.maxConcurrent, 1, 'Never more than 1 concurrent live session');

  await unmount();
});

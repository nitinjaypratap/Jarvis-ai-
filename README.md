# JARVIS — Personal AI Operating System

> A voice-first personal AI that runs as a web app **and** an Android APK, where an LLM decides *what action* to take and a hand-written Kotlin bridge performs it on the real device — calls, WhatsApp, alarms, flashlight, tasks, notes, screen automation — with a confirmation gate on anything destructive.

**Not** a chatbot with a UI. The core loop is:

```
speech  →  typed JSON action  →  real device side-effect  →  verified result (or honest failure)
```

---

## Status

| Check | Result |
|---|---|
| Typecheck (`npm run lint` → `tsc --noEmit`) | ✅ no errors |
| Unit tests (`node:test`) | ✅ **506 / 506 passing**, 67 test files |
| Production build (`npm run build`) | ✅ builds (~2.7 MB JS / 746 kB gzip) |
| Android APK | ✅ built in CI, published to the `latest-apk` release |
| Secrets in repo | ✅ none — `.env` is gitignored, `.env.example` only |

---

## Why this exists

Most "AI assistant" projects stop at text. JARVIS treats the model as a **router**, not an author: the model must return one of a fixed set of typed actions, and the app executes them deterministically. That makes voice control auditable and safe — the model can never improvise a tap.

If the request needs reasoning instead of an action (weather, translation, multi-step planning, general questions), the parser declines and delegates to the model. That split is deliberate and enforced by tests.

---

## Quick start

### Requirements
- **Node.js 22+** (recommended; the repo runs on 20 but dependencies warn below 22.18)
- For the APK: JDK 21, Android SDK 34, Android device on SDK 26+

### Run the web app

```bash
npm install --legacy-peer-deps
cp .env.example .env          # add your GEMINI_API_KEY (optional — see Provider modes)
npm run dev                   # http://localhost:3000
```

### Build the Android APK

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/JARVIS.apk
```

The APK ships prebuilt from CI — grab it from the **`latest-apk`** GitHub release.
Android app id: `com.jarvis.assistant`.

---

## Provider modes

JARVIS works with three backends and picks at runtime (`src/lib/api.ts`):

| Mode | When | API key lives |
|---|---|---|
| **Server** | `npm run dev`, or `VITE_API_BASE_URL` set | `.env` (`GEMINI_API_KEY`) — never sent to the browser |
| **Direct / BYOK** | APK or static host with no backend configured | the *user's* own key, `localStorage`, masked in logs |
| **Local** | Ollama / LM Studio / on-device MediaPipe | none — zero cloud calls |

`GET /api/health` reports what is configured:

```json
{"status":"ok","assistant":"JARVIS Personal AI","zeroBudgetOnly":true,
 "anyPrimaryConfigured":false,"providers":{"gemini":false,"ollama":false,"lmstudio":false}}
```

---

## How a voice command travels

```
1. Wake word or mic tap
     Web  : continuous SpeechRecognition ("Jarvis…") or push-to-talk
     APK  : Android SpeechRecognizer → 'jarvis-native-speech' event
2. Intent resolution — first match wins, no cloud needed
     YouTube intent → Settings intent → parseLocalCommand() → universal app command
     └─ no match → Gemini (server / BYOK / local), constrained to a 35-value action enum
3. Confirmation gate
     calls, WhatsApp calls/video calls, messages, deletions, shutdown → requiresConfirmation
4. Execution
     nativeBridge.ts → MainActivity → AccessibilityService / NotificationListener / hardware
5. Response
     spoken + logged, and never claims success it could not verify
```

The prompt/schema contract lives in `server.ts` (`JARVIS_SYSTEM_INSTRUCTION`, `JARVIS_RESPONSE_SCHEMA`); the offline parser is `parseLocalCommand()` in `src/utils/jarvisCommands.ts`.

---

## Voice command coverage (measured, not claimed)

Run against the real parser — reproducible via `src/utils/commandCoverage.test.ts`:

| Metric | Value |
|---|---|
| Spoken commands executed **offline** (no LLM, no internet) | **82.6%** of 86 realistic utterances |
| Parser hit-rate (action or spoken answer) | **88.4%** |
| Natural conversational phrasing (28 tricky utterances) | **96%** |
| Utterances correctly delegated to the model | all reasoning/multi-step cases |

| Category | Offline support |
|---|---|
| Time, date, alarms (set/list/delete), timers | ✅ 100% |
| Tasks & reminders, notes, memory (English + Hinglish) | ✅ 100% |
| Device: torch, volume, brightness, Wi-Fi, Bluetooth, hotspot, mobile data, DND | ✅ 100% |
| Hardware status: battery, RAM, CPU, storage, hotspot clients | ✅ 100% |
| Open/close apps, web search, tab navigation | ✅ 100% |
| Calls & WhatsApp (call, video call, draft message, call control) | ✅ 100% (gated) |
| Modes (coding / study / work), music, notifications | ✅ 100% |
| Ambiguous, multi-step, factual, creative | ⤳ delegated to the model |

Works in **English, Hindi and Hinglish**: `whatsapp pe Rahul ko video call karo`,
`kal subah 7 baje alarm lagao`, `mera ek task add karo office jaana hai`,
`Rahul ko whatsapp bhejo meeting 5 min me`.

---

## Hands-free wake word

Toggle **WAKE ON** above the command bar (Home dashboard). Persisted in
`localStorage` as `jarvis_always_wake_v1`.

- Say **"Jarvis"** → acknowledgement, then a **6-second** window for your command
- Fuzzy matching tolerates STT mis-hearings (`jarvis`, `jervis`, `jarvi`, `jarris`, …) while rejecting unrelated words (`service`, `survive`)
- Echo guard: ignores transcripts while JARVIS is speaking, so it cannot wake itself
- Restart throttle (2 s) because browser speech sessions end periodically

State machine and detection are pure functions in `src/utils/wakeWordEngine.ts`
(unit-tested, no DOM), driven by the `useWakeWordLoop()` hook.

> **Honest limits:** wake detection runs on Web Speech / Android speech, not a
> native low-power hotword model, so Always-On costs battery. A native keyword
> spotter (e.g. Sherpa-ONNX) is on the roadmap.

---

## Safety model

Designed around the assumption that a wrong action is far worse than no action.

- **Confirmation gates** — calls, WhatsApp calls/video calls, message sends, clear-all, shutdown and other destructive intents always require confirmation. Enforced in the prompt, the response schema, and the executor; a CI test asserts every side-effecting action keeps `requiresConfirmation`.
- **Anti-misdelivery recipient guard** — `isPlausibleRecipient()` rejects recipients that absorbed a connector phrase (`… Rahul ko bolo ki …`). If in doubt, the command goes to the model rather than sending to the wrong chat.
- **Honest failure** — if an action cannot be verified, JARVIS reports the fallback state instead of claiming success ("Fallback to Search", "requires a physical phone").
- **Ambiguity is not guessed** — e.g. "delete the gym alarm" with several matches lists the candidates instead of deleting one.
- **Server-side Firestore rules** — deny-by-default, owner-scoped, with shape validation per document kind; `security_spec.md` documents the invariants and adversarial payloads.

---

## Offline voice (optional)

`local_voice_server/` gives 100% local speech without cloud keys:

```bash
cd local_voice_server
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn server:app --host 127.0.0.1 --port 8000
```

faster-whisper (STT) + Coqui XTTSv2 (voice-cloning TTS). Guardrails: 25 MB upload cap,
audio-extension allowlist, voice-id regex, explicit CORS list. Point the app at it from
Voice Studio.

---

## Workspace

17 screens behind one sidebar (`WorkspaceTab` in `src/types/jarvis.ts`):

- **Core OS** — Home Dashboard, Home Studio, AI Brain Center, Voice Studio, Screencasting Guide
- **Productivity & Comms** — WhatsApp center, App Centre, Automation Engine v2, Productivity Suite, Contacts
- **System & Memory** — WiFi & Hotspot, Hardware Center, 3-Layer Memory, Activity Center
- **Config** — Settings Center, Desktop Python

Plus **Chronos** (`src/chronos/`): clock, timer, stopwatch, world clock, focus lock, quantum calculator and AR HUD modules, each with its own tests.

---

## Project layout

```
src/
  App.tsx                app shell, state, action executor
  components/            41 views (HUD orb, views, dialogs)
  utils/                 109 modules — offline intent parser, agents, engines, +67 test files
  chronos/               self-contained clock/calc/AR suite
  appAware/              app registry + runtime-generated automation skills
  lib/                   firebase, firestore store, nativeBridge, api, useWakeWordLoop
server.ts                Express + Vite host, Gemini contract, /api/jarvis/* routes
server/providers/        provider adapters + registry + validation
jarvis_whatsapp_operator/  standalone Kotlin WhatsApp engine, phases A–E, with tests
local_voice_server/      FastAPI Whisper + XTTS server
android/                 Capacitor Android project + Java/Kotlin native bridge
```

---

## Testing

```bash
npm run lint                      # tsc --noEmit
npx tsx --test src/**/*.test.ts src/*.test.ts server/**/*.test.ts   # 506 tests
```

`src/utils/commandCoverage.test.ts` pins 56 spoken commands to exact actions, enforces a
**≥80% offline coverage floor**, requires confirmation on every side-effecting action, and
asserts ambiguous phrasing still delegates to the model — so a regex edit cannot silently
drop voice support.

CI (`.github/workflows/main.yml`) runs typecheck → operator & WhatsApp tests → the voice
coverage/wake-word/TTS guards → build → `cap sync` → Gradle `assembleDebug`, then uploads
`JARVIS.apk` with a SHA-256 and publishes the `latest-apk` release.

> CI cannot validate on-device behaviour — accessibility-driven automation must be checked
> on real hardware. See `jarvis_whatsapp_operator/REAL_DEVICE_TEST_CHECKLIST.md`.

---

## Tech stack

React 19 · TypeScript 7 · Vite 8 · Tailwind 4 · Express 4 · Firebase 13.5 (Auth + Firestore)
· `@google/genai` 3.9 · Capacitor 7 · Kotlin/Java (AccessibilityService, NotificationListener)
· FastAPI + faster-whisper + XTTSv2

---

## Known limitations

Read these before filing issues — they are known, not hidden.

- **Distribution:** accessibility-based WhatsApp automation conflicts with WhatsApp's ToS and is not Play-Store friendly. Distribute the APK directly.
- **Repo size:** large media assets are committed (`public/` and duplicated generated assets under `android/`); the history is heavy. Migrating to Git LFS or release assets is planned.
- **Bundle:** single ~2.7 MB JS chunk; view-level code splitting is pending.
- **`src/App.tsx` is a monolith** (~5.8k lines) and `server.ts` ~1.5k; both are being decomposed.
- **Wake word** uses browser/Android speech, not a native low-power hotword model.
- **No LICENSE file yet** — all rights reserved until one is added.

---

## Contributing

Branch off `main`, keep the coverage guard green, and run the real-device checklist for any
change touching `android/` or `jarvis_whatsapp_operator/`.

---

## Disclaimer

JARVIS automates your own device with your own permissions. Respect the terms of service of
any app it drives, never automate messaging on accounts you do not own, and keep the
confirmation gates enabled. The author is not responsible for misuse.

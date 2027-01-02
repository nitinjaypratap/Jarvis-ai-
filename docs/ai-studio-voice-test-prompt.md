# Google AI Studio — voice test prompt (paste this)

## Seedhi baat: AI Studio mic test NAHI kar sakta

Wo cloud/browser sandbox hai — uske paas **audio input nahi**, isliye:

| Cheez | AI Studio test kar sakta hai? |
|---|---|
| `npm run lint` (tsc), unit tests, `npm run build`, APK build | ✅ haan |
| Voice **routing logic** (transcript → executor), fake event dispatch karke | ✅ haan — niche wala harness |
| Asli microphone capture (`SpeechRecognition` / `RecognizerIntent`), loudness, Hindi accent, wake-word sunna | ❌ kabhi nahi — sirf aapke phone par |

Matlab: AI Studio se "code sahi hai" confirm ho jayega; "phone ne suna ya nahi" sirf aap bata sakte ho. Dono chahiye.

---

## Paste-ready prompt

```
You are working in the Jarvis-ai- repository (Vite + React 19 + tsx server, Capacitor Android).
Do NOT push to GitHub and do NOT create a pull request. Commit locally and report.

STEP 0 — state what you are on
Run and paste the exact output of:
  git log --oneline -8
  git status --porcelain
If the commits "fix(voice): stop tap-to-talk transcripts..." and "feat(chronos): 29 tone ringtone
library..." already exist in the branch, DO NOT apply any patch — say "patch already present" and
continue. Only if they are absent, apply the attached patch with:
  git apply --check jarvis-voice-branch-full.patch   (must print nothing / exit 0)
  git apply jarvis-voice-branch-full.patch
Never apply a patch twice. package-lock.json must stay out of commits.

STEP 1 — full automated verification (paste real exit codes, no summarising)
  npm install --legacy-peer-deps
  npm run lint
  npx tsx --test $(find src -name '*.test.ts' -o -name '*.test.tsx' | sort)
  npm run build
Report: tsc diagnostics count, the '# tests / # pass / # fail' lines verbatim (the expected baseline
is 559 tests, 0 failures), and the vite build line. If anything fails, stop and paste the failure
verbatim — do not "fix" source files to make a test pass, and do not weaken an assertion.

STEP 2 — headless voice-routing test (this is the part that replaces "can you test voice")
The bug that was fixed: with the hands-free wake loop ON, a tapped orb transcript that did not
contain the wake word was silently dropped, and the tap started a second SpeechRecognition while the
loop already held the single live session, so the browser aborted the capture and showed nothing.
Prove the routing is correct WITHOUT a microphone:

  a) Write src/utils/voiceRouting.integration.test.tsx using jsdom (already a devDependency) that:
     - imports shouldExecuteVoiceTranscript from src/utils/wakeWordEngine.ts and asserts the four
       decision cases: (userInitiated=true, wakeLoopEnabled=true, hasWakeWord=false) => must execute;
       (userInitiated=false, wakeLoopEnabled=true, hasWakeWord=true) => must execute;
       (userInitiated=false, wakeLoopEnabled=true, hasWakeWord=false) => must NOT execute;
       (userInitiated=false, wakeLoopEnabled=false, *) => must NOT execute.
     - mounts the speech surface used by CommandCenterView in jsdom (or, if it cannot be mounted
       headlessly, dispatches window events) and dispatches a synthetic 'jarvis-native-speech'
       CustomEvent with detail {text:'open youtube'} while the wake loop is enabled, then asserts the
       app-level handler received a command to execute (spy on the executor / the native-launch
       helper), and that it did NOT only feed the wake-word parser.
     - asserts useWakeWordLoop exposes pause()/resume() and that a user-initiated capture path calls
       pause() before starting recognition and resume() after the result arrives (stub
       window.SpeechRecognition / webkitSpeechRecognition with a fake that records how many live
       sessions existed at once, and assert never more than one).
  b) Run it: npx tsx --test src/utils/voiceRouting.integration.test.tsx
  c) Paste the full output. If a case fails, paste the failing assertion and the surrounding code —
     do not change the production code until I approve the diagnosis.

STEP 3 — regression guards that must remain true (paste PASS/FAIL for each, from source)
  - src/chronos/ChronosQuantumSuite.tsx contains no performance.now(), no requestAnimationFrame,
    no "remainingSec - 1"; it imports ../utils/timekeeping.
  - src/utils/wakeWordEngine.ts still exports shouldExecuteVoiceTranscript.
  - src/components/SidebarNav.tsx has no "label: 'WhatsApp'", no "label: 'Productivity Suite'",
    no "label: 'Contacts Database'", and keeps 'App Centre' + 'Automation Engine v2'.
  - no 'label: 'WhatsApp'' in SidebarNav, and soundEngine.setMuted() must not call stopAlarmLoop().
  - package-lock.json is not staged.

STEP 4 — CI
Add src/utils/voiceRouting.integration.test.tsx to the "Run Chronos Timekeeping & Quantum Suite
Guards" step's tsx --test list (or the voice step) so it runs on push to main.

STEP 5 — commit + report
Commit as:
  test(voice): headless routing harness for tap-to-talk regression
Then report in this exact format:
  HEAD: <sha>
  lint: <exit code>
  tests: <# tests / # pass / # fail>
  build: <exit code> <vite line>
  routing harness: <pass/fail per assertion>
  guards: <PASS/FAIL list>
  files changed: <git show --stat>
  NOT DONE / UNCERTAIN: <anything you could not verify and why>
Do not claim anything passed that you did not actually run.
```

---

## Jo AI Studio se nahi aa sakta — wo aap phone par 2 min me

Preview URL ko **phone ke Chrome** me khol ke (in-app preview iframe me mic permission nahi hoti):

| # | WAKE pill | Action | Expected |
|---|---|---|---|
| 1 | OFF | orb tap → "open youtube" | system "Speak to JARVIS…" sheet → YouTube khulta hai |
| 2 ⭐ | ON | orb tap → "open youtube" (bina "Jarvis") | **chalta hai** — yehi regression thi |
| 3 | ON | bina tap → "Jarvis, what time is it" | jawab aata hai |
| 4 | ON | bina tap → "what time is it" | chup rehta hai (sahi) |

Fail hone par batao kaun sa case + screen par kya text aaya ("Microphone: not-available." = native/STT
problem; transcript dikhā par action nahi = routing; kuch transcribe hi nahi hua = permission/mic).
Case 3/4 aur Hindi accent (`MainActivity.java:1588` par hardcoded `en-IN`) sirf **APK** par test honge.

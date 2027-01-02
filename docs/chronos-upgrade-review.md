# CHRONOS Upgrade — Review + Revised Master Prompt

Date: 2027-01-02 · Repo: `Jarvis-ai-` · Branch head: `9e5fed7`
Sab facts niche repo se verify kiye gaye hain (file:line diya hai), assumption nahi.

---

## 1. Verdict on your idea

| Your item | Verdict | Why (verified) |
|---|---|---|
| 1. ⚙ Settings button beside FX | **Do it — cheap** | Suite header me koi Settings/gear icon nahi (only `Home, Clock, Globe2, Watch, Timer, AlarmClock, CalendarClock, Calculator, Sparkles, Volume2/VolumeX, BellRing`) |
| 2. STREAM_ALARM loudness fix | **Already done — drop the premise** | `JarvisAlarmService.java:144-150` already sets `USAGE_ALARM` + `CONTENT_TYPE_SONIFICATION`. Alarm media volume hi use hota hai, STREAM_MUSIC nahi. |
| 2. `AlarmManager.setAlarmClock()` | **Already done** | `JarvisAlarmScheduler.java:104` = `am.setAlarmClock(new AlarmManager.AlarmClockInfo(triggerAt, showPi), alarmPi)` (Doze-exempt + status-bar alarm icon). |
| 2. Gradual volume ramp | **Genuinely missing** | `MediaPlayer.setVolume()` service me kahin call nahi; `player.setLooping(true)` (`:151`) → flat, sudden blast. |
| 3. Volume / Hz / vibration / test row | **Genuinely missing (JS + Java both)** | `AlarmsPanel.tsx` me `ALARM_TONES.map` (117) + `Volume2` icon (210) hi hai — koi `input type="range"`, koi vibration control nahi. Java side `JarvisAlarmService.java` me **`Vibrator` import bhi nahi**. |
| 4. 25+ built-in ringtones | **Right goal, wrong layer** | Aaj sirf 3 tones: `AlarmToneId = 'pulse' \| 'chime' \| 'radar'` (`src/chronos/types.ts:5`, `ALARM_TONES` 152-156). Par native service tone **ignore** karti hai — wo hamesha system default TYPE_ALARM bajati hai. 25 WebAudio presets = 25 decorative labels. |
| 5. + Add custom sound | **Do it, but storage plan must change** | `@capacitor/filesystem` installed nahi (sirf `core`, `android`, `cli`), aur JS→Java koi file-write bridge nahi. Blobs abhi localStorage me jayen to quota crash. Recorder/`MediaMetadataRetriever` theek, par pipeline pehle decide karo. |
| 6. Lock-screen image/video/animation | **Needs a new native Activity** | `USE_FULL_SCREEN_INTENT` manifest me declared hai (`:140`) par **koi Java file use nahi karti** — `setShowWhenLocked` / `TURN_SCREEN_ON` / `dismissKeyguard` grep = 0 hits. `JarvisAlarmActivity` jaisa kuch exist nahi karta. |
| 7. Android health check | **Do it — cheaper than you think** | `ProductivityView.tsx:412` already does the exact-alarm hint pattern (`canScheduleNativeExactAlarms()`), reuse it. Battery: `PowerManager.isIgnoringBatteryOptimizations()` **bina permission ke read** hota hai; sirf auto-exempt ke liye `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` chahiye (manifest me nahi hai). |
| 8. Timetable tab + shade sync | **Do it as a VIEW, not a new store** | `ScheduledTask` me already `startTimeHHMM`, `endTimeHHMM`, `dateKey`, `focusLockEnabled`, `blockedApps` hai (`src/utils/chronosSchedule.ts:86-105`) — bas `alarmEnabled` + `mediaRef` add karo. Shade card ready: `GlobalGestureShell.tsx:471` `data-testid="control-shade-right-now"` with `rightNow.badge/title/detail` props. |
| 9. Search-only hidden templates | **Do it — trivial, UI-only** | Koi conflict nahi. (Aapne 4 roles likhe, 3 chips — 4th chip chahiye ya "Daily Worker" ko search-only rakhein.) |
| 10. AI + offline voice timetable | **Mostly built already** | `DualModeMicButton.tsx` exist karti hai; parser side `jarvisCommands.ts` me `parseAlarmTime` (:82), `parseTimerDurationSeconds` (:113), `getNextAlarmDate` (:208), `formatRelativeAlarmCountdown` (:237) already Hinglish-aware. Naya sirf multi-slot ("7 baje workout, 8 baje study") parser + preview card hai. |
| 11. Home Dashboard / Reactor control | **Exposure work, not new logic** | `handleAddAlarm` (App.tsx:1729) already `scheduleNativeAlarm()` + Google sync karta hai; `onAddAlarm={handleAddAlarm}` (:4803) exists; `ArcReactorCoreVisual.tsx` = aapka "Reactor". Bas quick-action chips + command routing chahiye. |
| 12. Tests | **Do it, add on-device checklist** | `chronosUpgrade.test.ts` exist nahi karta. Par `dumpsys alarm`, STREAM_ALARM loudness, lock-screen overlay ko unit test nahi pakad sakta — wo sirf phone par check hoga. |

---

## 2. The 5 changes that would actually improve the idea

### A. Ringtone ko "preset label" se "generated audio asset" banao ← **sabse bada fix**
Problem: aap 25 tones + Hz slider + shape + ramp maang rahe ho, aur ye sab **Web Audio** ki cheezein hain. Phone par alarm tab bajta hai jab WebView zinda nahi hota — us waqt `soundEngine.ts` ka koi existence nahi. Current native path (`JarvisAlarmService.startAlarmPlayback()`) hardcoded system ringtone bajata hai, isliye aaj tone selection **Android par bilkul inert** hai.

Fix (ek pipeline, saare items solve):
1. Preset table data-driven banao: `{ id, name, category, waves: [{hz, type, dur, gain, delay, sweep}], cadenceMs, rampSec }`.
2. JS me `OfflineAudioContext` se 2-4 s render karo → **WAV bytes** (PCM 16-bit, 44.1 kHz). Ye Hz/shape/cadence/ramp sab bake kar deta hai.
3. WAV blob ko app files dir me likho (naya `@JavascriptInterface writeAlarmSound(id, base64Wav) → file:// path`, ya `@capacitor/filesystem` add karo) aur path ko `scheduleNativeAlarm(..., toneUri)` me pass karo.
4. Service: `player.setDataSource(this, Uri.parse(toneUri))` with `USAGE_ALARM` (already correct) + `setVolume()` ramp + `Vibrator` pattern.
Result: **ek hi tone definition** in-app preview, full-screen alarm, aur lock-screen ring teeno jagah same bajata hai. Iske bina aapka "genuinely playable via Web Audio **and** native Android" requirement poora nahi hoga.

### B. Alarm stores abhi **do** hain — teesra mat banao
- `workspace.alarms` (`JarvisAlarm`: label/hour/minute/daysLabel) → voice + Productivity, `handleAddAlarm` + JS ringer `findMatchingAlarm` (App.tsx:1211)
- Chronos `jarvis_cq_alarms_v1` (`ChronosAlarm`: hour/minute/days[]/tone/snoozedUntilMs) → mirror ab `6fe807f` se native

Timetable bell (item 8) teesra store banega to phone ek hi slot ke liye 2-3 baar ring karega, aur "next alarm" chip Galat value dikhayega. **One scheduler, one record type**: `ChronosAlarm` ko superset banao (`source: 'chronos'|'voice'|'timetable'`, `toneUri`, `volume`, `vibration`, `mediaRef`) aur voice path ko usi par migrate karo; purane `workspace.alarms` ko ek baar migrate-and-hide karo.

### C. Alarm par mute kabhi apply nahi hona chahiye ← **real bug, abhi**
`soundEngine.ts:17-18` `ensureCtx()` returns null jab `muted` true hai, aur `startAlarmLoop()` (:151-157) me `if (!this.muted) this.playAlarmBurst(toneId)`. Chronos header ka 🔇 (FX/SFX mute) toggle **alarms aur timer ko silent** kar deta hai. Loud-alarm feature banane se pehle ye split karo: `uiSfxMuted` vs alarm audio — alarm hamesha bole (sirf "Alarm silent mode" naam ka explicit, visible, distinct toggle hi alarm roke).

### D. Lock-screen media = naya Activity + honest OEM reality
Minimum native work:
- `JarvisAlarmActivity` (manifest me `showWhenLocked`/`turnScreenOn` ya `setShowWhenLocked(true)` + `FLAG_TURN_SCREEN_ON`, `excludeFromRecents`, `launchMode=singleInstance`)
- `showIntent` abhi `MainActivity` par jaata hai (`JarvisAlarmScheduler.java:95-101`) → usi ko new Activity par point karo, extras me `imageUri/videoUri/animKey`
- Android 14+ `USE_FULL_SCREEN_INTENT` **sirf calling/alarm apps** ke liye hai — app ko alarm category manifest + notification `CATEGORY_ALARM` chahiye, warna OEM (Vivo/Xiaomi aapke phone par) intent silently drop kar dega. Fallback: high-importance notification + full-screen tap.
- Video/animation background par loop = `MediaPlayer` audio **off** (already USAGE_ALARM baj raha hai) taaki do awaaz na aaye.

### E. Snooze abhi **app-side** hai — isko native banao
`handleSnoozeAlarm()` (suite) sirf `snoozedUntilMs = Date.now()+5min` set karta hai. Alarm ke waqt app kill kar diya → snooze ka koi scheduler nahi. Aapne "phone band-chalu se matlab nahi" bola tha, to snooze ko bhi `setAlarmClock()` one-shot (ya `ACTION_ALARM_TRIGGER` repeat reschedule) se re-arm karna hoga. Ye missing piece loud-alarm story ka aakhri gap hai.

---

## 3. Jo aapke plan me missing hai (add these)

1. **Snooze native re-arm** (E upar).
2. **Burst cadence, sirf Hz nahi** — 1 kHz sine phone speaker par loud nahi hota; alarm ki effectiveness `on/off` burst pattern se aati hai (Rise/Alarmy style). Preset me `cadenceMs` + `duty` rakho, aur "Escalate after N snoozes" option.
3. **Vibration "intensity" honest note** — API 26+ `VibrationEffect.createOneShot(amplitude)` par zyadatar OEMs amplitude ignore karte hain. Pattern (Gentle/Heartbeat/Strong Pulse) + repeat count reliable hai; "intensity" slider ko preview-only ya pattern-count banao, warna "kaam nahi kar raha" lagega.
4. **Long-press / gesture to dismiss** — half-asleep accidental swipe se alarm band ho jata hai. "Hold 2s to dismiss", optional "shake to snooze" (accelerometer) add karo. Focus-Lock wale tasks ke liye dismiss ko proof se gate karo (already `forceLocked` model hai).
5. **Media attachments ke liye IndexedDB/Filesystem, localStorage nahi** — aaj `saveScheduleTasks()` localStorage me `slice(0,120)` tasks rakhta hai, aur `ProofVerificationRecord` me image bytes **store nahi hote** (isliye abhi quota safe hai). Image/video/gif base64 dalte hi ~5 MB quota crash + JSON parse hang hoga. Rule: blob → IndexedDB key; record me sirf `mediaRef: 'idb://tone/xyz'`.
6. **Custom sound source honesty**: Spotify/YouTube DRM streams alarm ki tarah play nahi ho sakte (offline me bilkul nahi). Aapka fallback-note sahi hai, par better option: **Android system ringtone picker** (`RingtoneManager.ACTION_RINGTONE_PICKER` intent) — user ke phone par already 30-100 asli tones hain, free, offline, loud. Ye "25 built-in" se bhi zyada value deta hai, ~1 ghante me.
7. **DND/Volume-state awareness**: alarm ke waqt agar `STREAM_ALARM` volume 0 hai to koi ramp madad nahi karega → health check me 4th row: "Alarm volume level" + direct `ACTION_VOLUME_CONTROL`/settings jump.
8. **Regression guards** (CI me already `chronosRealtime.test.ts` + `chronosWallClock.mount.test.tsx`): naya prompt me line daalo ki **`performance.now()`, `requestAnimationFrame`, `remainingSec - 1` wapas suite me na aayein** aur `wakeWordEngine.shouldExecuteVoiceTranscript()` routing par touch na ho — warna AI Studio pichle do fix palat dega.
9. **`payload` naye fields `src/types/jarvis.ts` me** add karo (repo convention), aur `ActivityCategory` me naya category mat ghusedo bina union update — `logActivity(..., 'system')` pattern already alarm/timer ke liye use hota hai.

---

## 3b. Decisions taken (2027-01-02, by the user)

| # | Decision | Consequence for the build |
|---|---|---|
| 1 | **Tone source = both** | `14A` ships the synth preset registry + `OfflineAudioContext` WAV render (JARVIS/HUD tones, honors Hz/ramp/cadence) **and** `14B` adds the Android system ringtone picker (`ACTION_RINGTONE_PICKER`) as the loud-offline default. Records store either `toneId` (synth) or `toneUri` (picked/custom) — one `resolveRingtoneUri()` in front of the service decides. |
| 2 | **Unify alarm stores now** | One `AlarmRecord` type (superset of `ChronosAlarm` + `JarvisAlarm`: `source: 'chronos'\|'voice'\|'timetable'`, `hour`, `minute`, `days[]`/`daysLabel`, `enabled`, `tone`, `volume`, `rampMs`, `vibration`, `snoozedUntilMs`, `mediaRef`), one scheduler entry point (`upsertNativeAlarm(record)` / `clearNativeAlarm(id)`), one JS catch-up loop. `workspace.alarms` migrates into it on first load (keep the old key as read-only source, then stop writing it); the voice path (`handleAddAlarm`, `findMatchingAlarm`) switches to the shared store so one alarm can never ring twice. |
| 3 | **Phone-verify the voice fix before writing 14A** | No Chronos audio code is written until the tap-to-talk cases are confirmed on device. Reason: `eae6a76` changed the routing path that item 11 (Reactor voice) will reuse — verifying first keeps bug attribution clean. |

---

## 4. Revised build order (ship-friendly)

**Phase 14A — Audio truth (JS only, zero APK risk)** · ~half day
- C: alarm/SFX mute split · preset registry (25 tones) · OfflineAudioContext WAV render + preview · volume/Hz/cadence/ramp state · `chronosUpgrade.test.ts` (count/unique ids/Hz clamp/independent alarm-vs-timer persistence)

**Phase 14B — Native ring (Java, needs APK build)** · ~1 day
- `writeAlarmSound` bridge + `scheduleNativeAlarm(..., toneUri, volume, rampMs, vibrationPattern)` signature extension · service me `setVolume()` ramp + `Vibrator` patterns · B: single alarm store · E: native snooze re-arm · health check (exact alarm / notifications / battery / alarm-volume) · on-device: `adb shell dumpsys alarm | grep jarvis`, ring-with-screen-off, 0 % media volume test

**Phase 14C — Timetable + Shade + Reactor** · ~half day
- Timetable = view over `ScheduledTask` (+`alarmEnabled`, `mediaRef`) · one-tap bell → same alarm store · `rightNow` card me active slot · Home/Reactor quick chips + voice commands reusing `parseAlarmTime`/`parseTimerDurationSeconds`

**Phase 14D — Templates + AI voice + Lock-screen media** · 1-1.5 days (highest OEM risk, last)
- search-only role templates + 4 chips · multi-slot Hinglish parser + AM/PM preview card · Gemini toggle · `JarvisAlarmActivity` full-screen image/video/animation + Android 14 FSI caveats

---

## 5. Corrected Master Prompt (paste-ready)

> Upgrade Chronos/Alarms/Schedule (`src/chronos/*`, `src/utils/timekeeping.ts`, native `JarvisAlarm{Receiver,Scheduler,Service}.java`) **without breaking** Phases 01–13.6, WhatsApp Hub, Voice Lab, GlobalGestureShell.
>
> **Hard constraints (do not regress):**
> - Stopwatch/timer/alarm state stays anchored to absolute epoch ms via `src/utils/timekeeping.ts` and persists to `jarvis_chronos_stopwatch_v2` / `jarvis_chronos_timer_v2` / `jarvis_chronos_alarm_fire_v2`. Do **not** reintroduce `performance.now()`, `requestAnimationFrame` elapsed math, or `remainingSec - 1` per-tick decrementing. `src/chronos/chronosRealtime.test.ts` + `chronosWallClock.mount.test.tsx` must stay green.
> - CHRONOS Clock and QUANTUM Calc remain separate apps (no module switcher).
> - Voice routing must keep using `shouldExecuteVoiceTranscript()`; do not gate user-initiated transcripts on the wake word.
> - Sidebar keeps only App Centre + Automation Engine v2 in "Productivity & Comms"; WhatsApp opens from its App Centre tile.
>
> **1. Alarm audio must not depend on UI sound mute.** Split `soundEngine` mute into `uiSfxMuted` (clicks/toggles) and alarm audio; alarms and timers always audible unless an explicit, clearly labelled "Silence alarms" setting is on.
>
> **2. Ringtone engine (25+ built-ins, one source of truth).** Replace `AlarmToneId = 'pulse'|'chime'|'radar'` with a data-driven registry of ≥25 presets in 5 categories (Loud Wake-Up, Classic Bells, Soft Chimes & Zen, Electronic/Sci-Fi HUD, Rhythmic Pulses). Each preset = `{id, name, category, waves[], cadenceMs, duty, rampMs, defaultVolume}`. Render each preset to a real WAV via `OfflineAudioContext`, store the blob in **IndexedDB** (never localStorage) keyed by `id`, and expose `{@code previewTone(id, opts)}` for in-app test. No preset may render silence — assert peak amplitude in tests via a decoded PCM buffer.
>
> **3. Native playback must honor the chosen tone.** Add a `@JavascriptInterface writeAlarmSound(id, base64Wav)` (or `@capacitor/filesystem`) that writes the WAV into the app's files dir and returns its `file://` Uri. Extend `scheduleNativeAlarm(id, label, hour, minute, daysLabel, toneUri, volume, rampMs, vibrationPattern)` and pass it through `JarvisAlarmScheduler` → `JarvisAlarmReceiver` → `JarvisAlarmService`. Keep `AudioAttributes.USAGE_ALARM` and `AlarmManager.setAlarmClock()` (already present) — do not change them to `setExact*`.
>
> **4. Gradual ramp + haptics.** In `JarvisAlarmService`: replace `setLooping(true)` with a scheduled burst loop honoring `cadenceMs`, ramp `MediaPlayer.setVolume(0 → target)` over `rampMs`, and drive `Vibrator` with patterns `Gentle | Heartbeat | Strong Pulse | Vibrate only`. `VIBRATE` permission already exists. Treat amplitude/intensity as best-effort (many OEMs ignore it) — patterns must remain meaningful without it.
>
> **5. Alarm & Timer audio UI.** In `AlarmsPanel.tsx`: active ringtone name row that opens the full ringtone picker sheet in one tap; directly below it — volume slider, frequency slider clamped 250–2500 Hz with shape presets (Chime/Soft Pulse/Classic Beep/Loud Siren), burst cadence, vibration controls, and a Test/Preview button. Alarm and Timer settings stay independent and each persists separately. Big tap targets, bottom-sheet on mobile.
>
> **6. Custom sounds.** "+ Add Sound" supporting: local audio file, in-app mic recording (MediaRecorder → preview → name → save), local video (attach/play via `MediaMetadataRetriever`/`MediaPlayer`, honest notice when the WebView cannot decode), and **system ringtone picker** via `RingtoneManager.ACTION_RINGTONE_PICKER` (preferred loud+offline source). Streaming links (YouTube/Spotify) may be saved only as a labelled *launch-on-open* extra paired with a loud local fallback — state plainly that DRM streams cannot ring an alarm. Rename/delete supported. All bytes in IndexedDB; records store `mediaRef` only.
>
> **7. Timetable tab beside Schedule — a view, not a new store.** Extend `ScheduledTask` with optional `alarmEnabled: boolean` and `mediaRef: string | null`; render the Timetable tab from the existing `loadScheduleTasks()` data so CRUD, streaks and Focus-Lock stay consistent. One-tap 🔔 converts a slot into a real alarm in the single alarm store. Sync the active slot into `GlobalGestureShell`'s `rightNow` card (`data-testid="control-shade-right-now"`).
>
> **8. Hidden role templates.** Student/Teacher/Manager/Daily-Worker templates ship hidden; they render **only** while the search field has a query (plus 4 tiny hint chips). Tapping a template previews slots and asks "Add N slots?" before writing.
>
> **9. Voice + AI timetable.** Reuse `DualModeMicButton` and the existing parsers in `src/utils/jarvisCommands.ts` (`parseAlarmTime`, `parseTimerDurationSeconds`, `getNextAlarmDate`); add a multi-slot Hinglish/Hindi/English parser that infers AM/PM from words like subah/dopahar/shaam/raat and shows an editable preview card before saving. Add an "AI Timetable Mode" toggle in Chronos settings that prefers Gemini when configured and degrades to the offline parser otherwise.
>
> **10. Chronos settings sheet + health check.** Add a gear button in the suite header next to FX/mute (both desktop bar and mobile row 2) opening a settings sheet containing: sound/ringtone defaults, alarm-vs-timer independence, and live Android status rows — Exact-alarm permission (reuse `canScheduleNativeExactAlarms()` + `openNativeExactAlarmSettings()`), notification permission, **alarm stream volume**, battery-optimization state (`PowerManager.isIgnoringBatteryOptimizations`, read-only; deep-link to battery settings, no new permission unless auto-exempt is required).
>
> **11. Home Dashboard / Reactor integration.** Surface next-alarm + active-slot chips on the Home dashboard/Reactor, quick actions that jump straight to Alarms / Timer / Timetable (`openChronosSuite('chronos', tab)` already supports tab deep-links), and make commands like "Subah 6:30 ka alarm lagao", "10 minute ka timer lagao", "Aaj ka timetable dikhao", "8 baje study timetable me add karo" work from the Home/Reactor input and voice path without entering Chronos.
>
> **12. Lock-screen alarm media.** New `JarvisAlarmActivity` with `setShowWhenLocked(true)`/`FLAG_TURN_SCREEN_ON`, `excludeFromRecents`, single-instance, launched from the existing `showIntent` (currently `MainActivity`), rendering attached image/video/animation (muted, looping) plus title, Snooze, Dismiss; fall back to the animated JARVIS clock when nothing is attached. Snooze and dismiss must cancel the native sound and **re-arm snooze via AlarmManager**. Document Android 14 `USE_FULL_SCREEN_INTENT` restrictions and provide a notification-CATEGORY_ALARM fallback when the OEM blocks it.
>
> **13. Verification.** `src/chronos/chronosUpgrade.test.ts`: ≥25 unique tone ids, no silent preset (decoded peak > threshold), Hz clamp 250–2500, independent alarm/timer persistence, custom-source validation, media-ref validation (no blobs in records), template hidden-by-default filter, multi-slot parser AM/PM cases, `rightNow` active-slot lookup. Run `npm run lint` (`tsc --noEmit`), `npm run build`, and the full `npx tsx --test` suite; report files changed + counts. Then on-device: `adb shell dumpsys alarm | grep jarvis` shows the pending `setAlarmClock` entry, ring with screen off at 0 % media volume, vibration patterns, lock-screen media overlay, reboot → alarm still fires, snooze after force-kill.

---

## 7. Fast phone verification of `eae6a76` (no APK build needed)

The tap-to-talk fix lives entirely in JS, so it can be verified before any APK or CI run:
open the sandbox preview URL **in Chrome on the phone** (the in-app preview iframe is
sandboxed and has no mic permission; `webkitSpeechRecognition` exists in Chrome/Edge only).

| # | WAKE pill | Action | Expected |
|---|---|---|---|
| 1 | OFF | tap orb → say "open youtube" | system "Speak to JARVIS…" sheet → YouTube opens |
| 2 ⭐ | ON | tap orb → "open youtube" (no wake word) | **still works** — this was the regression |
| 3 | ON | no tap: "Jarvis, what time is it" | answers hands-free |
| 4 | ON | no tap: "what time is it" | stays silent (correct) |

Console (`chrome://inspect-able`, or just watch the screen): transcript visible but no action =
JS routing; sheet never opens and notice says **"Microphone: not-available."** = native/speech
service; Hindi words coming out English = hardcoded `en-IN` at `MainActivity.java:1588`
(APK-only path, not the browser).

Same 4 cases must then be repeated on the APK, because Capacitor uses
`RecognizerIntent` instead of the browser's recognizer.

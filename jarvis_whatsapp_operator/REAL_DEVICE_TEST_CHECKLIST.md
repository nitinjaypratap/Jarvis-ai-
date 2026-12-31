# JARVIS WhatsApp Operator — Real-Device Test Matrix & Spck Editor Guide

**Operator:** Boss King Nitinjay Pratap  
**Budget:** $0 (Zero-cost, mobile-first)  
**Target:** Official `com.whatsapp` app via Android AccessibilityService + NotificationListenerService + Intents (ZERO WhatsApp server/socket APIs)

---

## 1. Final File Tree (`jarvis_whatsapp_operator/`)

```text
jarvis_whatsapp_operator/
├── android/
│   ├── build.gradle
│   ├── AndroidManifest.merge.xml
│   └── app/src/main/
│       ├── res/xml/accessibility_service_config.xml
│       ├── res/values/strings.operator.xml
│       └── java/com/jarvis/operator/
│           ├── phasea/
│           │   ├── JarvisRecipientRouter.kt
│           │   ├── SmartFuzzyMatcher.kt
│           │   └── WhatsAppSearchExecutor.kt
│           ├── phaseb/
│           │   ├── JarvisNotificationListener.kt
│           │   └── ActiveConversationReader.kt
│           ├── phasec/
│           │   ├── MediaExtractor.kt
│           │   ├── GeminiVisionClient.kt
│           │   └── VoiceNoteConsentHelper.kt
│           ├── phased/
│           │   ├── GhostOverlayService.kt
│           │   └── JarvisHaptics.kt
│           └── phasee/
│               ├── EncryptedKeyStore.kt
│               ├── JarvisOperatorAccessibilityService.kt
│               ├── JarvisNative.kt
│               └── JarvisOperatorHudActivity.kt
├── hud/
│   └── index.html
├── skill_cards/
│   └── whatsapp_operator_skill.json
├── tests/
│   └── operatorCore.test.mjs
└── REAL_DEVICE_TEST_CHECKLIST.md
```

**Preservation Guarantee:** Zero existing files in `android/app/src/main/java/com/jarvis/assistant/` (MediaProjection, screen casting, existing Accessibility service, gesture dispatch, overlay windows) were modified or deleted.

---

## 2. Step-by-Step Placement in Spck Editor (No PC)

1. **Create Kotlin package directories** inside your Android project under:
   - `app/src/main/java/com/jarvis/operator/phasea/` → paste the 3 Phase A `.kt` files
   - `app/src/main/java/com/jarvis/operator/phaseb/` → paste the 2 Phase B `.kt` files
   - `app/src/main/java/com/jarvis/operator/phasec/` → paste the 3 Phase C `.kt` files
   - `app/src/main/java/com/jarvis/operator/phased/` → paste the 2 Phase D `.kt` files
   - `app/src/main/java/com/jarvis/operator/phasee/` → paste the 4 Phase E `.kt` files
2. **Paste the single-file HUD:**
   - Copy `jarvis_whatsapp_operator/hud/index.html` into `app/src/main/assets/hud/index.html`.
   - `JarvisOperatorHudActivity` loads `file:///android_asset/hud/index.html` directly.
3. **Copy XML resources:**
   - Copy `accessibility_service_config.xml` into `app/src/main/res/xml/` (if your project already has a file with that exact name, rename this copy to `jarvis_operator_accessibility_config.xml` and update the single `android:resource` attribute inside your merged manifest).
   - Copy `strings.operator.xml` into `app/src/main/res/values/`.
4. **Merge `AndroidManifest.merge.xml` (ADD ONLY):**
   - Paste `<uses-permission>`, `<queries>`, `<activity>`, and `<service>` blocks alongside your existing manifest entries. Do NOT delete any existing MediaProjection, Accessibility, or Overlay declarations.
5. **Gradle dependencies:**
   - Ensure `app/build.gradle` includes the Kotlin plugin plus the 4 minimal dependencies from `jarvis_whatsapp_operator/android/build.gradle` (`core-ktx`, `appcompat`, `webkit`, `security-crypto`).
6. **Build on Mobile / GitHub Actions:**
   - Commit to GitHub and trigger your APK build workflow (or build via AndroidIDE / Gradle).
7. **On-Device Permissions Setup (first launch):**
   - Open the HUD → `HOME` tab → tap:
     1. **Enable A11y** → turn on **JARVIS WhatsApp Operator**
     2. **Enable Notif** → allow **JARVIS WhatsApp Observer**
     3. **Enable Overlay** → allow **Display over other apps**
   - Tap **⚙ SYS** → paste your free Google AI Studio API key → **Save Key & Model** (stored encrypted via `EncryptedSharedPreferences`).

---

## 3. FREE On-Device Logcat Inspection (No PC)

Install **Logcat Reader** or **MatLog** from Play Store / F-Droid, grant `READ_LOGS` once (if needed) or inspect app-scoped logs, and filter by these exact tags:

| Tag | Covers |
|-----|--------|
| `JARVIS_PHASE_A` | Dual-pipe routing, fuzzy match scores, search clicks, ambiguity halts |
| `JARVIS_PHASE_B` | Real incoming notifications, noise filtering, deduplication, active-chat scroll reads |
| `JARVIS_PHASE_C` | Thumbnail extraction, `HAS_THUMBNAIL`, Gemini v1beta REST calls, 429 retries, voice consent |
| `JARVIS_PHASE_D` | Ghost overlay lifecycle, status pill transitions, 15ms haptic pulses |
| `JARVIS_PHASE_E` | WebView JS bridge calls, EncryptedSharedPreferences init, state persistence |

---

## 4. Real-Device Validation Matrix (Report PASS / FAIL / BLOCKED)

*(Execute on a physical Android device — automated sandbox cannot run real `com.whatsapp`.)*

| ID | Test Case | Pass Criteria | Status |
|----|-----------|---------------|--------|
| **A1** | Phone number send regression | `+91XXXXXXXXXX` opens official WhatsApp pre-filled via `api.whatsapp.com/send`; zero regression | NOT VERIFIED (needs device) |
| **A2** | Exact group auto-dispatch | Exact unique group name auto-matches (`>=80`, lead `>15`), types text, clicks Send, shows `DISPATCHED` → `DELIVERY_UNVERIFIED` | NOT VERIFIED (needs device) |
| **A3** | Typo fuzzy match | Query `"clas 9 b boy"` matches `"Class 9th B boys group"` cleanly | NOT VERIFIED (needs device) |
| **A4** | Ambiguity modal safe halt | Two similar groups (within 15 pts) open holographic modal; **zero auto-send**; tapping option selects exact row | NOT VERIFIED (needs device) |
| **B1** | Incoming 1:1 message | Message sent from another phone appears in HUD within ~1s with `RECEIVED` tag + chime | NOT VERIFIED (needs device) |
| **B2** | Incoming group message | Displays both group name and sender name + unread chip badge | NOT VERIFIED (needs device) |
| **B3** | Active-chat scroll read | `Read Active Chat` collects long paragraph via `scrollAndCollect`, strips timestamps/chrome, states partial history | NOT VERIFIED (needs device) |
| **C1** | Image thumbnail analyze | Notification with `EXTRA_PICTURE` / `largeIcon` compresses `<=1080px` JPEG 75% and summarizes via `gemini-2.0-flash` | NOT VERIFIED (needs device) |
| **C2** | No-thumbnail fallback | Notification without bitmap never crashes; shows **Open in WhatsApp** + **Analyze On Screen** | NOT VERIFIED (needs device) |
| **C3** | Video thumbnail only | Only thumbnail/caption sent to Gemini; full video file NEVER uploaded | NOT VERIFIED (needs device) |
| **C4** | Voice note consent flow | No auto-mic; explicit consent banner appears; tapping **TRANSCRIBE** labels output `TRANSCRIBED (user-assisted)` | NOT VERIFIED (needs device) |
| **D1** | Ghost overlay non-blocking | Floating Arc-Reactor pill renders over WhatsApp and NEVER blocks taps (`FLAG_NOT_TOUCHABLE`) | NOT VERIFIED (needs device) |
| **D2** | States + haptics + audio | Status pill transitions + scanline sweep + 15ms vibration + Web Audio cues mute cleanly when Voice Orb is active | NOT VERIFIED (needs device) |
| **E1** | Screen off during dispatch | Record honest outcome (Accessibility requires screen unlocked to dispatch; no crash) | NOT VERIFIED (needs device) |
| **E2** | WhatsApp backgrounded | Launch intent wakes `com.whatsapp` and proceeds once `rootInActiveWindow` becomes ready | NOT VERIFIED (needs device) |
| **E3** | App killed & restarted | Message log + last state restore from SharedPreferences JSON; stays `DELIVERY_UNVERIFIED` unless read tick observed | NOT VERIFIED (needs device) |
| **E4** | WhatsApp update resilience | Content-description fallbacks (`"Search"`, `"Type a message"`, `"Send"`) succeed if resource IDs change | NOT VERIFIED (needs device) |

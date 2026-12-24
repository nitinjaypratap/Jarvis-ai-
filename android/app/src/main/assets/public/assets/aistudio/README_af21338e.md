# JARVIS AI — Mobile WebView Build

A responsive, no-build-step JARVIS front-end based on the supplied UI references and the two supplied 10-second portrait videos. The source is deliberately separated into small files so you can copy or replace each part independently.

## Project layout

```text
jarvis-ai-mobile/
├── index.html              # Part 1 — page structure
├── styles.css              # Part 2 — visual design, responsive layout and effects
├── app.js                  # Part 3 — video timeline, controls, voice and search logic
├── manifest.webmanifest
└── assets/
    ├── intro-boot.mp4      # Video 1: reactor ignition / boot intro
    ├── search-impact.mp4   # Video 2: plasma impact / PCB shatter VFX
    ├── intro-poster.jpg
    ├── arc-reactor.svg
    └── cityscape.svg
```

## Run locally

Serve this folder over HTTP (do not open `index.html` directly as `file://`, because browser media and microphone permissions are more reliable over HTTP/HTTPS).

```bash
cd jarvis-ai-mobile
python -m http.server 8080
```

Open `http://localhost:8080` on desktop, or serve the folder from your app's local WebView origin. On a phone, use your development machine's LAN IP instead of `localhost` when testing from a separate device.

## Copy into an existing mobile app

Copy `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`, and the entire `assets/` directory into the app's web root. Keep the relative paths as shown. For a Capacitor project, these files can live in the configured web asset directory (commonly `www/` or `dist/`). For a native Android WebView, enable JavaScript and inline media playback, allow media playback without a second gesture, and request microphone permission before using voice recognition.

Example Android WebView settings (Kotlin):

```kotlin
webView.settings.javaScriptEnabled = true
webView.settings.domStorageEnabled = true
webView.settings.mediaPlaybackRequiresUserGesture = false
webView.webChromeClient = WebChromeClient()
```

The native app must still handle runtime microphone permission and WebView permission requests. Use HTTPS or a trusted local origin for production microphone access.

## Video mapping and synced phases

- `assets/intro-boot.mp4`: full-screen muted intro; SKIP INTRO or the `ended` event starts the 600 ms cyan crossfade.
- `assets/search-impact.mp4`: full-screen `mix-blend-mode: screen` overlay during a submitted search.
- Search UI phases read `searchVideo.currentTime`: 0–2.5 s transmitting, 2.5–4.0 s shatter, 4.0–6.5 s result panel, 6.5–10.0 s fade/reassemble.
- If media playback fails or Reduced Motion / FX OFF is enabled, the same states run with CSS transitions and the SVG reactor.

Both videos were transcoded to H.264 MP4, retained at 360×640 and 720×1280 at 24 fps, and remain approximately 10 seconds long. Audio tracks are preserved and muted by default. The combined video size is about 4.2 MB.

## Connect your real JARVIS assistant

The app is a front-end shell; it does not include an AI service, authentication service, or cloud sync backend. Without an API endpoint, it deliberately shows a local demo response rather than pretending to generate an AI answer.

In `app.js`, set:

```js
window.JARVIS_API_ENDPOINT = 'https://YOUR-SERVER.example/api/assistant';
```

The front end sends a POST request with JSON:

```json
{ "query": "your question", "mode": "study" }
```

It expects JSON with `answer` (and optionally `title`). Configure CORS on your server. Do not put provider API keys or private credentials in this mobile JavaScript; keep them on your backend.

`SYNC / LOGIN` currently opens a local demo profile dialog only. Connect your own OAuth / sign-in provider there before treating it as authentication.

## Voice input and sound

Voice input uses the browser's `SpeechRecognition` / `webkitSpeechRecognition` implementation when available. The central Arc Reactor and mic icon both start voice capture. Some Android WebViews do not expose browser speech recognition; for those, bridge the native speech recognizer into the page. The sound toggle unmutes the uploaded video audio after a user gesture.

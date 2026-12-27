# ULTRON — Voice Assistant

A futuristic, crimson-obsidian AI voice assistant web application built with **React**, **Vite**, **TypeScript**, and **Tailwind CSS**.

## Features

- **Reel-Accurate Red Aesthetic**: Deep obsidian canvas (`#050101`), animated perspective crimson neon grid floor, and a glowing concentric Canvas/CSS orb visualizer driven by Web Audio API `AnalyserNode` (`IDLE`, `LISTENING...`, `THINKING...`, `SPEAKING...`).
- **Clutter-Free Layout**: Floating top-right conversation Memory drawer and sliding Settings Gear drawer keep the orb front and center.
- **Voice Input & Wake Word**:
  - `Web Speech API` tuned for Indian accents (`en-IN` default, switchable to `hi-IN`).
  - Optional continuous `"Jaago"` fuzzy wake-word listener (`jaago`, `jago`, `jagu`, `jaagu`, `जागो`, with trailing command support) and optional local biometric Voiceprint Lock (`voice-lock/`).
  - Global shortcuts: `Space` (outside text inputs) and `Ctrl+Shift+U` to toggle the mic instantly.
- **Gemini AI Brain + Bulletproof Action Parsing**:
  - Direct frontend calls to `gemini-3.5-flash-lite` (fastest primary), with fast fallback switching (`gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-flash-latest`) and `/v1beta/models` discovery on HTTP `429`/`503`.
  - Sends system instructions + last 12 messages from `localStorage`.
  - Defensive `try/catch` extractor for `<<ACTION>>{...}<<END>>` tags — malformed JSON, truncated tags, or unsafe URLs never crash or leak to speech.
  - Smart actions: YouTube search/play, ChatGPT, Google search, and floating countdown/Pomodoro timers with audio + voice alerts.
  - **Google OAuth (Calendar, YouTube Data API v3 & Gmail API)**: Enter your Google OAuth Client ID in Settings (`localStorage`), sign in via same-tab OAuth 2.0 redirect (no pop-ups), read/create Google Calendar events, query YouTube channel stats or video search results, and check unread/latest Gmail messages by voice.
  - Graceful sticky pop-up blocker fallback button (`Open [label]`) whenever the browser blocks automatic new tabs.
  - **Instant "Stop Speaking" Interrupt**: Stop ElevenLabs/browser TTS immediately via `Esc`, tapping the orb, or saying `"Stop"` / `"Chup"` / `"Quiet"`.
  - **Persistent Smart Notes / To-Do List**: Toggleable `Notes` tab inside the side drawer (`localStorage`), manageable by voice (`note likho`, `pending notes`, `first note done`) or manual checkboxes/delete.
  - **Web Audio Sci-Fi SFX**: Subtle synthesized wake-word and action confirmation chimes with an ON/OFF toggle in Settings.
  - **Memory Copy & Click-to-Replay**: Copy or replay any ULTRON reply directly from the Memory drawer.
  - **Quick Shortcuts Pill Bar**: One-tap `YouTube`, `Timer 25m`, `Unread Emails`, and `Notes` pills above the mic button.
- **ElevenLabs Multilingual TTS**:
  - Uses `/v1/text-to-speech/{voice_id}` with `eleven_multilingual_v2`.
  - Strips markdown, emojis, code, and action tags prior to synthesis.
  - Buffers the audio fully before playback with a **150ms silence lead-in** so opening words are never clipped.
  - Automatic fallback to `window.speechSynthesis` (`en-IN` / `hi-IN`) with non-intrusive toast notification.
- **Zero Hardcoded Keys**: Gemini API Key, ElevenLabs API Key, Voice ID, System Prompt, Language Mode, Tone Preset, Wake Word preference, and chat history persist strictly in the user's browser `localStorage`.

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
npm run preview
```

Deploy directly to **Vercel** by connecting this repository (no server environment variables required).

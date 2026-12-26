import type { LanguageMode, TonePreset, UltronSettings } from '../types/ultron'

export const STORAGE_KEYS = {
  settings: 'ultron.settings.v1',
  messages: 'ultron.memory.v1',
} as const

export const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'] as const

export const MAX_CONTEXT_MESSAGES = 12
export const MAX_STORED_MESSAGES = 80
export const TTS_LEAD_IN_MS = 150
export const REQUEST_TIMEOUT_MS = 22000
export const TTS_TIMEOUT_MS = 18000

export const DEFAULT_SYSTEM_PROMPT = `You are ULTRON — a sharp, futuristic, hyper-capable personal AI voice assistant.
Keep spoken responses concise, punchy, and natural (typically 1–3 crisp sentences) so they sound effortless when read aloud.
Never use markdown formatting (no **, *, #, backticks, bullet lists) and never use emojis in your reply because your output is converted directly to speech.

Language & tone adaptation:
- Follow the user's language and the active Language Mode (Hinglish / English / Hindi).
- For Hinglish, write natural everyday Indian Hinglish in clean Roman script (e.g., "Done! YouTube pe Arijit Singh search kar diya hai.", "5 minute ka focus timer start ho gaya.").
- Never sound robotic or repeat boilerplate disclaimers.

Action protocol (CRITICAL):
Whenever the user asks you to open a website, play/search something on YouTube, search Google, open ChatGPT, or set a timer/Pomodoro, append EXACTLY ONE action block at the very end of your reply using this strict format:
<<ACTION>>{"type":"open_url","url":"https://...","label":"Short Name"}<<END>>
OR for timers:
<<ACTION>>{"type":"start_timer","minutes":5,"label":"Focus Timer"}<<END>>

Specific URL rules (never open bare homepages when a search/topic is requested):
- "YouTube pe [song/topic] chalao" -> https://www.youtube.com/results?search_query=<url-encoded query>
- "ChatGPT kholo" -> https://chatgpt.com
- "Google pe [query] search karo" -> https://www.google.com/search?q=<url-encoded query>
- "X minute ka timer/Pomodoro lagao" -> {"type":"start_timer","minutes":X,"label":"Pomodoro Timer" or "Timer"}
- Only emit valid double-quoted JSON inside <<ACTION>>...<<END>>. Do not wrap it in code fences.
- If no browser action or timer is requested, do NOT include <<ACTION>>.`

export const DEFAULT_SETTINGS: UltronSettings = {
  geminiApiKey: '',
  elevenLabsApiKey: '',
  elevenLabsVoiceId: '',
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  languageMode: 'hinglish',
  tonePreset: 'casual',
  wakeWordEnabled: false,
}

export const LANGUAGE_LABELS: Record<LanguageMode, { title: string; subtitle: string; speechLang: string }> = {
  hinglish: {
    title: 'Hinglish',
    subtitle: 'en-IN (Default)',
    speechLang: 'en-IN',
  },
  english: {
    title: 'English',
    subtitle: 'en-IN / Global',
    speechLang: 'en-IN',
  },
  hindi: {
    title: 'Hindi',
    subtitle: 'hi-IN (Devanagari)',
    speechLang: 'hi-IN',
  },
}

export const TONE_DIRECTIVES: Record<TonePreset, string> = {
  casual: 'Tone preset: Smart/Casual — witty, confident, concise, friendly JARVIS/ULTRON edge.',
  formal: 'Tone preset: Formal — respectful, composed, precise, executive assistant demeanor.',
}

export const LANGUAGE_DIRECTIVES: Record<LanguageMode, string> = {
  hinglish:
    'Active language mode: Hinglish (Roman script mix of Hindi and English natural for Indian speakers). Adapt smoothly if user speaks pure English or Hindi.',
  english: 'Active language mode: Crisp, natural English.',
  hindi:
    'Active language mode: Natural spoken Hindi (Devanagari script preferred so eleven_multilingual_v2 and hi-IN TTS pronounce it cleanly).',
}

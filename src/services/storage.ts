import { DEFAULT_SETTINGS, MAX_STORED_MESSAGES, STORAGE_KEYS } from '../constants/defaults'
import type { ChatMessage, UltronSettings } from '../types/ultron'

function isValidLanguageMode(value: unknown): value is UltronSettings['languageMode'] {
  return value === 'hinglish' || value === 'english' || value === 'hindi'
}

function isValidTonePreset(value: unknown): value is UltronSettings['tonePreset'] {
  return value === 'casual' || value === 'formal'
}

export function loadSettings(): UltronSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.settings)
    if (!raw) return { ...DEFAULT_SETTINGS }

    const parsed = JSON.parse(raw) as Partial<UltronSettings>
    return {
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '',
      elevenLabsApiKey:
        typeof parsed.elevenLabsApiKey === 'string' ? parsed.elevenLabsApiKey : '',
      elevenLabsVoiceId:
        typeof parsed.elevenLabsVoiceId === 'string' ? parsed.elevenLabsVoiceId : '',
      systemPrompt:
        typeof parsed.systemPrompt === 'string' && parsed.systemPrompt.trim().length > 0
          ? parsed.systemPrompt
          : DEFAULT_SETTINGS.systemPrompt,
      languageMode: isValidLanguageMode(parsed.languageMode)
        ? parsed.languageMode
        : DEFAULT_SETTINGS.languageMode,
      tonePreset: isValidTonePreset(parsed.tonePreset)
        ? parsed.tonePreset
        : DEFAULT_SETTINGS.tonePreset,
      wakeWordEnabled: Boolean(parsed.wakeWordEnabled),
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: UltronSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings))
  } catch {
    // Storage quota exceeded or disabled — ignore without crashing UI
  }
}

export function loadMessages(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.messages)
    if (!raw) return []

    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    return parsed
      .filter(
        (item): item is ChatMessage =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          (item.role === 'user' || item.role === 'model') &&
          typeof item.text === 'string' &&
          typeof item.timestamp === 'number',
      )
      .slice(-MAX_STORED_MESSAGES)
  } catch {
    return []
  }
}

export function saveMessages(messages: ChatMessage[]): void {
  try {
    const trimmed = messages.slice(-MAX_STORED_MESSAGES)
    window.localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(trimmed))
  } catch {
    // Ignore storage quota errors safely
  }
}

export function clearMessages(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.messages)
  } catch {
    // Ignore storage errors
  }
}

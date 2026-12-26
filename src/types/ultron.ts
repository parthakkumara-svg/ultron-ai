export type AssistantState = 'IDLE' | 'LISTENING' | 'THINKING' | 'SPEAKING'

export type LanguageMode = 'hinglish' | 'english' | 'hindi'

export type TonePreset = 'casual' | 'formal'

export interface UltronSettings {
  geminiApiKey: string
  elevenLabsApiKey: string
  elevenLabsVoiceId: string
  systemPrompt: string
  languageMode: LanguageMode
  tonePreset: TonePreset
  wakeWordEnabled: boolean
}

export type UltronAction =
  | {
      type: 'open_url'
      url: string
      label: string
    }
  | {
      type: 'start_timer'
      minutes: number
      label: string
    }

export interface ChatMessage {
  id: string
  role: 'user' | 'model'
  text: string
  timestamp: number
  action?: UltronAction
  modelUsed?: string
}

export interface ActiveTimer {
  id: string
  label: string
  totalSeconds: number
  remainingSeconds: number
  paused: boolean
  completed: boolean
  startedAt: number
}

export type ToastKind = 'info' | 'warning' | 'error' | 'success' | 'action'

export interface ToastItem {
  id: string
  kind: ToastKind
  title: string
  message?: string
  actionLabel?: string
  actionUrl?: string
  durationMs?: number
}

export interface AudioMeter {
  getLevel: () => number
  getFrequencyData: (target: Uint8Array<ArrayBuffer>) => void
}

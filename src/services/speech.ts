export interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean
  readonly length: number
  [index: number]: SpeechRecognitionAlternativeLike
}

export interface SpeechRecognitionResultListLike {
  readonly length: number
  [index: number]: SpeechRecognitionResultLike
}

export interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number
  readonly results: SpeechRecognitionResultListLike
}

export interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string
  readonly message?: string
}

export interface SpeechRecognitionInstance {
  continuous: boolean
  interimResults: boolean
  lang: string
  maxAlternatives: number
  start: () => void
  stop: () => void
  abort: () => void
  onstart: ((this: SpeechRecognitionInstance, ev: Event) => unknown) | null
  onend: ((this: SpeechRecognitionInstance, ev: Event) => unknown) | null
  onresult: ((this: SpeechRecognitionInstance, ev: SpeechRecognitionEventLike) => unknown) | null
  onerror: ((this: SpeechRecognitionInstance, ev: SpeechRecognitionErrorEventLike) => unknown) | null
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance

/**
 * Returns true when running inside the PyQt6 QWebEngineView desktop orb
 * (voice-lock/overlay.py), where Chromium lacks the media.mojom.SpeechRecognizer
 * Mojo binder and calling SpeechRecognition crashes the renderer process.
 */
export function isDesktopOrbEnv(): boolean {
  if (typeof window === 'undefined') return false
  const w = window as unknown as { __ULTRON_DESKTOP_ORB__?: boolean }
  if (w.__ULTRON_DESKTOP_ORB__) return true
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''
  return /UltronOrb|QtWebEngine/i.test(ua)
}

export function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null
  if (isDesktopOrbEnv()) return null
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null
}

export function mapSpeechError(errorCode: string): string | null {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Please allow mic access in your browser settings.'
    case 'audio-capture':
      return 'No microphone detected. Check your audio input device and try again.'
    case 'network':
      return 'Speech recognition network error. Check your internet connection.'
    case 'no-speech':
      return null // Harmless silence timeout
    case 'aborted':
      return null // Intentional stop
    default:
      return `Microphone error (${errorCode}). Please try again.`
  }
}

export const WAKE_WORD_VARIANTS = ['jaago', 'jago', 'jagu', 'jaagu', 'jaag', 'jag', 'जागो', 'जाग'] as const

const WAKE_WORD_PATTERNS = [
  // Latin variants with optional greeting prefix (e.g., "hey jaago", "ok jago", "ultron jaag")
  /\b(?:hey|hay|hi|hello|ok|okay|yo|oye|are|arre|sun|suno|ultron|altron)\s*[,.]?\s*(?:jaago|jago|jagu|jaagu|jaag|jag)\b[,.!?\s]*/i,
  // Standalone Latin variants
  /\b(?:jaago|jago|jagu|jaagu|jaag|jag)\b[,.!?\s]*/i,
  // Devanagari variants with Unicode-safe boundaries (\b does not match Devanagari script)
  /(?:^|[\s,.;:!?।])(?:अरे\s+|ओये\s+|सुनो\s+|हे\s+)?(?:जागो|जाग)(?=$|[\s,.;:!?।])[,.!?।\s]*/u,
]

export interface WakeMatchResult {
  matched: boolean
  commandAfterWake: string
}

/**
 * Case-insensitive fuzzy matcher for the "Jaago" wake word
 * including Indian accent & Hindi phonetic variants.
 * Returns any trailing command spoken in the same breath.
 */
export function matchWakeWord(transcript: string): WakeMatchResult {
  const clean = transcript.trim()
  if (!clean) return { matched: false, commandAfterWake: '' }

  for (const pattern of WAKE_WORD_PATTERNS) {
    const match = clean.match(pattern)
    if (match && match.index !== undefined) {
      const trailing = clean
        .slice(match.index + match[0].length)
        .replace(/^[,.\-–—:;!।\s]+/, '')
        .trim()
      return {
        matched: true,
        commandAfterWake: trailing,
      }
    }
  }

  return { matched: false, commandAfterWake: '' }
}

const STOP_INTERRUPT_PATTERN =
  /^(?:(?:hey|hay|ok|okay)\s+)?(?:jaago|jago|jagu|jaagu|jaag|jag|जागो|जाग|ultron|altron|oltron)?[,.!\s]*(?:stop|chup|quiet|ruko|ruk\s+jao|ruk\s+ja|bas|bass|so\s+jao|so\s+ja|bye|bye\s+bye|good\s*bye|good\s*night|alvida|go\s+to\s+sleep|sleep|shut\s*up|be\s*quiet|stop\s+speaking|stop\s+listening|chup\s+ho\s*jao|chup\s+karo|bas\s+karo|bass\s+karo|band\s+karo|shant|that'?s\s+all|never\s*mind|nothing|no\s+thanks|रुक\s+जाओ|रुक\s+जा|रुको|बस|सो\s+जाओ|सो\s+जा|बाय|अलविदा|चुप|शांत)[.!?।]*$/iu

/**
 * Matches short standalone interrupt/exit commands ("Stop", "Ruk jao", "Bass",
 * "So jao", "Bye", "Chup", "Quiet", etc.) so TTS or follow-up listening exits
 * immediately without triggering a Gemini call.
 */
export function matchStopInterrupt(transcript: string): boolean {
  const clean = transcript.trim()
  if (!clean || clean.length > 48) return false
  return STOP_INTERRUPT_PATTERN.test(clean)
}

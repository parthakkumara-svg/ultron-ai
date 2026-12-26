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

export function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null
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

const WAKE_WORD_PATTERNS = [
  /\b(?:hey|hay|hi|hello|ok|okay|yo|oye|sun|suno)\s*[,.]?\s*(?:ultron|altron|oltron|ultran|eltron|ultro)\b[,.!?\s]*/i,
  /\b(?:ultron|altron|oltron|ultran)\b[,.!?\s]*/i,
]

export interface WakeMatchResult {
  matched: boolean
  commandAfterWake: string
}

/**
 * Case-insensitive fuzzy matcher for "Hey Ultron" / "Ultron" wake phrases.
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
        .replace(/^[,.\-–—:;!\s]+/, '')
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
  /^(?:(?:hey|hay|ok|okay)\s+)?(?:ultron|altron|oltron)?[,.!\s]*(?:stop|chup|quiet|ruko|bas|shut\s*up|be\s*quiet|stop\s+speaking|chup\s+ho\s*jao|chup\s+karo|bas\s+karo|shant)[.!?]*$/i

/**
 * Matches short standalone interrupt commands ("Stop", "Chup", "Quiet", etc.)
 * so TTS can be silenced immediately without triggering a Gemini call.
 */
export function matchStopInterrupt(transcript: string): boolean {
  const clean = transcript.trim()
  if (!clean || clean.length > 40) return false
  return STOP_INTERRUPT_PATTERN.test(clean)
}

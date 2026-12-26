import {
  GEMINI_MODELS,
  LANGUAGE_DIRECTIVES,
  MAX_CONTEXT_MESSAGES,
  REQUEST_TIMEOUT_MS,
  TONE_DIRECTIVES,
} from '../constants/defaults'
import type { ChatMessage, UltronSettings } from '../types/ultron'

export interface GeminiResult {
  rawText: string
  modelUsed: string
}

interface GeminiContentPart {
  text?: string
  thought?: boolean
}

interface GeminiContent {
  role: 'user' | 'model'
  parts: GeminiContentPart[]
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiContentPart[]
    }
    finishReason?: string
  }>
  error?: {
    code?: number
    message?: string
    status?: string
  }
}

function buildConversationContents(history: ChatMessage[], userPrompt: string): GeminiContent[] {
  const recent = history
    .filter((msg) => msg.text.trim().length > 0)
    .slice(-MAX_CONTEXT_MESSAGES)

  const contents: GeminiContent[] = recent.map((msg) => ({
    role: msg.role === 'model' ? 'model' : 'user',
    parts: [{ text: msg.text.length > 1200 ? `${msg.text.slice(0, 1200)}…` : msg.text }],
  }))

  // Gemini requires the conversation to begin with a 'user' turn
  while (contents.length > 0 && contents[0].role !== 'user') {
    contents.shift()
  }

  contents.push({
    role: 'user',
    parts: [{ text: userPrompt.trim() }],
  })

  return contents
}

function getLocalIsoWithOffset(date: Date): string {
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0')
  const offsetMin = -date.getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const offsetHours = pad(offsetMin / 60)
  const offsetMins = pad(offsetMin % 60)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${offsetHours}:${offsetMins}`
}

function buildSystemInstruction(settings: UltronSettings): string {
  const now = new Date()
  let timeZone = 'Asia/Kolkata'
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || timeZone
  } catch {
    // Keep fallback timezone
  }
  const timeContext = `Current local date/time: ${getLocalIsoWithOffset(now)} (${now.toLocaleDateString(undefined, { weekday: 'long' })}, timezone: ${timeZone}).`

  return [
    settings.systemPrompt.trim(),
    timeContext,
    LANGUAGE_DIRECTIVES[settings.languageMode],
    TONE_DIRECTIVES[settings.tonePreset],
  ].join('\n\n')
}

const RETRY_DELAYS_MS = [1500, 3000] as const

export type GeminiRetryHandler = (info: {
  attempt: number
  maxRetries: number
  delayMs: number
  reason: string
}) => void

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new GeminiError('Request cancelled.'))
  }
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new GeminiError('Request cancelled.'))
    }

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function mapGeminiError(
  status: number,
  message: string,
): { friendly: string; retryable: boolean; retryReason?: string } {
  const lower = message.toLowerCase()

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key')
  ) {
    return {
      friendly: 'Invalid Gemini API key. Open Settings and paste a valid key from Google AI Studio.',
      retryable: false,
    }
  }

  if (status === 404 || lower.includes('not found') || lower.includes('not supported')) {
    return {
      friendly: `Model unavailable (${message || '404'}). Check your Gemini API key and model access.`,
      retryable: false,
    }
  }

  if (
    status === 429 ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted')
  ) {
    return {
      friendly: 'Gemini rate limit or quota reached. Please wait a moment and try again.',
      retryable: status === 429 || lower.includes('rate limit') || lower.includes('resource_exhausted'),
      retryReason: 'Rate limited',
    }
  }

  if (status === 503 || lower.includes('unavailable') || lower.includes('overloaded')) {
    return {
      friendly: 'Gemini service is temporarily busy. Please try again in a moment.',
      retryable: true,
      retryReason: 'Service busy',
    }
  }

  if (status >= 500) {
    return {
      friendly: 'Gemini service is temporarily busy. Please try again in a moment.',
      retryable: false,
    }
  }

  return {
    friendly: message || `Gemini request failed (HTTP ${status}).`,
    retryable: false,
  }
}

export class GeminiError extends Error {
  public readonly userMessage: string

  constructor(userMessage: string) {
    super(userMessage)
    this.name = 'GeminiError'
    this.userMessage = userMessage
  }
}

async function requestGeminiModel(
  model: string,
  apiKey: string,
  systemInstruction: string,
  contents: GeminiContent[],
  signal?: AbortSignal,
): Promise<{
  text: string
  status: number
  errorMessage?: string
  retryable?: boolean
  retryReason?: string
}> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort('timeout'), REQUEST_TIMEOUT_MS)

  const handleExternalAbort = () => controller.abort('cancelled')
  signal?.addEventListener('abort', handleExternalAbort, { once: true })

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents,
        generationConfig: {
          maxOutputTokens: 1024,
          thinkingConfig: {
            thinkingLevel: 'LOW',
          },
        },
      }),
    })

    let data: GeminiApiResponse = {}
    try {
      data = (await response.json()) as GeminiApiResponse
    } catch {
      const retryable = response.status === 429 || response.status === 503
      return {
        text: '',
        status: response.status,
        errorMessage: retryable
          ? 'Gemini service is temporarily busy. Please try again in a moment.'
          : 'Received unreadable JSON from Gemini.',
        retryable,
        retryReason: retryable ? 'Service busy' : undefined,
      }
    }

    if (!response.ok) {
      const apiMsg = data.error?.message || `HTTP ${response.status}`
      const mapped = mapGeminiError(response.status, apiMsg)
      return {
        text: '',
        status: response.status,
        errorMessage: mapped.friendly,
        retryable: mapped.retryable,
        retryReason: mapped.retryReason,
      }
    }

    const text =
      data.candidates?.[0]?.content?.parts
        ?.filter((part) => !part.thought)
        .map((part) => part.text ?? '')
        .join('')
        .trim() ?? ''

    if (!text) {
      const finishReason = data.candidates?.[0]?.finishReason
      return {
        text: '',
        status: 200,
        errorMessage:
          finishReason && finishReason !== 'STOP'
            ? `Gemini halted response (${finishReason}). Please rephrase your command.`
            : 'Gemini returned an empty response. Please try again.',
        retryable: false,
      }
    }

    return { text, status: 200 }
  } catch (err) {
    if (controller.signal.aborted) {
      if (signal?.aborted) {
        throw new GeminiError('Request cancelled.')
      }
      return {
        text: '',
        status: 408,
        errorMessage: `Gemini request timed out after ${REQUEST_TIMEOUT_MS / 1000}s. Please try again in a moment.`,
        retryable: true,
        retryReason: 'Request timed out',
      }
    }
    return {
      text: '',
      status: 0,
      errorMessage:
        err instanceof Error && err.message.toLowerCase().includes('fetch')
          ? 'Network error reaching Gemini API. Check your internet connection.'
          : 'Could not connect to Gemini API.',
      retryable: true,
      retryReason: 'Network issue',
    }
  } finally {
    window.clearTimeout(timeoutId)
    signal?.removeEventListener('abort', handleExternalAbort)
  }
}

export async function generateUltronReply(
  userPrompt: string,
  history: ChatMessage[],
  settings: UltronSettings,
  signal?: AbortSignal,
  onRetry?: GeminiRetryHandler,
): Promise<GeminiResult> {
  const apiKey = settings.geminiApiKey.trim()
  if (!apiKey) {
    throw new GeminiError('Gemini API key is missing. Open the Settings gear to add your key.')
  }

  const systemInstruction = buildSystemInstruction(settings)
  const contents = buildConversationContents(history, userPrompt)
  const model = GEMINI_MODELS[0]
  const maxRetries = RETRY_DELAYS_MS.length

  let lastError = 'Unable to reach Gemini right now.'

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const result = await requestGeminiModel(model, apiKey, systemInstruction, contents, signal)

    if (result.text) {
      return { rawText: result.text, modelUsed: model }
    }

    lastError = result.errorMessage || lastError

    if (!result.retryable || attempt >= maxRetries) {
      break
    }

    const delayMs = RETRY_DELAYS_MS[attempt]
    onRetry?.({
      attempt: attempt + 1,
      maxRetries,
      delayMs,
      reason: result.retryReason ?? 'Temporary error',
    })

    await sleepWithSignal(delayMs, signal)
  }

  throw new GeminiError(lastError)
}

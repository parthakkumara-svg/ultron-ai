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
    parts: [{ text: msg.text }],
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

function buildSystemInstruction(settings: UltronSettings): string {
  return [
    settings.systemPrompt.trim(),
    LANGUAGE_DIRECTIVES[settings.languageMode],
    TONE_DIRECTIVES[settings.tonePreset],
  ].join('\n\n')
}

function mapGeminiError(status: number, message: string): { friendly: string; canFallback: boolean } {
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
      canFallback: false,
    }
  }

  if (status === 404 || lower.includes('not found') || lower.includes('not supported')) {
    return {
      friendly: `Model unavailable (${message || '404'}). Check your Gemini API key and model access.`,
      canFallback: false,
    }
  }

  if (status === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return {
      friendly: 'Gemini rate limit or quota reached. Please wait a moment and try again.',
      canFallback: false,
    }
  }

  if (status >= 500) {
    return {
      friendly: 'Gemini service is temporarily busy. Please try again in a moment.',
      canFallback: false,
    }
  }

  return {
    friendly: message || `Gemini request failed (HTTP ${status}).`,
    canFallback: false,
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
): Promise<{ text: string; status: number; errorMessage?: string; canFallback?: boolean }> {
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
          temperature: 0.65,
          topP: 0.9,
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
      return {
        text: '',
        status: response.status,
        errorMessage: 'Received unreadable JSON from Gemini.',
        canFallback: false,
      }
    }

    if (!response.ok) {
      const apiMsg = data.error?.message || `HTTP ${response.status}`
      const mapped = mapGeminiError(response.status, apiMsg)
      return {
        text: '',
        status: response.status,
        errorMessage: mapped.friendly,
        canFallback: mapped.canFallback,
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
        canFallback: false,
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
        errorMessage: 'Gemini request timed out. Check your connection and try again.',
        canFallback: true,
      }
    }
    return {
      text: '',
      status: 0,
      errorMessage:
        err instanceof Error && err.message.toLowerCase().includes('fetch')
          ? 'Network error reaching Gemini API. Check your internet connection.'
          : 'Could not connect to Gemini API.',
      canFallback: false,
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
): Promise<GeminiResult> {
  const apiKey = settings.geminiApiKey.trim()
  if (!apiKey) {
    throw new GeminiError('Gemini API key is missing. Open the Settings gear to add your key.')
  }

  const systemInstruction = buildSystemInstruction(settings)
  const contents = buildConversationContents(history, userPrompt)

  let lastError = 'Unable to reach Gemini right now.'

  for (let i = 0; i < GEMINI_MODELS.length; i += 1) {
    const model = GEMINI_MODELS[i]
    const result = await requestGeminiModel(model, apiKey, systemInstruction, contents, signal)

    if (result.text) {
      return { rawText: result.text, modelUsed: model }
    }

    lastError = result.errorMessage || lastError
    const hasBackup = i < GEMINI_MODELS.length - 1
    if (!result.canFallback || !hasBackup) {
      break
    }
  }

  throw new GeminiError(lastError)
}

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

export interface GeminiAttemptFailure {
  model: string
  status: number
  rawMessage: string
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

interface GeminiListModelsResponse {
  models?: Array<{
    name?: string
    supportedGenerationMethods?: string[]
  }>
}

const MODELS_CACHE_TTL_MS = 10 * 60 * 1000
const MODELS_DISCOVERY_TIMEOUT_MS = 2500
const FALLBACK_DELAY_MS = 120
const RETRY_SAME_MODEL_DELAY_MS = 350
const RETRY_503_DELAY_MS = 1500
const MAX_FALLBACK_MODELS = 3

const EXCLUDED_MODEL_TOKENS = [
  'tts',
  'image',
  'live',
  'audio',
  'embed',
  'cyber',
  'transcribe',
  'translate',
  'veo',
  'lyria',
  'nano',
  'gemini-1.',
  'gemini-2.0',
]

let cachedModels: { apiKey: string; fetchedAt: number; models: string[] } | null = null

export type GeminiRetryHandler = (info: {
  attempt: number
  maxRetries: number
  delayMs: number
  reason: string
  model?: string
  status?: number
}) => void

export interface GeminiRequestOptions {
  /** Override per-model fetch timeout (ms). Defaults to REQUEST_TIMEOUT_MS. */
  timeoutMs?: number
  /** Cap how many fallback Gemini models are tried after the primary model. */
  maxFallbackModels?: number
  /** Skip GET /v1beta/models discovery when another engine (e.g., Groq) is ready to take over. */
  skipDiscovery?: boolean
  /** HTTP status codes (e.g., [408]) that abort remaining Gemini retries immediately for fast failover. */
  fastFailStatuses?: readonly number[]
  /** When true, wait 1.5s and retry the same model once on HTTP 503 before falling back. */
  retry503Once?: boolean
}

export class GeminiError extends Error {
  public readonly userMessage: string
  public readonly status?: number
  public readonly rawMessage?: string
  public readonly attempts?: GeminiAttemptFailure[]

  constructor(
    userMessage: string,
    options?: {
      status?: number
      rawMessage?: string
      attempts?: GeminiAttemptFailure[]
    },
  ) {
    super(userMessage)
    this.name = 'GeminiError'
    this.userMessage = userMessage
    this.status = options?.status
    this.rawMessage = options?.rawMessage
    this.attempts = options?.attempts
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

function buildSystemInstruction(settings: UltronSettings, roleDirective?: string): string {
  const now = new Date()
  let timeZone = 'Asia/Kolkata'
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || timeZone
  } catch {
    // Keep fallback timezone
  }
  const timeContext = `Current local date/time: ${getLocalIsoWithOffset(now)} (${now.toLocaleDateString(undefined, { weekday: 'long' })}, timezone: ${timeZone}).`

  const sections = [
    settings.systemPrompt.trim(),
    timeContext,
    LANGUAGE_DIRECTIVES[settings.languageMode],
    TONE_DIRECTIVES[settings.tonePreset],
  ]
  if (roleDirective?.trim()) {
    sections.push(roleDirective.trim())
  }
  return sections.join('\n\n')
}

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

function formatStatusPrefix(status: number): string {
  return status > 0 ? `HTTP ${status}` : 'Network'
}

function isFlashTextModel(modelId: string): boolean {
  const lower = modelId.toLowerCase()
  if (!lower.includes('flash')) return false
  return !EXCLUDED_MODEL_TOKENS.some((token) => lower.includes(token))
}

function supportsThinkingConfig(modelId: string): boolean {
  const lower = modelId.toLowerCase()
  return lower.includes('gemini-3') || lower.includes('gemini-4')
}

/**
 * Queries GET /v1beta/models to find live generateContent Flash models available for this API key.
 * Cached in memory for 10 minutes per API key so fallback discovery adds zero latency after first hit.
 */
async function discoverFallbackFlashModels(
  apiKey: string,
  excludeModel: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const curated = GEMINI_MODELS.filter((m) => m !== excludeModel)

  if (
    cachedModels &&
    cachedModels.apiKey === apiKey &&
    Date.now() - cachedModels.fetchedAt < MODELS_CACHE_TTL_MS
  ) {
    return mergeFallbackOrder(curated, cachedModels.models, excludeModel)
  }

  const controller = new AbortController()
  const timeoutId = window.setTimeout(
    () => controller.abort('models_timeout'),
    MODELS_DISCOVERY_TIMEOUT_MS,
  )
  const onExternalAbort = () => controller.abort('cancelled')
  signal?.addEventListener('abort', onExternalAbort, { once: true })

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { signal: controller.signal },
    )
    if (!response.ok) {
      console.warn(
        `[ULTRON Gemini] Model discovery failed: HTTP ${response.status} — using curated Flash fallback list.`,
      )
      return [...curated]
    }

    const data = (await response.json()) as GeminiListModelsResponse
    const discovered = (data.models ?? [])
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => (m.name ?? '').replace(/^models\//, '').trim())
      .filter((id) => id.length > 0 && isFlashTextModel(id))

    cachedModels = {
      apiKey,
      fetchedAt: Date.now(),
      models: discovered,
    }

    console.info('[ULTRON Gemini] Available Flash models for key:', discovered)
    return mergeFallbackOrder(curated, discovered, excludeModel)
  } catch (err) {
    console.warn('[ULTRON Gemini] Could not list models for fallback:', err)
    return [...curated]
  } finally {
    window.clearTimeout(timeoutId)
    signal?.removeEventListener('abort', onExternalAbort)
  }
}

function mergeFallbackOrder(
  curated: readonly string[],
  discovered: string[],
  excludeModel: string,
): string[] {
  const seen = new Set<string>([excludeModel])
  const ordered: string[] = []

  // First prioritize curated fallbacks that are actually present in the discovered list
  const discoveredSet = new Set(discovered)
  if (discoveredSet.size > 0) {
    for (const model of curated) {
      if (!seen.has(model) && discoveredSet.has(model)) {
        seen.add(model)
        ordered.push(model)
      }
    }
    // Then add any other active Flash models returned by /models (preferring lite / latest first)
    const remaining = discovered
      .filter((id) => !seen.has(id))
      .sort((a, b) => {
        const score = (id: string) => {
          if (id.includes('3.5-flash-lite')) return 0
          if (id.includes('flash-lite')) return 1
          if (id.includes('3.6-flash')) return 2
          if (id.includes('3.8-flash')) return 3
          if (id === 'gemini-flash-latest') return 4
          if (id.includes('gemini-3')) return 5
          return 6
        }
        return score(a) - score(b)
      })
    for (const model of remaining) {
      seen.add(model)
      ordered.push(model)
    }
  } else {
    for (const model of curated) {
      if (!seen.has(model)) {
        seen.add(model)
        ordered.push(model)
      }
    }
  }

  return ordered.slice(0, MAX_FALLBACK_MODELS)
}

function mapGeminiError(
  model: string,
  status: number,
  rawMessage: string,
): { friendly: string; canFallback: boolean; retryReason?: string } {
  const lower = rawMessage.toLowerCase()
  const detail = rawMessage.trim() || `HTTP ${status}`

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key')
  ) {
    return {
      friendly: `HTTP ${status} (${model}): Invalid or unauthorized Gemini API key — ${detail}`,
      canFallback: false,
    }
  }

  if (status === 404 || lower.includes('not found') || lower.includes('not supported')) {
    return {
      friendly: `HTTP ${status} (${model}): Model unavailable — ${detail}`,
      canFallback: true,
      retryReason: `HTTP ${status} unavailable`,
    }
  }

  if (
    status === 429 ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted')
  ) {
    return {
      friendly: `HTTP ${status || 429} (${model}): Rate limit / quota — ${detail}`,
      canFallback: true,
      retryReason: `HTTP ${status || 429} rate limit`,
    }
  }

  if (status === 408) {
    return {
      friendly: `HTTP 408 (${model}): Request timed out — ${detail}`,
      canFallback: true,
      retryReason: 'HTTP 408 timeout',
    }
  }

  if (status === 503 || lower.includes('unavailable') || lower.includes('overloaded')) {
    return {
      friendly: `HTTP ${status || 503} (${model}): Server overloaded — ${detail}`,
      canFallback: true,
      retryReason: `HTTP ${status || 503} server busy`,
    }
  }

  if (status >= 500) {
    return {
      friendly: `HTTP ${status} (${model}): Server error — ${detail}`,
      canFallback: true,
      retryReason: `HTTP ${status} server error`,
    }
  }

  return {
    friendly: `${formatStatusPrefix(status)} (${model}): ${detail}`,
    canFallback: false,
  }
}

async function requestGeminiModel(
  model: string,
  apiKey: string,
  systemInstruction: string,
  contents: GeminiContent[],
  signal?: AbortSignal,
  includeThinking = supportsThinkingConfig(model),
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<{
  text: string
  status: number
  rawMessage?: string
  errorMessage?: string
  canFallback?: boolean
  retryReason?: string
}> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort('timeout'), timeoutMs)

  const handleExternalAbort = () => controller.abort('cancelled')
  signal?.addEventListener('abort', handleExternalAbort, { once: true })

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: 4096,
  }
  if (includeThinking) {
    generationConfig.thinkingConfig = {
      thinkingLevel: 'LOW',
    }
  }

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
        generationConfig,
      }),
    })

    let data: GeminiApiResponse = {}
    let rawFallbackText = ''
    try {
      rawFallbackText = await response.text()
      data = rawFallbackText ? (JSON.parse(rawFallbackText) as GeminiApiResponse) : {}
    } catch {
      const snippet = rawFallbackText.replace(/\s+/g, ' ').trim().slice(0, 140)
      const rawMessage = snippet || `Unreadable response body (HTTP ${response.status})`
      const canFallback =
        response.status === 408 ||
        response.status === 429 ||
        response.status === 503 ||
        response.status >= 500
      console.warn(`[ULTRON Gemini] ${model} failed`, {
        status: response.status,
        rawMessage,
      })
      return {
        text: '',
        status: response.status,
        rawMessage,
        errorMessage: `HTTP ${response.status} (${model}): ${rawMessage}`,
        canFallback,
        retryReason: canFallback ? `HTTP ${response.status} busy` : undefined,
      }
    }

    if (!response.ok) {
      const apiMsg = data.error?.message || `HTTP ${response.status} ${response.statusText || ''}`.trim()
      // If a fallback model rejects thinkingConfig with HTTP 400, retry once cleanly without it
      if (
        response.status === 400 &&
        includeThinking &&
        apiMsg.toLowerCase().includes('thinking')
      ) {
        console.warn(`[ULTRON Gemini] ${model} rejected thinkingConfig, retrying without it.`)
        return requestGeminiModel(model, apiKey, systemInstruction, contents, signal, false, timeoutMs)
      }

      const mapped = mapGeminiError(model, response.status, apiMsg)
      console.warn(`[ULTRON Gemini] ${model} error`, {
        status: response.status,
        statusText: data.error?.status || response.statusText,
        rawMessage: apiMsg,
      })
      return {
        text: '',
        status: response.status,
        rawMessage: apiMsg,
        errorMessage: mapped.friendly,
        canFallback: mapped.canFallback,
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
      const rawMessage =
        finishReason && finishReason !== 'STOP'
          ? `Empty output (finishReason: ${finishReason})`
          : 'Empty response from model'
      return {
        text: '',
        status: 200,
        rawMessage,
        errorMessage: `HTTP 200 (${model}): ${rawMessage}. Please rephrase your command.`,
        canFallback: false,
      }
    }

    return { text, status: 200 }
  } catch (err) {
    if (signal?.aborted) {
      throw new GeminiError('Request cancelled.')
    }
    const errName = err instanceof Error ? err.name : ''
    const isTimeoutOrAbort =
      controller.signal.aborted || errName === 'AbortError' || errName === 'TimeoutError'
    if (isTimeoutOrAbort) {
      const timeoutSecs = (timeoutMs / 1000).toFixed(timeoutMs % 1000 === 0 ? 0 : 1)
      const rawMessage = controller.signal.aborted
        ? `Timed out after ${timeoutSecs}s`
        : err instanceof Error && err.message
          ? err.message
          : `Request aborted/timed out (${timeoutSecs}s)`
      console.warn(`[ULTRON Gemini] ${model} timeout`, { status: 408, rawMessage })
      return {
        text: '',
        status: 408,
        rawMessage,
        errorMessage: `HTTP 408 (${model}): ${rawMessage}.`,
        canFallback: true,
        retryReason: 'HTTP 408 timeout',
      }
    }
    const rawMessage = err instanceof Error ? err.message : 'Network connection failed'
    console.warn(`[ULTRON Gemini] ${model} network error`, { status: 0, rawMessage })
    return {
      text: '',
      status: 0,
      rawMessage,
      errorMessage: `Network (${model}): ${rawMessage}`,
      canFallback: true,
      retryReason: 'Network error',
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
  roleDirective?: string,
  options?: GeminiRequestOptions,
): Promise<GeminiResult> {
  const apiKey = settings.geminiApiKey.trim()
  if (!apiKey) {
    throw new GeminiError('Gemini API key is missing. Open the Settings gear to add your key.')
  }

  const timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS
  const maxFallbacks =
    typeof options?.maxFallbackModels === 'number'
      ? Math.max(0, options.maxFallbackModels)
      : MAX_FALLBACK_MODELS
  const skipDiscovery = Boolean(options?.skipDiscovery)
  const fastFailSet = new Set<number>(options?.fastFailStatuses ?? [])
  const retry503Once = Boolean(options?.retry503Once)

  const systemInstruction = buildSystemInstruction(settings, roleDirective)
  const contents = buildConversationContents(history, userPrompt)
  const primaryModel = GEMINI_MODELS[0]
  const attempts: GeminiAttemptFailure[] = []

  const requestWithOptional503Retry = async (model: string) => {
    let result = await requestGeminiModel(
      model,
      apiKey,
      systemInstruction,
      contents,
      signal,
      supportsThinkingConfig(model),
      timeoutMs,
    )
    if (!result.text && result.status === 503 && retry503Once && !signal?.aborted) {
      console.info(`[ULTRON Gemini] HTTP 503 [${model}] — retrying once in 1.5s...`)
      onRetry?.({
        attempt: 1,
        maxRetries: 1,
        delayMs: RETRY_503_DELAY_MS,
        reason: `HTTP 503 · Retrying ${model} in 1.5s`,
        model,
        status: 503,
      })
      await sleepWithSignal(RETRY_503_DELAY_MS, signal)
      result = await requestGeminiModel(
        model,
        apiKey,
        systemInstruction,
        contents,
        signal,
        supportsThinkingConfig(model),
        timeoutMs,
      )
    }
    return result
  }

  // 1. Try primary model (gemini-3.5-flash-lite — fastest & most reliable)
  const primaryResult = await requestWithOptional503Retry(primaryModel)
  if (primaryResult.text) {
    return { rawText: primaryResult.text, modelUsed: primaryModel }
  }

  attempts.push({
    model: primaryModel,
    status: primaryResult.status,
    rawMessage: primaryResult.rawMessage || primaryResult.errorMessage || 'Unknown error',
  })

  if (!primaryResult.canFallback || fastFailSet.has(primaryResult.status) || maxFallbacks === 0) {
    console.warn('[ULTRON Gemini] Stopping Gemini retries for fast failover or non-retryable error:', attempts)
    throw new GeminiError(primaryResult.errorMessage || 'Unable to reach Gemini right now.', {
      status: primaryResult.status,
      rawMessage: primaryResult.rawMessage,
      attempts,
    })
  }

  // 2. Immediately try cached discovered order or curated Flash fallbacks (no blocking /models call first)
  const curatedFallbacks = GEMINI_MODELS.filter((m) => m !== primaryModel)
  const hasWarmCache =
    cachedModels !== null &&
    cachedModels.apiKey === apiKey &&
    Date.now() - cachedModels.fetchedAt < MODELS_CACHE_TTL_MS

  const triedModels = new Set<string>([primaryModel])
  const candidateQueue = (
    hasWarmCache
      ? mergeFallbackOrder(curatedFallbacks, cachedModels!.models, primaryModel)
      : curatedFallbacks
  ).slice(0, maxFallbacks)

  let lastResult = primaryResult

  for (let i = 0; i < candidateQueue.length; i += 1) {
    const model = candidateQueue[i]
    triedModels.add(model)
    const delayMs = model === primaryModel ? RETRY_SAME_MODEL_DELAY_MS : FALLBACK_DELAY_MS

    onRetry?.({
      attempt: i + 1,
      maxRetries: candidateQueue.length,
      delayMs,
      reason: `${lastResult.retryReason || formatStatusPrefix(lastResult.status)} · Trying ${model}`,
      model,
      status: lastResult.status,
    })

    await sleepWithSignal(delayMs, signal)

    const result = await requestWithOptional503Retry(model)
    if (result.text) {
      if (model !== primaryModel) {
        console.info(`[ULTRON Gemini] Succeeded using fallback model: ${model}`)
      }
      return { rawText: result.text, modelUsed: model }
    }

    lastResult = result
    attempts.push({
      model,
      status: result.status,
      rawMessage: result.rawMessage || result.errorMessage || 'Unknown error',
    })

    if (!result.canFallback || fastFailSet.has(result.status)) {
      break
    }
  }

  // 3. Only if all curated fallbacks failed, cache was cold, and discovery isn't skipped, check /models
  if (!skipDiscovery && !hasWarmCache && lastResult.canFallback && !fastFailSet.has(lastResult.status)) {
    const discovered = await discoverFallbackFlashModels(apiKey, primaryModel, signal)
    const extraModel = discovered.find((m) => !triedModels.has(m))
    if (extraModel) {
      onRetry?.({
        attempt: candidateQueue.length + 1,
        maxRetries: candidateQueue.length + 1,
        delayMs: FALLBACK_DELAY_MS,
        reason: `Trying ${extraModel}`,
        model: extraModel,
        status: lastResult.status,
      })
      await sleepWithSignal(FALLBACK_DELAY_MS, signal)
      const extraResult = await requestGeminiModel(
        extraModel,
        apiKey,
        systemInstruction,
        contents,
        signal,
        supportsThinkingConfig(extraModel),
        timeoutMs,
      )
      if (extraResult.text) {
        console.info(`[ULTRON Gemini] Succeeded using discovered fallback model: ${extraModel}`)
        return { rawText: extraResult.text, modelUsed: extraModel }
      }
      lastResult = extraResult
      attempts.push({
        model: extraModel,
        status: extraResult.status,
        rawMessage: extraResult.rawMessage || extraResult.errorMessage || 'Unknown error',
      })
    }
  }

  // Build concise diagnostic message containing exact HTTP status code(s) and raw error message(s)
  const summary = attempts
    .map((a) => `${formatStatusPrefix(a.status)} [${a.model}]: ${a.rawMessage.slice(0, 120)}`)
    .join(' | ')

  console.error('[ULTRON Gemini] All models failed:', attempts)

  throw new GeminiError(summary || lastResult.errorMessage || 'Unable to reach Gemini right now.', {
    status: lastResult.status,
    rawMessage: lastResult.rawMessage,
    attempts,
  })
}

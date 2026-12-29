import { VAULT_PROVIDER_MAP } from '../constants/agents'
import { MAX_CONTEXT_MESSAGES } from '../constants/defaults'
import type { AgentRole, ApiKeyVaultEntry, ChatMessage, VaultProvider } from '../types/ultron'

export interface VaultCallResult {
  rawText: string
  modelUsed: string
  provider: VaultProvider
}

export class VaultProviderError extends Error {
  public readonly status?: number
  public readonly provider: VaultProvider
  public readonly model: string

  constructor(message: string, options: { status?: number; provider: VaultProvider; model: string }) {
    super(message)
    this.name = 'VaultProviderError'
    this.status = options.status
    this.provider = options.provider
    this.model = options.model
  }
}

function isSafeHttpBaseUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, '')
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

export function resolveOpenAIChatEndpoint(entry: ApiKeyVaultEntry): string | null {
  const meta = VAULT_PROVIDER_MAP[entry.provider]
  const rawBase = entry.baseUrl?.trim() || meta.defaultBaseUrl
  const safeBase = isSafeHttpBaseUrl(rawBase)
  if (!safeBase) return null

  try {
    const parsed = new URL(safeBase)
    let cleanPath = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
    cleanPath = cleanPath.replace(/(?:\/v1){2,}(?=\/|$)/gi, '/v1')
    if (parsed.hostname.toLowerCase() === 'integrate.api.nvidia.com') {
      if (!cleanPath || cleanPath === '/') {
        cleanPath = '/v1'
      } else if (/^\/chat\/completions$/i.test(cleanPath)) {
        cleanPath = '/v1/chat/completions'
      }
    }
    parsed.pathname = /\/chat\/completions$/i.test(cleanPath)
      ? cleanPath
      : `${cleanPath}/chat/completions`
    return parsed.toString()
  } catch {
    return null
  }
}

export function resolveVaultModel(entry: ApiKeyVaultEntry, overrideModel?: string): string {
  const fromOverride = overrideModel?.trim() ?? ''
  if (fromOverride) return fromOverride
  const fromEntry = entry.defaultModel?.trim() ?? ''
  if (fromEntry) return fromEntry
  return VAULT_PROVIDER_MAP[entry.provider].defaultModel
}

export function formatVaultModelBadge(provider: VaultProvider, model: string): string {
  const cleanModel = model.trim()
  if (provider === 'gemini') {
    return cleanModel || 'gemini-2.5-flash'
  }
  return cleanModel ? `${provider} · ${cleanModel}` : provider
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim()
  if (!trimmed) return 'Not set'
  if (trimmed.length <= 8) return '••••••••'
  return `••••••${trimmed.slice(-4)}`
}

function buildChatMessages(
  systemInstruction: string,
  history: ChatMessage[],
  userPrompt: string,
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const recent = history.filter((m) => m.text.trim().length > 0).slice(-MAX_CONTEXT_MESSAGES)
  const msgs: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemInstruction },
  ]
  for (const m of recent) {
    msgs.push({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text.length > 1200 ? `${m.text.slice(0, 1200)}…` : m.text.trim(),
    })
  }
  msgs.push({ role: 'user', content: userPrompt.trim() })
  return msgs
}

function buildRoleTemperature(role: AgentRole): number {
  if (role === 'CREATOR' || role === 'MARKETER') return 0.75
  if (role === 'SALES') return 0.65
  if (role === 'BUILDER' || role === 'ARCHITECT' || role === 'CRITIC' || role === 'GUARDIAN') return 0.25
  if (role === 'RESEARCHER' || role === 'TRADER' || role === 'MEMORY') return 0.35
  return 0.55
}

function buildMaxTokens(role: AgentRole): number {
  if (role === 'BUILDER') return 8192
  if (role === 'CREATOR') return 4096
  if (
    role === 'ARCHITECT' ||
    role === 'MARKETER' ||
    role === 'SALES' ||
    role === 'CRITIC' ||
    role === 'EVOLVER' ||
    role === 'TRADER'
  ) {
    return 2048
  }
  return 600
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
  provider: VaultProvider = 'custom',
  model = 'default',
): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController()
  const onAbort = () => controller.abort('cancelled')
  externalSignal?.addEventListener('abort', onAbort, { once: true })
  const timer = window.setTimeout(() => controller.abort('timeout'), timeoutMs)

  try {
    const resp = await fetch(url, { ...init, signal: controller.signal })
    const text = await resp.text()
    return { ok: resp.ok, status: resp.status, text }
  } catch (err) {
    if (controller.signal.aborted) {
      if (externalSignal?.aborted) {
        throw new VaultProviderError('Request cancelled.', { provider, model })
      }
      throw new VaultProviderError(`HTTP 408 (${provider}): Timed out after ${Math.round(timeoutMs / 1000)}s`, {
        status: 408,
        provider,
        model,
      })
    }
    const msg = err instanceof Error ? err.message : 'Network error'
    throw new VaultProviderError(`Network (${provider}): ${msg.slice(0, 120)}`, {
      status: 0,
      provider,
      model,
    })
  } finally {
    window.clearTimeout(timer)
    externalSignal?.removeEventListener('abort', onAbort)
  }
}

function extractApiErrorMessage(rawText: string, status: number): string {
  try {
    const parsed = JSON.parse(rawText) as {
      error?: { message?: string } | string
      message?: string
      detail?: string
      title?: string
      upstreamUrl?: string
    }
    const upstreamSuffix =
      typeof parsed.upstreamUrl === 'string' && parsed.upstreamUrl.trim()
        ? ` [upstream: ${parsed.upstreamUrl.trim()}]`
        : ''
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return `${parsed.error.trim().slice(0, 160)}${upstreamSuffix}`
    }
    if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
      return `${parsed.error.message.trim().slice(0, 160)}${upstreamSuffix}`
    }
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
      const titlePrefix = typeof parsed.title === 'string' && parsed.title.trim() ? `${parsed.title.trim()}: ` : ''
      return `${titlePrefix}${parsed.detail.trim()}`.slice(0, 200) + upstreamSuffix
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return `${parsed.message.trim().slice(0, 160)}${upstreamSuffix}`
    }
    if (typeof parsed.title === 'string' && parsed.title.trim()) {
      return `${parsed.title.trim().slice(0, 160)}${upstreamSuffix}`
    }
  } catch {
    // Non-JSON body
  }
  const clean = rawText.replace(/\s+/g, ' ').trim().slice(0, 160)
  return clean || `HTTP ${status}`
}

async function callGeminiVault(
  entry: ApiKeyVaultEntry,
  model: string,
  userPrompt: string,
  history: ChatMessage[],
  systemInstruction: string,
  role: AgentRole,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<VaultCallResult> {
  const apiKey = entry.apiKey.trim()
  const baseUrl = isSafeHttpBaseUrl(entry.baseUrl?.trim() || VAULT_PROVIDER_MAP.gemini.defaultBaseUrl)
  if (!baseUrl) {
    throw new VaultProviderError('Invalid Gemini base URL.', { provider: 'gemini', model })
  }
  const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`

  const recent = history.filter((m) => m.text.trim().length > 0).slice(-MAX_CONTEXT_MESSAGES)
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = recent.map((m) => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: m.text.length > 1200 ? `${m.text.slice(0, 1200)}…` : m.text.trim() }],
  }))
  while (contents.length > 0 && contents[0].role !== 'user') {
    contents.shift()
  }
  contents.push({ role: 'user', parts: [{ text: userPrompt.trim() }] })

  const res = await fetchJsonWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          maxOutputTokens: buildMaxTokens(role),
          temperature: buildRoleTemperature(role),
        },
      }),
    },
    timeoutMs,
    signal,
    'gemini',
    model,
  )

  if (!res.ok) {
    throw new VaultProviderError(`HTTP ${res.status}: ${extractApiErrorMessage(res.text, res.status)}`, {
      status: res.status,
      provider: 'gemini',
      model,
    })
  }

  let rawText = ''
  try {
    const data = JSON.parse(res.text) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>
    }
    rawText =
      data.candidates?.[0]?.content?.parts
        ?.filter((p) => !p.thought)
        .map((p) => p.text ?? '')
        .join('')
        .trim() ?? ''
  } catch {
    throw new VaultProviderError('Invalid JSON from Gemini Vault endpoint.', { provider: 'gemini', model })
  }

  if (!rawText) {
    throw new VaultProviderError('Empty response from Gemini Vault model.', { provider: 'gemini', model })
  }

  return {
    rawText,
    modelUsed: formatVaultModelBadge('gemini', model),
    provider: 'gemini',
  }
}

async function callAnthropicVault(
  entry: ApiKeyVaultEntry,
  model: string,
  userPrompt: string,
  history: ChatMessage[],
  systemInstruction: string,
  role: AgentRole,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<VaultCallResult> {
  const baseUrl = isSafeHttpBaseUrl(entry.baseUrl?.trim() || VAULT_PROVIDER_MAP.anthropic.defaultBaseUrl)
  if (!baseUrl) {
    throw new VaultProviderError('Invalid Anthropic base URL.', { provider: 'anthropic', model })
  }
  const endpoint = /\/messages$/i.test(baseUrl) ? baseUrl : `${baseUrl}/messages`

  const recent = history.filter((m) => m.text.trim().length > 0).slice(-MAX_CONTEXT_MESSAGES)
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = recent.map((m) => ({
    role: m.role === 'model' ? 'assistant' : 'user',
    content: m.text.length > 1200 ? `${m.text.slice(0, 1200)}…` : m.text.trim(),
  }))
  while (messages.length > 0 && messages[0].role !== 'user') {
    messages.shift()
  }
  messages.push({ role: 'user', content: userPrompt.trim() })

  const res = await fetchJsonWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': entry.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: buildMaxTokens(role),
        temperature: buildRoleTemperature(role),
        system: systemInstruction,
        messages,
      }),
    },
    timeoutMs,
    signal,
    'anthropic',
    model,
  )

  if (!res.ok) {
    throw new VaultProviderError(`HTTP ${res.status}: ${extractApiErrorMessage(res.text, res.status)}`, {
      status: res.status,
      provider: 'anthropic',
      model,
    })
  }

  let rawText = ''
  try {
    const data = JSON.parse(res.text) as {
      content?: Array<{ type?: string; text?: string }>
    }
    rawText =
      data.content
        ?.filter((block) => block.type === 'text' || typeof block.text === 'string')
        .map((block) => block.text ?? '')
        .join('')
        .trim() ?? ''
  } catch {
    throw new VaultProviderError('Invalid JSON from Anthropic endpoint.', { provider: 'anthropic', model })
  }

  if (!rawText) {
    throw new VaultProviderError('Empty response from Anthropic model.', { provider: 'anthropic', model })
  }

  return {
    rawText,
    modelUsed: formatVaultModelBadge('anthropic', model),
    provider: 'anthropic',
  }
}

const CUSTOM_REASONING_TIMEOUT_MS = 60_000
const RETRY_503_DELAY_MS = 1_500

function isNemotronModel(model: string): boolean {
  return /nemotron/i.test(model)
}

function isReasoningModel(model: string): boolean {
  return /nemotron|deepseek[-_/]r1|\b(?:o1|o3)(?:[-/]|$)|qwq|reason/i.test(model)
}

function resolveVaultTimeoutMs(entry: ApiKeyVaultEntry, model: string, role: AgentRole): number {
  if (entry.provider === 'custom' || isReasoningModel(model) || role === 'BUILDER') {
    return CUSTOM_REASONING_TIMEOUT_MS
  }
  return role === 'CREATOR' ? 14_000 : 11_000
}

function sleepWithAbort(
  ms: number,
  signal?: AbortSignal,
  provider: VaultProvider = 'custom',
  model = '',
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new VaultProviderError('Request cancelled.', { provider, model }))
      return
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new VaultProviderError('Request cancelled.', { provider, model }))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function shouldDisableNemotronThinking(role: AgentRole, userPrompt: string): boolean {
  const trimmed = userPrompt.trim()
  if (/\b(?:think\s+deeply|step[\s-]+by[\s-]+step|deep\s+reasoning|full\s+reasoning)\b/i.test(trimmed)) {
    return false
  }
  const fastStructuredRole =
    role === 'GENERAL' ||
    role === 'OPERATOR' ||
    role === 'MEMORY' ||
    role === 'GUARDIAN' ||
    role === 'CREATOR' ||
    role === 'BUILDER'
  if (fastStructuredRole) return true
  return trimmed.length <= 200
}

function shouldUseProxyForOpenAIEntry(entry: ApiKeyVaultEntry, endpoint: string): boolean {
  if (!/^https:\/\//i.test(endpoint)) return false
  if (entry.provider === 'custom') return true
  const defaultBase = VAULT_PROVIDER_MAP[entry.provider].defaultBaseUrl.trim().replace(/\/+$/, '')
  const customBase = (entry.baseUrl ?? '').trim().replace(/\/+$/, '')
  return Boolean(customBase && defaultBase && customBase.toLowerCase() !== defaultBase.toLowerCase())
}

async function callOpenAICompatibleVault(
  entry: ApiKeyVaultEntry,
  model: string,
  userPrompt: string,
  history: ChatMessage[],
  systemInstruction: string,
  role: AgentRole,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<VaultCallResult> {
  const endpoint = resolveOpenAIChatEndpoint(entry)
  if (!endpoint) {
    throw new VaultProviderError('Missing or invalid OpenAI-compatible Base URL.', {
      provider: entry.provider,
      model,
    })
  }

  const maxTokens = buildMaxTokens(role)
  const payload: Record<string, unknown> = {
    model,
    messages: buildChatMessages(systemInstruction, history, userPrompt),
    temperature: buildRoleTemperature(role),
    max_tokens: maxTokens,
  }

  // Disable default thinking on Nemotron models (e.g. nemotron-3.5-super-vl-120b-a12b, nemotron-3-ultra)
  // so reasoning tokens don't consume max_tokens or stall structured JSON responses.
  if (
    isNemotronModel(model) &&
    !('extra_body' in payload) &&
    !('chat_template_kwargs' in payload)
  ) {
    if (shouldDisableNemotronThinking(role, userPrompt)) {
      payload.chat_template_kwargs = { enable_thinking: false }
    }
    const isShortChatRole =
      role === 'GENERAL' || role === 'OPERATOR' || role === 'MEMORY' || role === 'GUARDIAN'
    payload.max_tokens = isShortChatRole
      ? Math.max(maxTokens, 1024)
      : role === 'BUILDER'
        ? Math.max(maxTokens, 8192)
        : Math.max(maxTokens, 4096)
  }

  const useProxy = shouldUseProxyForOpenAIEntry(entry, endpoint)
  let requestUrl = endpoint
  let headers: Record<string, string>
  let requestBody: string

  if (useProxy) {
    requestUrl = '/api/proxy'
    headers = {
      'Content-Type': 'application/json',
    }
    requestBody = JSON.stringify({
      targetUrl: endpoint,
      apiKey: entry.apiKey.trim(),
      payload,
    })
  } else {
    headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${entry.apiKey.trim()}`,
    }
    if (entry.provider === 'openrouter') {
      headers['HTTP-Referer'] =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : 'https://ultron-ai-six-sigma.vercel.app'
      headers['X-Title'] = 'ULTRON AI Assistant'
    }
    requestBody = JSON.stringify(payload)
  }

  const res = await fetchJsonWithTimeout(
    requestUrl,
    {
      method: 'POST',
      headers,
      body: requestBody,
    },
    timeoutMs,
    signal,
    entry.provider,
    model,
  )

  if (!res.ok) {
    throw new VaultProviderError(`HTTP ${res.status}: ${extractApiErrorMessage(res.text, res.status)}`, {
      status: res.status,
      provider: entry.provider,
      model,
    })
  }

  let rawText = ''
  try {
    const data = JSON.parse(res.text) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    rawText = data.choices?.[0]?.message?.content?.trim() ?? ''
  } catch {
    throw new VaultProviderError(`Invalid JSON from ${entry.provider} endpoint.`, {
      provider: entry.provider,
      model,
    })
  }

  if (!rawText) {
    throw new VaultProviderError(`Empty response from ${entry.provider} model.`, {
      provider: entry.provider,
      model,
    })
  }

  return {
    rawText,
    modelUsed: formatVaultModelBadge(entry.provider, model),
    provider: entry.provider,
  }
}

export interface VaultCallOptions {
  timeoutMs?: number
  retry503Once?: boolean
}

/**
 * Calls a BYOK API Key Vault entry cleanly without ever logging raw API keys.
 * Supports Gemini, Anthropic/Claude, Groq, OpenRouter, DeepSeek, and Custom OpenAI-compatible URLs.
 */
export async function callVaultProvider(
  entry: ApiKeyVaultEntry,
  overrideModel: string | undefined,
  userPrompt: string,
  history: ChatMessage[],
  systemInstruction: string,
  role: AgentRole,
  signal?: AbortSignal,
  options?: VaultCallOptions,
): Promise<VaultCallResult> {
  const apiKey = entry.apiKey.trim()
  if (!apiKey) {
    throw new VaultProviderError('Assigned Vault entry has an empty API key.', {
      provider: entry.provider,
      model: overrideModel?.trim() || '',
    })
  }

  const model = resolveVaultModel(entry, overrideModel)
  if (!model) {
    throw new VaultProviderError('No model name configured for this Vault entry.', {
      provider: entry.provider,
      model: '',
    })
  }

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : resolveVaultTimeoutMs(entry, model, role)
  const maxAttempts = options?.retry503Once ? 2 : 1

  const invokeOnce = (): Promise<VaultCallResult> => {
    if (entry.provider === 'gemini') {
      return callGeminiVault(entry, model, userPrompt, history, systemInstruction, role, timeoutMs, signal)
    }
    if (entry.provider === 'anthropic') {
      return callAnthropicVault(entry, model, userPrompt, history, systemInstruction, role, timeoutMs, signal)
    }
    return callOpenAICompatibleVault(entry, model, userPrompt, history, systemInstruction, role, timeoutMs, signal)
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await invokeOnce()
    } catch (err) {
      if (signal?.aborted) throw err
      const is503 = err instanceof VaultProviderError && err.status === 503
      if (is503 && attempt < maxAttempts) {
        console.info(
          `[ULTRON Router] HTTP 503 from Vault "${entry.label}" (${model}) — retrying once in 1.5s...`,
        )
        await sleepWithAbort(RETRY_503_DELAY_MS, signal, entry.provider, model)
        continue
      }
      throw err
    }
  }

  throw new VaultProviderError(`Failed to reach ${entry.provider} model.`, {
    provider: entry.provider,
    model,
  })
}

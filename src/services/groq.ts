import { MAX_CONTEXT_MESSAGES, REQUEST_TIMEOUT_MS } from '../constants/defaults'
import type { AgentRole, ChatMessage, UltronSettings } from '../types/ultron'

const GROQ_CHAT_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions'
export const GROQ_FAST_MODEL = 'llama-3.1-8b-instant'
export const GROQ_SMART_MODEL = 'llama-3.3-70b-versatile'

export function resolveGroqApiKey(settings: UltronSettings): string {
  const fromSettings = settings.groqApiKey?.trim() ?? ''
  if (fromSettings) return fromSettings
  const fromEnv = (import.meta.env.VITE_GROQ_API_KEY as string | undefined)?.trim() ?? ''
  return fromEnv
}

export interface GroqReplyResult {
  rawText: string
  modelUsed: string
}

interface GroqMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

function buildGroqMessages(
  systemInstruction: string,
  history: ChatMessage[],
  userPrompt: string,
): GroqMessage[] {
  const recent = history.slice(-MAX_CONTEXT_MESSAGES)
  const msgs: GroqMessage[] = [{ role: 'system', content: systemInstruction }]
  for (const m of recent) {
    if (!m.text.trim()) continue
    msgs.push({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text.trim(),
    })
  }
  msgs.push({ role: 'user', content: userPrompt.trim() })
  return msgs
}

/**
 * Calls Groq's OpenAI-compatible chat completions endpoint (fast router / low-latency engine).
 * Uses zero hardcoded keys; returns null on missing key or recoverable failure so caller
 * falls back cleanly to Gemini.
 */
export async function generateGroqReply(
  userPrompt: string,
  history: ChatMessage[],
  systemInstruction: string,
  apiKey: string,
  role: AgentRole,
  signal?: AbortSignal,
  preferSmart = false,
): Promise<GroqReplyResult | null> {
  const key = apiKey.trim()
  if (!key) return null

  const isStructuredSpecialist =
    role === 'ARCHITECT' ||
    role === 'BUILDER' ||
    role === 'CRITIC' ||
    role === 'EVOLVER' ||
    role === 'TRADER' ||
    role === 'MARKETER' ||
    role === 'SALES'

  const preferredModels =
    preferSmart || role === 'RESEARCHER' || role === 'CREATOR' || isStructuredSpecialist
      ? [GROQ_SMART_MODEL, GROQ_FAST_MODEL]
      : [GROQ_FAST_MODEL, GROQ_SMART_MODEL]

  const messages = buildGroqMessages(systemInstruction, history, userPrompt)

  for (const model of preferredModels) {
    if (signal?.aborted) return null
    const controller = new AbortController()
    const onExternalAbort = () => controller.abort()
    signal?.addEventListener('abort', onExternalAbort, { once: true })
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      role === 'CREATOR' || isStructuredSpecialist
        ? Math.max(REQUEST_TIMEOUT_MS, 14000)
        : Math.min(REQUEST_TIMEOUT_MS, 9500),
    )

    try {
      const resp = await fetch(GROQ_CHAT_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages,
          temperature:
            role === 'CREATOR' || role === 'MARKETER'
              ? 0.75
              : role === 'RESEARCHER' || role === 'CRITIC' || role === 'BUILDER' || role === 'ARCHITECT'
                ? 0.3
                : 0.55,
          max_tokens:
            role === 'CREATOR'
              ? 3072
              : isStructuredSpecialist
                ? 2048
                : role === 'RESEARCHER'
                  ? 520
                  : 220,
        }),
      })

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '')
        console.warn(`[ULTRON Groq] HTTP ${resp.status} [${model}]: ${errText.slice(0, 140)}`)
        continue
      }

      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>
      }
      const content = data.choices?.[0]?.message?.content?.trim()
      if (content) {
        return {
          rawText: content,
          modelUsed: `groq · ${model}`,
        }
      }
    } catch (err) {
      console.warn(`[ULTRON Groq] Request failed [${model}]:`, err)
    } finally {
      window.clearTimeout(timeoutId)
      signal?.removeEventListener('abort', onExternalAbort)
    }
  }

  return null
}

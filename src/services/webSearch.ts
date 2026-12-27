import { stripSurroundingQuotes } from './actionParser'
import type { AgentRole, WebSearchSource } from '../types/ultron'

export interface LiveWebSearchResponse {
  ok: boolean
  query: string
  source: string
  results: WebSearchSource[]
  error?: string
}

const LIVE_WEB_SEARCH_TIMEOUT_MS = 6500

const LIVE_QUERY_PATTERN =
  /\b(?:latest|news|headlines?|today|aaj|kal|yesterday|tomorrow|trending|trend|price|rate|cost|kitna|kitne|current|currently|right\s+now|abhi|update|updates|score|live|match|winner|won|released?|release\s+date|launched?|launch|stock|nifty|sensex|bitcoin|btc|eth|crypto|gold|silver|usd|inr|rupee|exchange|weather|mausam|temperature|forecast|version|kya\s+chal\s+raha|search(?:\s+for|\s+about)?|look\s*up|lookup|web\s+search|find\s+out|who\s+is|who\s+won|what\s+happened|when\s+is|when\s+did|where\s+is|capital\s+of)\b|ताज़ा|ताजा|खबर|न्यूज़|न्यूज|आज|कीमत|भाव|ट्रेंडिंग|क्या\s+चल\s+रहा|स्कोर|मौसम/iu

const PURE_CODE_DEBUG_PATTERN =
  /\b(?:fix\s+(?:this|my|the)\s+code|debug\s+this|stack\s*trace|traceback|syntax\s+error|type\s*error|reference\s*error|big\s*o\s+notation|time\s+complexity)\b/i

/**
 * Determines whether a turn should fetch live web search snippets before calling Gemini/Groq.
 * Strictly gated to RESEARCHER role so OPERATOR, CREATOR, and casual GENERAL greetings never search.
 */
export function shouldTriggerLiveWebSearch(rawInput: string, role: AgentRole): boolean {
  if (role !== 'RESEARCHER') return false
  const clean = stripSurroundingQuotes(rawInput)
  if (!clean || clean.length < 4) return false

  // Skip pure local code-snippet debugging unless the user explicitly asks for latest/search info
  if (
    PURE_CODE_DEBUG_PATTERN.test(clean) &&
    !/\b(?:latest|news|version|release|search|current|today|aaj)\b/i.test(clean)
  ) {
    return false
  }

  return LIVE_QUERY_PATTERN.test(clean)
}

export function cleanSearchQuery(rawInput: string): string {
  return stripSurroundingQuotes(rawInput)
    .replace(/^(?:hey\s+ultron|ultron|please|pls|bhai|yaar|bro|mujhe|zara)\s+/i, '')
    .replace(/^(?:search\s+(?:for|about|online\s+for)?|web\s+search|google\s+search|look\s*up|lookup)\s+/i, '')
    .replace(/\s+(?:batao|bata\s*do|bataiye|dikhao|samjhao|search\s+karo|karo|please|pls|now|yaar|boss|bhai)[?.!।,]*$/iu, '')
    .replace(/[?.!।,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function getSourceDomainLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').slice(0, 32)
  } catch {
    return 'source'
  }
}

export async function fetchLiveWebSearch(
  rawQuery: string,
  signal?: AbortSignal,
  maxResults = 5,
): Promise<LiveWebSearchResponse> {
  const query = cleanSearchQuery(rawQuery) || stripSurroundingQuotes(rawQuery)
  if (!query) {
    return { ok: false, query: '', source: 'none', results: [] }
  }

  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  signal?.addEventListener('abort', onExternalAbort, { once: true })
  const timer = window.setTimeout(() => controller.abort(), LIVE_WEB_SEARCH_TIMEOUT_MS)

  try {
    const resp = await fetch(
      `/api/search?q=${encodeURIComponent(query)}&max=${Math.min(Math.max(maxResults, 1), 5)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      },
    )

    const contentType = resp.headers.get('content-type') ?? ''
    if (!resp.ok || !contentType.toLowerCase().includes('application/json')) {
      return {
        ok: false,
        query,
        source: 'none',
        results: [],
        error: `Search endpoint unavailable (HTTP ${resp.status})`,
      }
    }

    const data = (await resp.json()) as Partial<LiveWebSearchResponse>
    const safeResults = Array.isArray(data.results)
      ? data.results
          .filter(
            (item): item is WebSearchSource =>
              Boolean(item) &&
              typeof item.title === 'string' &&
              item.title.trim().length > 0 &&
              typeof item.url === 'string' &&
              isSafeHttpUrl(item.url),
          )
          .map((item) => ({
            title: item.title.trim().slice(0, 140),
            url: item.url.trim(),
            snippet: typeof item.snippet === 'string' ? item.snippet.trim().slice(0, 280) : '',
          }))
          .slice(0, maxResults)
      : []

    return {
      ok: Boolean(data.ok) && safeResults.length > 0,
      query,
      source: typeof data.source === 'string' ? data.source : 'web',
      results: safeResults,
      ...(typeof data.error === 'string' ? { error: data.error } : {}),
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Search request failed'
    console.warn('[ULTRON WebSearch] Lookup skipped:', message)
    return {
      ok: false,
      query,
      source: 'none',
      results: [],
      error: message,
    }
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', onExternalAbort)
  }
}

export function buildGroundedSearchContext(query: string, results: WebSearchSource[]): string {
  const snippetLines = results.map((r, i) => {
    const domain = getSourceDomainLabel(r.url)
    const snippetPart = r.snippet ? ` — ${r.snippet}` : ''
    return `${i + 1}. [${domain}] ${r.title}${snippetPart}`
  })

  return [
    `LIVE WEB SEARCH CONTEXT for "${query}" (use these snippets as your grounded source of truth):`,
    snippetLines.join('\n'),
    'Grounding rules:',
    '- Answer crisply in 2–3 natural spoken sentences (Hinglish/Hindi in Devanagari for Hindi words, English script for tech/proper nouns).',
    '- Base facts, prices, versions, and news strictly on the snippets above when available; be transparent if the snippets do not show the exact number.',
    '- NEVER include raw URLs, markdown links, http/https, or domain names like ".com" inside your spoken reply (clickable Sources chips are displayed separately in the UI).',
    '- Do NOT emit <<ACTION>> open_url tags for this summary.',
  ].join('\n')
}

/**
 * Ensures ElevenLabs TTS never reads out raw URLs, markdown links, or bare domains
 * from RESEARCHER summaries.
 */
export function stripUrlsForSpeech(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+\S*/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;!?।])/g, '$1')
    .trim()
}

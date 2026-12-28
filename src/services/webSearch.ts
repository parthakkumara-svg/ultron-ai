import { stripSurroundingQuotes } from './actionParser'
import type { AgentRole, LanguageMode, WebSearchSource } from '../types/ultron'

export interface LiveWebSearchResponse {
  ok: boolean
  query: string
  source: string
  results: WebSearchSource[]
  error?: string
}

const LIVE_WEB_SEARCH_TIMEOUT_MS = 7500

const LIVE_QUERY_PATTERN =
  /\b(?:latest|news|headlines?|today|aaj|kal|yesterday|tomorrow|trending|trend|price|rate|cost|kitna|kitne|current|currently|right\s+now|abhi|update|updates|score|live|match|winner|won|released?|release\s+date|launched?|launch|stock|nifty|sensex|bitcoin|btc|eth|crypto|gold|silver|usd|inr|rupee|exchange|weather|mausam|temperature|forecast|version|kya\s+chal\s+raha|search(?:\s+for|\s+about|\s+karo|\s+kar\s*do)?|look\s*up|lookup|web\s+search|find\s+out|who\s+is|who\s+won|what\s+happened|when\s+is|when\s+did|where\s+is|capital\s+of)\b|ताज़ा|ताजा|खबर|न्यूज़|न्यूज|आज|कीमत|भाव|ट्रेंडिंग|क्या\s+चल\s+रहा|स्कोर|मौसम/iu

const PURE_CODE_DEBUG_PATTERN =
  /\b(?:fix\s+(?:this|my|the)\s+code|debug\s+this|stack\s*trace|traceback|syntax\s+error|type\s*error|reference\s*error|big\s*o\s+notation|time\s+complexity)\b/i

const PLACEHOLDER_REPLY_PATTERN =
  /^(?:yeh\s+lijiye|ये\s+लीजिए|here\s+are\s+(?:the|your)|abhi\s+(?:screen|search)|i(?:'m|\s+am)\s+(?:pulling|fetching|showing)|maine\s+search\s+kar\s+diya|मैंने\s+सर्च\s+कर\s+दिया|search\s+results?\s+(?:aa|ready|on\s+screen|नीचे|यहाँ)|दिखा\s+रहा\s+हूँ|ला\s+रहा\s+हूँ)/iu

const TRADER_LIVE_PATTERN =
  /\b(?:price|prices|rate|today|aaj|latest|news|headlines?|live|current|currently|right\s+now|abhi|trend|trends|trending|update|updates|market\s+kaisa|kitna|kitne|nifty|sensex|bank\s*nifty|bitcoin|btc|eth|ethereum|crypto|gold|silver|usd|inr|share\s+price|stock\s+price|how\s+is\s+the\s+market)\b|आज|ताज़ा|ताजा|खबर|भाव|कीमत|निफ्टी|सेंसेक्स|बिटकॉइन|क्रिप्टो|मार्केट\s+कैसा/iu

/**
 * Determines whether a turn should fetch live web search snippets before calling Gemini/Groq.
 * Enabled for RESEARCHER (required grounding) and TRADER (optional live market/price context).
 */
export function shouldTriggerLiveWebSearch(rawInput: string, role: AgentRole): boolean {
  if (role !== 'RESEARCHER' && role !== 'TRADER') return false
  const clean = stripSurroundingQuotes(rawInput)
  if (!clean || clean.length < 4) return false

  if (role === 'TRADER') {
    if (
      /\b(?:explain|strategy|strategies|what\s+is|difference\s+between|how\s+does)\b/i.test(clean) &&
      !/\b(?:today|aaj|latest|news|current|live|price|rate|kaisa|now|abhi)\b/i.test(clean)
    ) {
      return false
    }
    return TRADER_LIVE_PATTERN.test(clean)
  }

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
    .replace(/^(?:aaj\s+(?:ke|ki|ka)|today'?s?)\s+/i, '')
    .replace(/^(?:search\s+(?:for|about|online\s+for)?|web\s+search|google\s+search|look\s*up|lookup)\s+/i, '')
    .replace(/\s+(?:batao|bata\s*do|bataiye|dikhao|samjhao|search\s+karo|search\s+kar\s*do|dhundho|dhoondo|karo|please|pls|now|yaar|boss|bhai)[?.!।,]*$/iu, '')
    .replace(/\s+(?:kya\s+hai|kya\s+hain)[?.!।,]*$/iu, '')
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

export function getSourceChipLabel(source: WebSearchSource): string {
  const named = source.sourceName?.trim()
  if (named) return named.slice(0, 28)
  return getSourceDomainLabel(source.url)
}

export async function fetchLiveWebSearch(
  rawQuery: string,
  signal?: AbortSignal,
  maxResults = 5,
): Promise<LiveWebSearchResponse> {
  const query = cleanSearchQuery(rawQuery) || stripSurroundingQuotes(rawQuery)
  if (!query) {
    return { ok: false, query: '', source: 'none', results: [], error: 'Empty query' }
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
            ...(typeof item.sourceName === 'string' && item.sourceName.trim()
              ? { sourceName: item.sourceName.trim().slice(0, 48) }
              : {}),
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
    console.warn('[ULTRON WebSearch] Lookup failed:', message)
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
    const label = getSourceChipLabel(r)
    const snippetPart = r.snippet ? ` — ${r.snippet}` : ''
    return `${i + 1}. [${label}] ${r.title}${snippetPart}`
  })

  return [
    `LIVE WEB SEARCH RESULTS for "${query}" (grounded source of truth):`,
    snippetLines.join('\n'),
    'STRICT SUMMARIZATION RULES:',
    '- Summarize the ACTUAL top 2–3 headlines/facts from the numbered results above right now in 2–4 crisp spoken sentences.',
    '- NEVER use placeholder replies like "Yeh lijiye search results", "abhi screen par la raha hoon", "Here are the search results", or "I am pulling up the results". Always give the real summary immediately.',
    '- Base facts, prices, versions, and news strictly on the snippets above; if exact numbers are missing, say so briefly.',
    '- NEVER include raw URLs, markdown links, http/https, or domain names like ".com" inside your spoken reply (clickable Sources chips are rendered separately).',
    '- Do NOT emit <<ACTION>> open_url tags for this summary.',
  ].join('\n')
}

/**
 * Embeds live search snippets directly into the user turn sent to Gemini/Groq so even fast/lite
 * models reliably summarize the real headlines instead of emitting placeholder phrases.
 */
export function buildGroundedUserMessage(
  originalPrompt: string,
  query: string,
  results: WebSearchSource[],
): string {
  const snippetLines = results.map((r, i) => {
    const label = getSourceChipLabel(r)
    const detail = r.snippet ? ` — ${r.snippet}` : ''
    return `${i + 1}. [${label}] ${r.title}${detail}`
  })

  return [
    `User request: ${originalPrompt}`,
    '',
    `Live web search results for "${query}":`,
    snippetLines.join('\n'),
    '',
    'Summarize the key headlines/facts from these live results directly in 2–4 crisp sentences. Do NOT reply with placeholder phrases like "Yeh lijiye search results" or "abhi screen par la raha hoon", and do NOT output URLs or markdown links.',
  ].join('\n')
}

/**
 * Clean honest message used when /api/search fails or returns zero results.
 */
export function buildSearchUnavailableReply(query: string, languageMode: LanguageMode): string {
  const topic = query.trim() || 'your query'
  if (languageMode === 'english') {
    return `I couldn't fetch live web search results for "${topic}" right now. Please try again in a moment.`
  }
  if (languageMode === 'hindi') {
    return `अभी "${topic}" के लिए live web search results नहीं मिल पाए। कृपया थोड़ी देर बाद फिर कोशिश करें।`
  }
  return `Boss, अभी "${topic}" के live search results fetch नहीं हो पाए। थोड़ी देर बाद फिर try करो।`
}

/**
 * Defense-in-depth: if an LLM still returns a short placeholder despite grounded snippets,
 * synthesize a real headline summary straight from the fetched sources.
 */
export function isPlaceholderSearchReply(text: string): boolean {
  const clean = text.trim()
  if (!clean) return true
  if (clean.length < 90 && PLACEHOLDER_REPLY_PATTERN.test(clean)) return true
  return false
}

export function buildFallbackHeadlineSummary(
  results: WebSearchSource[],
  languageMode: LanguageMode,
): string {
  const top = results.slice(0, 3).map((r) => {
    const label = getSourceChipLabel(r)
    return `${r.title} (${label})`
  })
  const joined = top.join('; ')
  if (languageMode === 'english') {
    return `Here are the top live highlights: ${joined}.`
  }
  if (languageMode === 'hindi') {
    return `ताज़ा मुख्य खबरें ये हैं: ${joined}।`
  }
  return `Boss, ये रहे top live highlights: ${joined}।`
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

import type { IncomingMessage, ServerResponse } from 'node:http'

interface SearchResultItem {
  title: string
  url: string
  snippet: string
}

interface ApiRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>
}

const REQUEST_TIMEOUT_MS = 5500
const DEFAULT_MAX_RESULTS = 5
const MAX_ALLOWED_RESULTS = 5
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode
  res.end(JSON.stringify(body))
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : ''
    })
}

function stripTagsAndClean(raw: string, maxLen: number): string {
  const withoutTags = raw.replace(/<[^>]+>/g, ' ')
  const decoded = decodeHtmlEntities(withoutTags)
  const normalized = decoded.replace(/\s+/g, ' ').trim()
  if (normalized.length <= maxLen) return normalized
  return `${normalized.slice(0, maxLen - 1).trim()}…`
}

function normalizeSearchUrl(rawHref: string): string | null {
  const decoded = decodeHtmlEntities(rawHref).trim()
  if (!decoded) return null

  let candidate = decoded
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`
  }

  try {
    const parsed = new URL(candidate)
    // Unwrap DuckDuckGo redirect URLs (/l/?uddg=https%3A%2F%2F...)
    if (
      (parsed.hostname === 'duckduckgo.com' || parsed.hostname.endsWith('.duckduckgo.com')) &&
      parsed.pathname.startsWith('/l/')
    ) {
      const uddg = parsed.searchParams.get('uddg')
      if (uddg) {
        const target = new URL(uddg)
        if (target.protocol === 'http:' || target.protocol === 'https:') {
          return target.toString()
        }
      }
      return null
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

function dedupeResults(items: SearchResultItem[], maxResults: number): SearchResultItem[] {
  const seen = new Set<string>()
  const output: SearchResultItem[] = []
  for (const item of items) {
    const key = item.url.replace(/\/+$/, '').toLowerCase()
    if (!key || seen.has(key) || !item.title) continue
    seen.add(key)
    output.push(item)
    if (output.length >= maxResults) break
  }
  return output
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
        ...(init?.headers ?? {}),
      },
    })
  } finally {
    clearTimeout(timer)
  }
}

async function searchDuckDuckGoLite(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`
  const resp = await fetchWithTimeout(url, {
    headers: {
      Accept: 'text/html,application/xhtml+xml',
    },
  })
  if (!resp.ok) return []
  const html = await resp.text()
  if (!html || html.includes('anomaly-modal') || html.includes('bots use DuckDuckGo')) {
    return []
  }

  const results: SearchResultItem[] = []
  const linkRegex = /<a\b[^>]*class=(?:["'][^"']*result-link[^"']*["']|result-link)[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  const snippetRegex = /<td\b[^>]*class=(?:["'][^"']*result-snippet[^"']*["']|result-snippet)[^>]*>([\s\S]*?)<\/td>/gi

  const links: Array<{ url: string; title: string }> = []
  let linkMatch: RegExpExecArray | null
  while ((linkMatch = linkRegex.exec(html)) !== null) {
    const cleanUrl = normalizeSearchUrl(linkMatch[1])
    const cleanTitle = stripTagsAndClean(linkMatch[2], 140)
    if (cleanUrl && cleanTitle) {
      links.push({ url: cleanUrl, title: cleanTitle })
    }
  }

  const snippets: string[] = []
  let snippetMatch: RegExpExecArray | null
  while ((snippetMatch = snippetRegex.exec(html)) !== null) {
    snippets.push(stripTagsAndClean(snippetMatch[1], 280))
  }

  for (let i = 0; i < links.length; i += 1) {
    results.push({
      title: links[i].title,
      url: links[i].url,
      snippet: snippets[i] ?? '',
    })
  }

  return dedupeResults(results, maxResults)
}

async function searchDuckDuckGoHtml(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
  const resp = await fetchWithTimeout(url, {
    headers: {
      Accept: 'text/html,application/xhtml+xml',
    },
  })
  if (!resp.ok) return []
  const html = await resp.text()
  if (!html || html.includes('anomaly-modal') || html.includes('bots use DuckDuckGo')) {
    return []
  }

  const results: SearchResultItem[] = []
  const linkRegex = /<a\b[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  const snippetRegex = /<(?:a|div)\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/gi

  const links: Array<{ url: string; title: string }> = []
  let linkMatch: RegExpExecArray | null
  while ((linkMatch = linkRegex.exec(html)) !== null) {
    const cleanUrl = normalizeSearchUrl(linkMatch[1])
    const cleanTitle = stripTagsAndClean(linkMatch[2], 140)
    if (cleanUrl && cleanTitle) {
      links.push({ url: cleanUrl, title: cleanTitle })
    }
  }

  const snippets: string[] = []
  let snippetMatch: RegExpExecArray | null
  while ((snippetMatch = snippetRegex.exec(html)) !== null) {
    snippets.push(stripTagsAndClean(snippetMatch[1], 280))
  }

  for (let i = 0; i < links.length; i += 1) {
    results.push({
      title: links[i].title,
      url: links[i].url,
      snippet: snippets[i] ?? '',
    })
  }

  return dedupeResults(results, maxResults)
}

interface DuckDuckGoTopic {
  Text?: string
  FirstURL?: string
  Topics?: DuckDuckGoTopic[]
}

interface DuckDuckGoInstantResponse {
  Heading?: string
  AbstractText?: string
  AbstractURL?: string
  Answer?: string
  RelatedTopics?: DuckDuckGoTopic[]
}

async function searchDuckDuckGoInstant(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
  const resp = await fetchWithTimeout(url, {
    headers: {
      Accept: 'application/json',
    },
  })
  if (!resp.ok) return []

  const data = (await resp.json()) as DuckDuckGoInstantResponse
  const results: SearchResultItem[] = []

  if (data.AbstractText && data.AbstractURL) {
    const cleanUrl = normalizeSearchUrl(data.AbstractURL)
    if (cleanUrl) {
      results.push({
        title: stripTagsAndClean(data.Heading || query, 140),
        url: cleanUrl,
        snippet: stripTagsAndClean(data.AbstractText, 280),
      })
    }
  }

  const flattenTopics = (topics: DuckDuckGoTopic[] | undefined) => {
    if (!Array.isArray(topics)) return
    for (const topic of topics) {
      if (Array.isArray(topic.Topics)) {
        flattenTopics(topic.Topics)
        continue
      }
      if (topic.FirstURL && topic.Text) {
        const cleanUrl = normalizeSearchUrl(topic.FirstURL)
        if (!cleanUrl) continue
        const fullText = stripTagsAndClean(topic.Text, 280)
        const titlePart = fullText.split(/\s+[-–—]\s+/)[0]?.trim() || fullText.slice(0, 72)
        results.push({
          title: titlePart.slice(0, 140),
          url: cleanUrl,
          snippet: fullText,
        })
      }
    }
  }

  flattenTopics(data.RelatedTopics)
  return dedupeResults(results, maxResults)
}

interface WikipediaSearchResponse {
  query?: {
    search?: Array<{
      title?: string
      pageid?: number
      snippet?: string
    }>
  }
}

async function searchWikipedia(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${maxResults}&srsearch=${encodeURIComponent(query)}`
  const resp = await fetchWithTimeout(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'UltronAssistant/1.0 (https://ultron-ai-six-sigma.vercel.app)',
    },
  })
  if (!resp.ok) return []

  const data = (await resp.json()) as WikipediaSearchResponse
  const items = data.query?.search ?? []
  const results: SearchResultItem[] = []

  for (const item of items) {
    const title = stripTagsAndClean(item.title ?? '', 140)
    if (!title) continue
    const wikiUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`
    results.push({
      title,
      url: wikiUrl,
      snippet: stripTagsAndClean(item.snippet ?? '', 280),
    })
  }

  return dedupeResults(results, maxResults)
}

function readQueryParam(req: ApiRequest, key: string): string {
  const fromQuery = req.query?.[key]
  if (typeof fromQuery === 'string') return fromQuery
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string') return fromQuery[0]

  try {
    const parsed = new URL(req.url ?? '/', 'http://localhost')
    return parsed.searchParams.get(key) ?? ''
  } catch {
    return ''
  }
}

export default async function handler(req: ApiRequest, res: ServerResponse): Promise<void> {
  setCorsHeaders(res)

  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }

  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { ok: false, results: [], error: 'Method not allowed' })
    return
  }

  const rawQuery = readQueryParam(req, 'q').trim()
  if (!rawQuery) {
    sendJson(res, 400, { ok: false, results: [], error: 'Missing query parameter q' })
    return
  }

  const query = rawQuery.slice(0, 200)
  const rawMax = Number.parseInt(readQueryParam(req, 'max'), 10)
  const maxResults = Number.isFinite(rawMax)
    ? Math.min(Math.max(rawMax, 1), MAX_ALLOWED_RESULTS)
    : DEFAULT_MAX_RESULTS

  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300')

  const providers: Array<{
    name: string
    run: (q: string, max: number) => Promise<SearchResultItem[]>
  }> = [
    { name: 'duckduckgo-lite', run: searchDuckDuckGoLite },
    { name: 'duckduckgo-html', run: searchDuckDuckGoHtml },
    { name: 'duckduckgo-instant', run: searchDuckDuckGoInstant },
    { name: 'wikipedia', run: searchWikipedia },
  ]

  const errors: string[] = []

  for (const provider of providers) {
    try {
      const results = await provider.run(query, maxResults)
      if (results.length > 0) {
        sendJson(res, 200, {
          ok: true,
          query,
          source: provider.name,
          results,
        })
        return
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      errors.push(`${provider.name}: ${msg.slice(0, 80)}`)
    }
  }

  sendJson(res, 200, {
    ok: false,
    query,
    source: 'none',
    results: [],
    ...(errors.length > 0 ? { error: errors.join(' | ') } : {}),
  })
}

import type { IncomingMessage, ServerResponse } from 'node:http'

interface SearchResultItem {
  title: string
  url: string
  snippet: string
  sourceName?: string
}

interface ApiRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>
}

const REQUEST_TIMEOUT_MS = 5500
const DEFAULT_MAX_RESULTS = 5
const MAX_ALLOWED_RESULTS = 5
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const NEWS_QUERY_REGEX =
  /\b(?:news|latest|headlines?|trending|today|aaj|khabar|update|updates|breaking|tech\s+news|current\s+affairs|what\s+happened)\b|ताज़ा|ताजा|खबर|न्यूज़|न्यूज|आज|ट्रेंडिंग/iu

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
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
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
  const decoded = decodeHtmlEntities(raw)
  const withoutTags = decoded.replace(/<[^>]+>/g, ' ')
  const normalized = decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim()
  if (normalized.length <= maxLen) return normalized
  return `${normalized.slice(0, maxLen - 1).trim()}…`
}

function getAttr(attrs: string, name: string): string | null {
  const quoted = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs)
  if (quoted) return quoted[1] ?? quoted[2] ?? ''
  const unquoted = new RegExp(`\\b${name}\\s*=\\s*([^\\s>"']+)`, 'i').exec(attrs)
  return unquoted ? unquoted[1] : null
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

function formatShortDate(rawDate: string): string {
  try {
    const parsed = new Date(rawDate)
    if (Number.isNaN(parsed.getTime())) return ''
    return parsed.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return ''
  }
}

function stripNewsFiller(query: string): string {
  const cleaned = query
    .replace(/\b(?:aaj\s+(?:ke|ki|ka)|today'?s?|search\s+karo|karo|batao|latest)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length >= 2 ? cleaned : query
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

/**
 * Google News RSS search (free, zero API key, returns actual dated headlines with publishers).
 */
async function searchGoogleNewsRss(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const rssQuery = stripNewsFiller(query)
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(rssQuery)}&hl=en-IN&gl=IN&ceid=IN:en`
  const resp = await fetchWithTimeout(url, {
    headers: {
      Accept: 'application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.8',
    },
  })
  if (!resp.ok) {
    console.warn(`[api/search] google-news-rss HTTP ${resp.status}`)
    return []
  }

  const xml = await resp.text()
  if (!xml || !xml.includes('<item>')) return []

  const results: SearchResultItem[] = []
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi
  let match: RegExpExecArray | null

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1]
    const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? ''
    const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? ''
    const rawDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? ''
    const rawSource = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? ''

    const cleanUrl = normalizeSearchUrl(rawLink)
    const sourceName = stripTagsAndClean(rawSource, 48)
    let title = stripTagsAndClean(rawTitle, 160)
    if (sourceName && title.endsWith(` - ${sourceName}`)) {
      title = title.slice(0, title.length - sourceName.length - 3).trim()
    }
    if (!cleanUrl || !title) continue

    const shortDate = formatShortDate(rawDate)
    const meta = [sourceName, shortDate].filter(Boolean).join(' · ')
    const snippet = meta ? `${meta} — ${title}` : title

    results.push({
      title: title.slice(0, 140),
      url: cleanUrl,
      snippet: snippet.slice(0, 280),
      ...(sourceName ? { sourceName } : {}),
    })
  }

  return dedupeResults(results, maxResults)
}

/**
 * Attribute-order-independent anchor parser for DuckDuckGo Lite & HTML pages.
 * DDG frequently puts href/rel BEFORE class, so regexes must inspect attributes separately.
 */
function parseAnchorsByClass(
  html: string,
  classToken: string,
): Array<{ url: string; title: string }> {
  const found: Array<{ url: string; title: string }> = []
  const anchorRegex = /<a\b([^>]+)>([\s\S]*?)<\/a>/gi
  const classMatcher = new RegExp(`(?:^|\\s)${classToken}(?:\\s|$)`, 'i')
  let match: RegExpExecArray | null

  while ((match = anchorRegex.exec(html)) !== null) {
    const attrs = match[1]
    const classVal = getAttr(attrs, 'class')
    if (!classVal || !classMatcher.test(classVal)) continue
    const href = getAttr(attrs, 'href')
    if (!href) continue
    const cleanUrl = normalizeSearchUrl(href)
    const cleanTitle = stripTagsAndClean(match[2], 140)
    if (cleanUrl && cleanTitle) {
      found.push({ url: cleanUrl, title: cleanTitle })
    }
  }
  return found
}

async function searchDuckDuckGoLite(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`
  const resp = await fetchWithTimeout(url, {
    headers: {
      Accept: 'text/html,application/xhtml+xml',
    },
  })
  if (!resp.ok) {
    console.warn(`[api/search] duckduckgo-lite HTTP ${resp.status}`)
    return []
  }
  const html = await resp.text()
  if (!html || html.includes('anomaly-modal') || html.includes('bots use DuckDuckGo')) {
    console.warn('[api/search] duckduckgo-lite blocked or returned challenge page')
    return []
  }

  const links = parseAnchorsByClass(html, 'result-link')
  const snippets: string[] = []
  const snippetRegex = /<td\b[^>]*class=(?:["'][^"']*result-snippet[^"']*["']|result-snippet)[^>]*>([\s\S]*?)<\/td>/gi
  let snippetMatch: RegExpExecArray | null
  while ((snippetMatch = snippetRegex.exec(html)) !== null) {
    snippets.push(stripTagsAndClean(snippetMatch[1], 280))
  }

  const results = links.map((link, i) => ({
    title: link.title,
    url: link.url,
    snippet: snippets[i] ?? '',
  }))
  return dedupeResults(results, maxResults)
}

async function searchDuckDuckGoHtml(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
  const resp = await fetchWithTimeout(url, {
    headers: {
      Accept: 'text/html,application/xhtml+xml',
    },
  })
  if (!resp.ok) {
    console.warn(`[api/search] duckduckgo-html HTTP ${resp.status}`)
    return []
  }
  const html = await resp.text()
  if (!html || html.includes('anomaly-modal') || html.includes('bots use DuckDuckGo')) {
    console.warn('[api/search] duckduckgo-html blocked or returned challenge page')
    return []
  }

  const links = parseAnchorsByClass(html, 'result__a')
  const snippets: string[] = []
  const snippetRegex = /<(?:a|div)\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/gi
  let snippetMatch: RegExpExecArray | null
  while ((snippetMatch = snippetRegex.exec(html)) !== null) {
    snippets.push(stripTagsAndClean(snippetMatch[1], 280))
  }

  const results = links.map((link, i) => ({
    title: link.title,
    url: link.url,
    snippet: snippets[i] ?? '',
  }))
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
  RelatedTopics?: DuckDuckGoTopic[]
}

async function searchDuckDuckGoInstant(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
  const resp = await fetchWithTimeout(url, {
    headers: {
      Accept: 'application/json',
    },
  })
  if (!resp.ok) {
    console.warn(`[api/search] duckduckgo-instant HTTP ${resp.status}`)
    return []
  }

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
  if (!resp.ok) {
    console.warn(`[api/search] wikipedia HTTP ${resp.status}`)
    return []
  }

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
      sourceName: 'Wikipedia',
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

  const isNews = NEWS_QUERY_REGEX.test(query)
  const providers: Array<{
    name: string
    run: (q: string, max: number) => Promise<SearchResultItem[]>
  }> = isNews
    ? [
        { name: 'google-news-rss', run: searchGoogleNewsRss },
        { name: 'duckduckgo-lite', run: searchDuckDuckGoLite },
        { name: 'duckduckgo-html', run: searchDuckDuckGoHtml },
        { name: 'duckduckgo-instant', run: searchDuckDuckGoInstant },
        { name: 'wikipedia', run: searchWikipedia },
      ]
    : [
        { name: 'duckduckgo-lite', run: searchDuckDuckGoLite },
        { name: 'duckduckgo-html', run: searchDuckDuckGoHtml },
        { name: 'google-news-rss', run: searchGoogleNewsRss },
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
      console.warn(`[api/search] ${provider.name} failed for "${query}": ${msg}`)
      errors.push(`${provider.name}: ${msg.slice(0, 80)}`)
    }
  }

  console.warn(`[api/search] All providers returned empty for "${query}"`, errors)
  sendJson(res, 200, {
    ok: false,
    query,
    source: 'none',
    results: [],
    ...(errors.length > 0 ? { error: errors.join(' | ') } : { error: 'No results returned' }),
  })
}

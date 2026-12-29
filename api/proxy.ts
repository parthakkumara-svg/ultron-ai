import type { IncomingMessage, ServerResponse } from 'node:http'

interface ApiRequest extends IncomingMessage {
  body?: unknown
}

interface ProxyRequestBody {
  targetUrl?: unknown
  apiKey?: unknown
  payload?: unknown
}

export const maxDuration = 60

const MAX_BODY_BYTES = 2 * 1024 * 1024 // 2 MiB
const UPSTREAM_TIMEOUT_MS = 58_000

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode
  res.end(JSON.stringify(body))
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '169.254.169.254' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) ||
    /^\[(?:fc|fd|fe80:|::ffff:127\.|::ffff:10\.|::ffff:192\.168\.|::ffff:172\.(?:1[6-9]|2\d|3[01])\.)/i.test(host)
  )
}

/**
 * Validates that targetUrl uses HTTPS (non-private host) and ensures it targets `/chat/completions`
 * without duplicate `/v1/v1` or missing `/v1` on NVIDIA NIM.
 */
export function normalizeProxyTargetUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:' || !parsed.hostname) return null
  if (parsed.username || parsed.password) return null
  if (isBlockedHostname(parsed.hostname)) return null

  let cleanPath = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  // Collapse accidental duplicate /v1/v1 segments
  cleanPath = cleanPath.replace(/(?:\/v1){2,}(?=\/|$)/gi, '/v1')

  // Ensure NVIDIA NIM root or /chat/completions always includes /v1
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
  parsed.hash = ''

  const normalized = parsed.toString()
  return normalized.startsWith('https://') ? normalized : null
}

function readRawBody(req: ApiRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let totalBytes = 0

    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalBytes += buf.byteLength
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'))
        req.destroy()
        return
      }
      chunks.push(buf)
    })

    req.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'))
    })

    req.on('error', (err) => {
      reject(err)
    })
  })
}

async function parseRequestBody(req: ApiRequest): Promise<ProxyRequestBody | null> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as ProxyRequestBody
  }
  const raw = typeof req.body === 'string' ? req.body : await readRawBody(req)
  if (!raw.trim()) return null
  const parsed = JSON.parse(raw) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  return parsed as ProxyRequestBody
}

function getLastUserPrompt(messages: unknown): string {
  if (!Array.isArray(messages)) return ''
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i] as { role?: unknown; content?: unknown } | null
    if (msg && msg.role === 'user' && typeof msg.content === 'string') {
      return msg.content.trim()
    }
  }
  return ''
}

function prepareUpstreamPayload(rawPayload: Record<string, unknown>): Record<string, unknown> {
  const model = typeof rawPayload.model === 'string' ? rawPayload.model : ''
  if (!/nemotron/i.test(model)) {
    return rawPayload
  }
  const next: Record<string, unknown> = { ...rawPayload }
  if (!('extra_body' in next) && !('chat_template_kwargs' in next)) {
    const lastUser = getLastUserPrompt(next.messages)
    const wantsDeepThinking =
      /\b(?:think\s+deeply|step[\s-]+by[\s-]+step|deep\s+reasoning|full\s+reasoning)\b/i.test(lastUser)
    if (!wantsDeepThinking) {
      next.chat_template_kwargs = { enable_thinking: false }
    }
  }
  if (typeof next.max_tokens !== 'number' || !Number.isFinite(next.max_tokens) || next.max_tokens <= 0) {
    next.max_tokens = 4096
  }
  return next
}

export default async function handler(req: ApiRequest, res: ServerResponse): Promise<void> {
  setCorsHeaders(res)

  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: { message: 'Method not allowed. Use POST.' } })
    return
  }

  let body: ProxyRequestBody | null
  try {
    body = await parseRequestBody(req)
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { error: { message: 'Request body too large.' } })
      return
    }
    sendJson(res, 400, { error: { message: 'Invalid JSON request body.' } })
    return
  }

  if (!body) {
    sendJson(res, 400, { error: { message: 'Missing JSON request body.' } })
    return
  }

  const targetUrl = normalizeProxyTargetUrl(body.targetUrl)
  if (!targetUrl) {
    sendJson(res, 400, {
      error: {
        message: 'Invalid targetUrl. Must be a public https:// OpenAI-compatible base or /chat/completions URL.',
      },
    })
    return
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
  if (!apiKey) {
    sendJson(res, 400, { error: { message: 'Missing apiKey.' } })
    return
  }

  if (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload)) {
    sendJson(res, 400, { error: { message: 'Missing or invalid payload object.' } })
    return
  }

  const upstreamPayload = prepareUpstreamPayload(body.payload as Record<string, unknown>)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)

  try {
    const upstream = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(upstreamPayload),
      signal: controller.signal,
    })

    const upstreamText = await upstream.text()
    try {
      const upstreamJson = JSON.parse(upstreamText) as unknown
      if (!upstream.ok) {
        const snippet = upstreamText.replace(/\s+/g, ' ').trim().slice(0, 400)
        console.warn('[api/proxy] Upstream non-2xx', {
          status: upstream.status,
          upstreamUrl: targetUrl,
          body: snippet,
        })
        if (upstreamJson && typeof upstreamJson === 'object' && !Array.isArray(upstreamJson)) {
          sendJson(res, upstream.status, {
            ...(upstreamJson as Record<string, unknown>),
            upstreamUrl: targetUrl,
          })
          return
        }
        sendJson(res, upstream.status, {
          error: { message: snippet || `Upstream returned HTTP ${upstream.status}` },
          upstreamUrl: targetUrl,
        })
        return
      }
      sendJson(res, upstream.status, upstreamJson)
    } catch {
      const snippet = upstreamText.replace(/\s+/g, ' ').trim().slice(0, 400)
      if (!upstream.ok) {
        console.warn('[api/proxy] Upstream non-2xx (non-JSON)', {
          status: upstream.status,
          upstreamUrl: targetUrl,
          body: snippet,
        })
      }
      sendJson(res, upstream.status, {
        error: { message: snippet || `Upstream returned HTTP ${upstream.status}` },
        upstreamUrl: targetUrl,
      })
    }
  } catch (err) {
    if (controller.signal.aborted) {
      console.warn('[api/proxy] Upstream timeout', { upstreamUrl: targetUrl, timeoutMs: UPSTREAM_TIMEOUT_MS })
      sendJson(res, 504, {
        error: { message: `Upstream endpoint timed out after ${Math.round(UPSTREAM_TIMEOUT_MS / 1000)}s.` },
        upstreamUrl: targetUrl,
      })
      return
    }
    const errName = err instanceof Error ? err.name : 'FetchError'
    console.warn('[api/proxy] Upstream fetch error', { upstreamUrl: targetUrl, errName })
    sendJson(res, 502, {
      error: { message: `Failed to reach upstream endpoint (${errName}).` },
      upstreamUrl: targetUrl,
    })
  } finally {
    clearTimeout(timer)
  }
}

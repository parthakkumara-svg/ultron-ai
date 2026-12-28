import { DEFAULT_LOCAL_BRIDGE_URL } from '../constants/defaults'

export interface LocalBridgeHealthResult {
  online: boolean
  url: string
  ffmpeg: {
    installed: boolean
    version: string | null
  }
  skills: string[]
  error?: string
}

const BRIDGE_HEALTH_TIMEOUT_MS = 2500

export function normalizeBridgeUrl(raw?: string): string {
  const cleaned = (raw ?? '').trim().replace(/\/+$/, '')
  if (!cleaned) return DEFAULT_LOCAL_BRIDGE_URL
  if (/^https?:\/\//i.test(cleaned)) return cleaned
  return `http://${cleaned}`
}

/**
 * Safely checks `GET <bridgeUrl>/health` with a short timeout.
 * Never throws or blocks UI when the local backend is offline.
 */
export async function checkLocalBridgeHealth(
  rawUrl?: string,
  timeoutMs = BRIDGE_HEALTH_TIMEOUT_MS,
): Promise<LocalBridgeHealthResult> {
  const url = normalizeBridgeUrl(rawUrl)
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const resp = await fetch(`${url}/health`, {
      method: 'GET',
      signal: controller.signal,
    })
    if (!resp.ok) {
      return {
        online: false,
        url,
        ffmpeg: { installed: false, version: null },
        skills: [],
        error: `HTTP ${resp.status} from ${url}/health`,
      }
    }

    const data = (await resp.json()) as {
      status?: string
      ffmpeg?: { installed?: boolean; version?: string | null }
      skills?: unknown
    }

    const isOk = data.status === 'ok'
    return {
      online: isOk,
      url,
      ffmpeg: {
        installed: Boolean(data.ffmpeg?.installed),
        version: typeof data.ffmpeg?.version === 'string' ? data.ffmpeg.version : null,
      },
      skills: Array.isArray(data.skills)
        ? data.skills.filter((s): s is string => typeof s === 'string')
        : [],
      ...(isOk ? {} : { error: 'Unexpected /health response payload.' }),
    }
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError'
    return {
      online: false,
      url,
      ffmpeg: { installed: false, version: null },
      skills: [],
      error: isTimeout
        ? `Timed out after ${(timeoutMs / 1000).toFixed(1)}s`
        : 'Local backend not reachable',
    }
  } finally {
    window.clearTimeout(timeoutId)
  }
}

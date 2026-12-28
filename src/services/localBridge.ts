import { DEFAULT_LOCAL_BRIDGE_URL } from '../constants/defaults'
import type { CreatorDraft, CreatorStoryboardRow } from '../types/ultron'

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

export interface LocalVideoInfo {
  ok: boolean
  filename: string
  path: string
  duration: number | null
  width: number | null
  height: number | null
  resolution: string | null
  fps: number | null
  codec: string | null
  audio_codec: string | null
  size_bytes: number
}

export interface LocalTrimResult {
  ok: boolean
  method: 'copy' | 'reencode'
  start: number
  end: number
  duration: number
  filename: string
  output_path: string
  download_url: string
}

export interface LocalCaptionCue {
  start: number
  end: number
  text: string
}

export interface LocalCaptionsResult {
  ok: boolean
  cues_count: number | null
  filename: string
  output_path: string
  download_url: string
}

export interface LocalRemoveSilenceOptions {
  noise?: string
  minSilence?: number
  pad?: number
}

export interface LocalRemoveSilenceResult {
  ok: boolean
  noise: string
  min_silence: number
  pad: number
  original_duration: number
  output_duration: number
  removed_seconds: number
  silence_regions_found: number
  segments_kept: number
  filename: string
  output_path: string
  download_url: string
}

export interface LocalWhisperCaptionsResult {
  ok: boolean
  model: string
  language: string | null
  duration: number
  cues_count: number
  srt_text: string
  filename: string
  output_path: string
  download_url: string
}

export type LocalVideoInput = File | string

const BRIDGE_HEALTH_TIMEOUT_MS = 2500
const BRIDGE_INFO_TIMEOUT_MS = 60_000
const BRIDGE_RENDER_TIMEOUT_MS = 240_000
const BRIDGE_WHISPER_TIMEOUT_MS = 300_000

export function normalizeBridgeUrl(raw?: string): string {
  const cleaned = (raw ?? '').trim().replace(/\/+$/, '')
  if (!cleaned) return DEFAULT_LOCAL_BRIDGE_URL
  if (/^https?:\/\//i.test(cleaned)) return cleaned
  return `http://${cleaned}`
}

export function resolveBridgeDownloadUrl(rawBridgeUrl: string, downloadPath: string): string {
  if (/^https?:\/\//i.test(downloadPath)) return downloadPath
  const base = normalizeBridgeUrl(rawBridgeUrl)
  const suffix = downloadPath.startsWith('/') ? downloadPath : `/${downloadPath}`
  return `${base}${suffix}`
}

function parseTimeTokenToSeconds(token: string): number | null {
  const clean = token.trim().toLowerCase().replace(/sec(?:onds?)?$/i, '').replace(/s$/i, '').trim()
  if (!clean) return null
  if (clean.includes(':')) {
    const parts = clean.split(':').map((p) => Number.parseFloat(p.replace(',', '.')))
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null
    if (parts.length === 2) return parts[0] * 60 + parts[1]
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return null
  }
  const num = Number.parseFloat(clean.replace(',', '.'))
  return Number.isFinite(num) && num >= 0 ? num : null
}

/**
 * Converts a `05 CREATOR` storyboard array (e.g. `{ time: "0–3s", caption, voiceover }`)
 * into numeric caption cues for `POST /tools/ffmpeg/captions`.
 */
export function storyboardToCaptionCues(
  storyboard?: CreatorStoryboardRow[],
  fallbackDraft?: Pick<CreatorDraft, 'hook' | 'script'>,
): LocalCaptionCue[] {
  if (storyboard && storyboard.length > 0) {
    const cues: LocalCaptionCue[] = []
    let cursor = 0
    for (const row of storyboard) {
      const text = (row.caption || row.voiceover || '').replace(/\s+/g, ' ').trim()
      if (!text) continue

      const rangeParts = (row.time || '').split(/\s*[–—-]\s*|\s+to\s+/i)
      const parsedStart = rangeParts[0] ? parseTimeTokenToSeconds(rangeParts[0]) : null
      const parsedEnd = rangeParts[1] ? parseTimeTokenToSeconds(rangeParts[1]) : null

      const start = parsedStart !== null ? parsedStart : cursor
      const end =
        parsedEnd !== null && parsedEnd > start
          ? parsedEnd
          : Number((start + 3).toFixed(2))

      cues.push({
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        text,
      })
      cursor = end
    }
    if (cues.length > 0) return cues
  }

  // Fallback for older drafts without a storyboard table
  const seedText = [fallbackDraft?.hook, fallbackDraft?.script]
    .filter((s): s is string => Boolean(s && s.trim()))
    .join('\n')
  if (!seedText) return []

  const sentences = seedText
    .split(/[\n.!?।]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6)

  return sentences.map((text, idx) => ({
    start: idx * 3,
    end: idx * 3 + 3,
    text,
  }))
}

async function readBridgeError(resp: Response): Promise<string> {
  try {
    const raw = await resp.text()
    if (!raw) return `HTTP ${resp.status}`
    const parsed = JSON.parse(raw) as { detail?: unknown; error?: unknown }
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) return parsed.detail.trim()
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim()
    return raw.slice(0, 220)
  } catch {
    return `HTTP ${resp.status}`
  }
}

async function postBridgeForm<T>(
  rawUrl: string,
  endpoint: string,
  form: FormData,
  timeoutMs: number,
): Promise<T> {
  const url = normalizeBridgeUrl(rawUrl)
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const resp = await fetch(`${url}${endpoint}`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    })
    if (!resp.ok) {
      const detail = await readBridgeError(resp)
      throw new Error(detail)
    }
    return (await resp.json()) as T
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Local bridge timed out after ${Math.round(timeoutMs / 1000)}s.`)
    }
    if (err instanceof TypeError) {
      throw new Error(`Could not reach Local Bridge at ${url}. Start local_backend/start_bridge.bat and try again.`)
    }
    throw err instanceof Error ? err : new Error('Local FFmpeg request failed.')
  } finally {
    window.clearTimeout(timeoutId)
  }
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

function appendVideoInput(form: FormData, source: LocalVideoInput): void {
  if (typeof source === 'string') {
    const trimmed = source.trim()
    if (!trimmed) {
      throw new Error('Select a valid local video file or workspace path.')
    }
    form.append('path', trimmed)
    return
  }
  form.append('file', source)
}

export async function getVideoInfo(
  rawUrl: string,
  source: LocalVideoInput,
): Promise<LocalVideoInfo> {
  const form = new FormData()
  appendVideoInput(form, source)
  return postBridgeForm<LocalVideoInfo>(
    rawUrl,
    '/tools/ffmpeg/info',
    form,
    BRIDGE_INFO_TIMEOUT_MS,
  )
}

export async function trimVideo(
  rawUrl: string,
  source: LocalVideoInput,
  start: number,
  end: number,
): Promise<LocalTrimResult> {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    throw new Error('Enter a valid trim range (start >= 0 and end > start).')
  }
  const form = new FormData()
  appendVideoInput(form, source)
  form.append('start', String(start))
  form.append('end', String(end))
  const result = await postBridgeForm<LocalTrimResult>(
    rawUrl,
    '/tools/ffmpeg/trim',
    form,
    BRIDGE_RENDER_TIMEOUT_MS,
  )
  return {
    ...result,
    download_url: resolveBridgeDownloadUrl(rawUrl, result.download_url),
  }
}

export async function burnCaptions(
  rawUrl: string,
  source: LocalVideoInput,
  options: {
    cues?: LocalCaptionCue[]
    srtText?: string
    srtFile?: File
  },
): Promise<LocalCaptionsResult> {
  const form = new FormData()
  appendVideoInput(form, source)

  if (options.srtFile) {
    form.append('srt_file', options.srtFile)
  } else if (options.srtText && options.srtText.trim()) {
    form.append('srt_text', options.srtText.trim())
  } else if (options.cues && options.cues.length > 0) {
    const validCues = options.cues
      .map((c) => ({
        start: Number(c.start),
        end: Number(c.end),
        text: c.text.trim(),
      }))
      .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start && c.text)
    if (validCues.length === 0) {
      throw new Error('Add at least one valid caption cue (end > start with non-empty text).')
    }
    form.append('captions_json', JSON.stringify(validCues))
  } else {
    throw new Error('Provide caption cues or SRT text before burning captions.')
  }

  const result = await postBridgeForm<LocalCaptionsResult>(
    rawUrl,
    '/tools/ffmpeg/captions',
    form,
    BRIDGE_RENDER_TIMEOUT_MS,
  )
  return {
    ...result,
    download_url: resolveBridgeDownloadUrl(rawUrl, result.download_url),
  }
}

export async function removeSilence(
  rawUrl: string,
  source: LocalVideoInput,
  opts: LocalRemoveSilenceOptions = {},
): Promise<LocalRemoveSilenceResult> {
  const noise = (opts.noise ?? '-35dB').trim() || '-35dB'
  const minSilence = opts.minSilence ?? 0.5
  const pad = opts.pad ?? 0.1

  if (!/^-?\d+(?:\.\d+)?dB$/.test(noise)) {
    throw new Error("Noise threshold must be in decibels, e.g. '-35dB'.")
  }
  if (!Number.isFinite(minSilence) || minSilence <= 0) {
    throw new Error('Min silence duration must be greater than 0 seconds.')
  }
  if (!Number.isFinite(pad) || pad < 0) {
    throw new Error('Pad duration must be 0 or greater.')
  }

  const form = new FormData()
  appendVideoInput(form, source)
  form.append('noise', noise)
  form.append('min_silence', String(minSilence))
  form.append('pad', String(pad))

  const result = await postBridgeForm<LocalRemoveSilenceResult>(
    rawUrl,
    '/tools/ffmpeg/remove-silence',
    form,
    BRIDGE_RENDER_TIMEOUT_MS,
  )
  return {
    ...result,
    download_url: resolveBridgeDownloadUrl(rawUrl, result.download_url),
  }
}

export async function generateWhisperCaptions(
  rawUrl: string,
  source: LocalVideoInput,
  opts: { language?: string; modelSize?: string } = {},
): Promise<LocalWhisperCaptionsResult> {
  const form = new FormData()
  appendVideoInput(form, source)
  if (opts.language?.trim()) {
    form.append('language', opts.language.trim())
  }
  if (opts.modelSize?.trim()) {
    form.append('model_size', opts.modelSize.trim())
  }

  const result = await postBridgeForm<LocalWhisperCaptionsResult>(
    rawUrl,
    '/tools/whisper/captions',
    form,
    BRIDGE_WHISPER_TIMEOUT_MS,
  )
  return {
    ...result,
    download_url: resolveBridgeDownloadUrl(rawUrl, result.download_url),
  }
}

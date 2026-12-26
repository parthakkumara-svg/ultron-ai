export const VOICE_LOCK_BASE_URL = 'http://localhost:8765'
export const VOICE_LOCK_ENROLL_SAMPLES = 3
export const VOICE_LOCK_ENROLL_CLIP_MS = 2500
export const VOICE_LOCK_VERIFY_CLIP_MS = 2000
export const VOICE_LOCK_DEFAULT_THRESHOLD = 0.75

const TARGET_SAMPLE_RATE = 16000

export interface VoiceLockStatus {
  online: boolean
  enrolled: boolean
  threshold?: number
  modelLoaded?: boolean
}

export interface VoiceEnrollResult {
  ok: boolean
  samples: number
}

export interface VoiceVerifyResult {
  ok: boolean
  matched: boolean
  score: number
  threshold?: number
}

export interface VoiceLockLastMatch {
  matched: boolean
  score: number
  timestamp: number
}

/**
 * Downsamples Float32 PCM chunks to 16 kHz mono and encodes a standard 16-bit RIFF WAV Blob.
 */
export function encodeMonoWav16k(
  chunks: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate = TARGET_SAMPLE_RATE,
): Blob {
  let totalLength = 0
  for (const chunk of chunks) {
    totalLength += chunk.length
  }

  const merged = new Float32Array(totalLength)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }

  let samples = merged
  if (sourceSampleRate > 0 && sourceSampleRate !== targetSampleRate && merged.length > 0) {
    const ratio = sourceSampleRate / targetSampleRate
    const newLength = Math.max(1, Math.round(merged.length / ratio))
    const resampled = new Float32Array(newLength)
    for (let i = 0; i < newLength; i += 1) {
      const start = Math.floor(i * ratio)
      const end = Math.min(merged.length, Math.floor((i + 1) * ratio))
      if (end > start) {
        let sum = 0
        for (let j = start; j < end; j += 1) {
          sum += merged[j]
        }
        resampled[i] = sum / (end - start)
      } else {
        resampled[i] = merged[Math.min(start, merged.length - 1)]
      }
    }
    samples = resampled
  }

  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)

  const writeString = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(pos + i, str.charCodeAt(i))
    }
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // Mono
  view.setUint32(24, targetSampleRate, true)
  view.setUint32(28, targetSampleRate * 2, true) // Byte rate (SR * 1 * 16/8)
  view.setUint16(32, 2, true) // Block align
  view.setUint16(34, 16, true) // Bits per sample
  writeString(36, 'data')
  view.setUint32(40, samples.length * 2, true)

  let dataOffset = 44
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(dataOffset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true)
    dataOffset += 2
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

/**
 * Records a short mono audio clip from the microphone and encodes it as a 16 kHz WAV Blob.
 * Always releases microphone tracks and AudioContext cleanly.
 */
export async function recordWavClip(
  durationMs: number,
  options?: { signal?: AbortSignal },
): Promise<Blob> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone recording is not available in this browser.')
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  })

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop())
    throw new Error('Web Audio API is unavailable in this browser.')
  }

  const ctx = new AudioCtx()
  const source = ctx.createMediaStreamSource(stream)
  const processor = ctx.createScriptProcessor(4096, 1, 1)
  const silentGain = ctx.createGain()
  silentGain.gain.value = 0

  const chunks: Float32Array[] = []
  let cleaned = false

  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    try {
      processor.onaudioprocess = null
      processor.disconnect()
    } catch {
      // Ignore teardown errors
    }
    try {
      source.disconnect()
      silentGain.disconnect()
    } catch {
      // Ignore teardown errors
    }
    stream.getTracks().forEach((track) => {
      try {
        track.stop()
      } catch {
        // Ignore track stop errors
      }
    })
    void ctx.close().catch(() => {})
  }

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {})
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        options?.signal?.removeEventListener('abort', onAbort)
        resolve()
      }
      const onAbort = () => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        reject(new Error('Recording cancelled.'))
      }

      if (options?.signal?.aborted) {
        onAbort()
        return
      }

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0)
        chunks.push(new Float32Array(input))
      }

      source.connect(processor)
      processor.connect(silentGain)
      silentGain.connect(ctx.destination)

      const timer = window.setTimeout(done, durationMs)
      options?.signal?.addEventListener('abort', onAbort, { once: true })
    })

    if (chunks.length === 0) {
      throw new Error('No audio captured from microphone.')
    }

    return encodeMonoWav16k(chunks, ctx.sampleRate || 48000)
  } finally {
    cleanup()
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

async function readErrorDetail(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: string; error?: string }
    return data.detail || data.error || fallback
  } catch {
    return fallback
  }
}

export async function fetchVoiceLockStatus(timeoutMs = 1800): Promise<VoiceLockStatus> {
  try {
    const response = await fetchWithTimeout(
      `${VOICE_LOCK_BASE_URL}/status`,
      { method: 'GET' },
      timeoutMs,
    )
    if (!response.ok) {
      return { online: false, enrolled: false }
    }
    const data = (await response.json()) as {
      online?: boolean
      enrolled?: boolean
      threshold?: number
      model_loaded?: boolean
    }
    return {
      online: Boolean(data.online),
      enrolled: Boolean(data.enrolled),
      threshold: typeof data.threshold === 'number' ? data.threshold : undefined,
      modelLoaded: typeof data.model_loaded === 'boolean' ? data.model_loaded : undefined,
    }
  } catch {
    return { online: false, enrolled: false }
  }
}

export async function enrollOwnerVoice(wavBlobs: Blob[]): Promise<VoiceEnrollResult> {
  const form = new FormData()
  wavBlobs.forEach((blob, idx) => {
    form.append('files', blob, `sample_${idx + 1}.wav`)
  })

  const response = await fetchWithTimeout(
    `${VOICE_LOCK_BASE_URL}/enroll`,
    { method: 'POST', body: form },
    25000,
  )

  if (!response.ok) {
    const detail = await readErrorDetail(
      response,
      `Enrollment failed (HTTP ${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = (await response.json()) as { ok?: boolean; samples?: number }
  return {
    ok: Boolean(data.ok),
    samples: typeof data.samples === 'number' ? data.samples : wavBlobs.length,
  }
}

export async function verifySpeakerVoice(wavBlob: Blob): Promise<VoiceVerifyResult> {
  const form = new FormData()
  form.append('file', wavBlob, 'verify.wav')

  const response = await fetchWithTimeout(
    `${VOICE_LOCK_BASE_URL}/verify`,
    { method: 'POST', body: form },
    10000,
  )

  if (!response.ok) {
    const detail = await readErrorDetail(
      response,
      `Verification failed (HTTP ${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = (await response.json()) as {
    ok?: boolean
    matched?: boolean
    score?: number
    threshold?: number
  }
  return {
    ok: Boolean(data.ok),
    matched: Boolean(data.matched),
    score: typeof data.score === 'number' ? data.score : 0,
    threshold: typeof data.threshold === 'number' ? data.threshold : undefined,
  }
}

export async function resetOwnerVoice(): Promise<{ ok: boolean; enrolled: boolean }> {
  const response = await fetchWithTimeout(
    `${VOICE_LOCK_BASE_URL}/reset`,
    { method: 'DELETE' },
    4000,
  )

  if (!response.ok) {
    const detail = await readErrorDetail(
      response,
      `Could not reset voiceprint (HTTP ${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = (await response.json()) as { ok?: boolean; enrolled?: boolean }
  return {
    ok: Boolean(data.ok),
    enrolled: Boolean(data.enrolled),
  }
}

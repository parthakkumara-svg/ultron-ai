import { LANGUAGE_LABELS, TTS_LEAD_IN_MS, TTS_TIMEOUT_MS } from '../constants/defaults'
import type { AudioMeter, LanguageMode, UltronSettings } from '../types/ultron'
import { sanitizeForSpeech } from './actionParser'

export interface SpeakOptions {
  text: string
  settings: UltronSettings
  onFallbackNotice: (title: string, message: string) => void
}

export interface SpeakResult {
  provider: 'elevenlabs' | 'browser' | 'none'
  voiceName?: string
  fallbackReason?: string
}

type PlaybackAttemptResult = { ok: true } | { ok: false; reason: string }

interface BrowserSpeechResult {
  voiceName?: string
  errorReason?: string
}

const SILENT_BINS = 32
const AUDIO_READY_TIMEOUT_MS = 4000
const AUDIO_CTX_RESUME_TIMEOUT_MS = 400
const VOICES_LOAD_TIMEOUT_MS = 500

const HINGLISH_TTS_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [/\bkar\s+diya\b/gi, 'कर दिया'],
  [/\bho\s+gaya\b/gi, 'हो गया'],
  [/\bkar\s+do\b/gi, 'कर दो'],
  [/\bnahin\b/gi, 'नहीं'],
  [/\bnahi\b/gi, 'नहीं'],
  [/\bhaan\b/gi, 'हाँ'],
  [/\bhain\b/gi, 'हैं'],
  [/\bhoon\b/gi, 'हूँ'],
  [/\bhai\b/gi, 'है'],
  [/\bkya\b/gi, 'क्या'],
  [/\baaj\b/gi, 'आज'],
  [/\baur\b/gi, 'और'],
  [/\bmein\b/gi, 'में'],
  [/\bmera\b/gi, 'मेरा'],
  [/\bmeri\b/gi, 'मेरी'],
  [/\baapka\b/gi, 'आपका'],
  [/\baapki\b/gi, 'आपकी'],
  [/\btumhara\b/gi, 'तुम्हारा'],
  [/\bmujhe\b/gi, 'मुझे'],
  [/\bbatao\b/gi, 'बताओ'],
  [/\bchahiye\b/gi, 'चाहिए'],
  [/\bmatlab\b/gi, 'मतलब'],
  [/\babhi\b/gi, 'अभी'],
  [/\bkaise\b/gi, 'कैसे'],
  [/\bkyunki\b/gi, 'क्योंकि'],
  [/\bkyun\b/gi, 'क्यों'],
  [/\blekin\b/gi, 'लेकिन'],
  [/\bphir\b/gi, 'फिर'],
  [/\byeh\b/gi, 'यह'],
  [/\bwoh\b/gi, 'वह'],
]

/**
 * Smooths punctuation, script boundaries, and stutter-prone Romanized Hinglish tokens
 * so ElevenLabs eleven_multilingual_v2 produces steadier, stutter-free playback.
 */
export function smoothTextForTts(rawText: string, languageMode: LanguageMode): string {
  let text = rawText
    .replace(/\s*[|/]\s*/g, ', ')
    .replace(/\.{2,}/g, '.')
    .replace(/([!?।]){2,}/g, '$1')
    .replace(/[—–]+/g, ', ')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()

  if (languageMode === 'hinglish') {
    for (const [pattern, replacement] of HINGLISH_TTS_REPLACEMENTS) {
      text = text.replace(pattern, replacement)
    }
  }

  return text
    .replace(/([.!?।])\s*,+/g, '$1')
    .replace(/\s+([,.!?।])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function formatPlaybackError(err: unknown, fallback: string): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError') {
      return 'Browser blocked autoplay (NotAllowedError).'
    }
    if (err.name === 'NotSupportedError') {
      return 'Audio format not supported by this browser.'
    }
    if (err.name === 'AbortError') {
      return 'Audio playback was aborted.'
    }
    return `${err.name}: ${err.message || fallback}`.slice(0, 140)
  }
  if (err instanceof Error && err.message) {
    return err.message.slice(0, 140)
  }
  return fallback
}

function formatElevenLabsError(err: unknown): { status?: number; reason: string } {
  const status = (err as { status?: number })?.status
  const rawMessage = err instanceof Error ? err.message.trim() : ''
  const compactDetail =
    rawMessage && !/^HTTP \d+$/i.test(rawMessage) ? ` (${rawMessage.slice(0, 120)})` : ''

  if (status === 401) {
    return { status, reason: `HTTP 401: Invalid ElevenLabs API key${compactDetail}` }
  }
  if (status === 402) {
    return {
      status,
      reason: `HTTP 402: ElevenLabs quota exhausted or payment required${compactDetail}`,
    }
  }
  if (status === 403) {
    return { status, reason: `HTTP 403: ElevenLabs access denied${compactDetail}` }
  }
  if (status === 429) {
    return { status, reason: `HTTP 429: ElevenLabs rate limit or quota reached${compactDetail}` }
  }
  if (err instanceof DOMException && err.name === 'AbortError') {
    return { status, reason: `ElevenLabs request timed out after ${TTS_TIMEOUT_MS / 1000}s` }
  }
  if (typeof status === 'number' && status > 0) {
    return { status, reason: `HTTP ${status}: ElevenLabs error${compactDetail}` }
  }
  if (rawMessage) {
    return { status, reason: `ElevenLabs error: ${rawMessage.slice(0, 140)}` }
  }
  return { status, reason: 'ElevenLabs unavailable' }
}

class UltronSpeechEngine {
  private audioCtx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private freqBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(SILENT_BINS))
  private activeSource: AudioBufferSourceNode | null = null
  private activeGain: GainNode | null = null
  private activeAudioElement: HTMLAudioElement | null = null
  private activeObjectUrl: string | null = null
  private activeCancelPlayback: (() => void) | null = null
  private abortController: AbortController | null = null
  private leadInTimer: number | null = null
  private synthSafetyTimer: number | null = null
  private activePlaybackId = 0
  private synthSpeaking = false
  private synthStartedAt = 0
  private queue: Array<{ options: SpeakOptions; resolve: (result: SpeakResult) => void }> = []
  private isProcessingQueue = false
  public lastProvider: 'elevenlabs' | 'browser' | 'none' | '' = ''
  public lastError = ''

  public readonly meter: AudioMeter = {
    getLevel: () => {
      if (this.analyser && this.activeSource) {
        this.analyser.getByteFrequencyData(this.freqBuffer)
        let sum = 0
        for (let i = 0; i < this.freqBuffer.length; i += 1) {
          sum += this.freqBuffer[i]
        }
        return Math.min(1, sum / (this.freqBuffer.length * 165))
      }

      if (this.synthSpeaking) {
        const t = (performance.now() - this.synthStartedAt) / 1000
        return Math.min(
          1,
          Math.max(
            0.08,
            0.34 +
              0.24 * Math.sin(t * 9.3) +
              0.18 * Math.sin(t * 17.7 + 0.8) +
              0.11 * Math.cos(t * 5.2),
          ),
        )
      }

      return 0
    },
    getFrequencyData: (target: Uint8Array<ArrayBuffer>) => {
      if (this.analyser && this.activeSource) {
        this.analyser.getByteFrequencyData(target)
        return
      }

      if (this.synthSpeaking) {
        const t = (performance.now() - this.synthStartedAt) / 1000
        for (let i = 0; i < target.length; i += 1) {
          const norm = i / Math.max(1, target.length - 1)
          const envelope = Math.sin(norm * Math.PI)
          const wave =
            0.55 +
            0.28 * Math.sin(t * 10 + i * 0.45) +
            0.17 * Math.cos(t * 16 - i * 0.7)
          target[i] = Math.max(0, Math.min(255, Math.round(envelope * wave * 190)))
        }
        return
      }

      target.fill(0)
    },
  }

  private ensureAudioContext(): AudioContext | null {
    try {
      if (!this.audioCtx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!Ctx) return null
        this.audioCtx = new Ctx()
      }
      if (!this.analyser && this.audioCtx) {
        this.analyser = this.audioCtx.createAnalyser()
        this.analyser.fftSize = 256
        this.analyser.smoothingTimeConstant = 0.78
        this.freqBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
      }
      return this.audioCtx
    } catch {
      return null
    }
  }

  private async resumeAudioContextWithTimeout(ctx: AudioContext): Promise<void> {
    if (ctx.state !== 'suspended') return
    await new Promise<void>((resolve) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        resolve()
      }
      const timer = window.setTimeout(done, AUDIO_CTX_RESUME_TIMEOUT_MS)
      ctx.resume().then(done, done)
    })
  }

  public unlockAudio(): void {
    const ctx = this.ensureAudioContext()
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices()
      } catch {
        // Ignore browser voice warmup errors
      }
    }
  }

  public stop(): void {
    this.activePlaybackId += 1

    if (this.queue.length > 0) {
      const pending = this.queue.splice(0, this.queue.length)
      for (const item of pending) {
        item.resolve({ provider: 'none' })
      }
    }

    if (this.leadInTimer !== null) {
      window.clearTimeout(this.leadInTimer)
      this.leadInTimer = null
    }

    if (this.synthSafetyTimer !== null) {
      window.clearTimeout(this.synthSafetyTimer)
      this.synthSafetyTimer = null
    }

    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }

    const cancelActive = this.activeCancelPlayback
    this.activeCancelPlayback = null
    if (cancelActive) {
      try {
        cancelActive()
      } catch {
        // Ignore cancel hook issues
      }
    }

    if (this.activeSource) {
      try {
        this.activeSource.onended = null
        this.activeSource.stop()
        this.activeSource.disconnect()
      } catch {
        // Already stopped
      }
      this.activeSource = null
    }

    if (this.activeGain) {
      try {
        this.analyser?.disconnect(this.activeGain)
      } catch {
        // Ignore disconnect issues
      }
      try {
        this.activeGain.disconnect()
      } catch {
        // Ignore disconnect issues
      }
      this.activeGain = null
    }

    if (this.activeAudioElement) {
      try {
        this.activeAudioElement.onended = null
        this.activeAudioElement.onerror = null
        this.activeAudioElement.oncanplaythrough = null
        this.activeAudioElement.oncanplay = null
        this.activeAudioElement.pause()
        this.activeAudioElement.src = ''
      } catch {
        // Ignore teardown issues
      }
      this.activeAudioElement = null
    }

    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl)
      this.activeObjectUrl = null
    }

    this.synthSpeaking = false
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore cancel errors
      }
    }
  }

  private async fetchElevenLabsAudio(
    cleanText: string,
    apiKey: string,
    voiceId: string,
    signal: AbortSignal,
    languageMode: LanguageMode = 'hinglish',
  ): Promise<ArrayBuffer> {
    const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`
    const maxAttempts = 2
    const isIndicMode = languageMode === 'hinglish' || languageMode === 'hindi'

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (signal.aborted) {
        throw new DOMException('Request aborted', 'AbortError')
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        signal,
        body: JSON.stringify({
          text: cleanText,
          model_id: 'eleven_multilingual_v2',
          voice_settings: {
            stability: isIndicMode ? 0.62 : 0.56,
            similarity_boost: isIndicMode ? 0.82 : 0.8,
            style: isIndicMode ? 0.12 : 0.16,
            use_speaker_boost: true,
          },
        }),
      })

      if (!response.ok) {
        let detail = `HTTP ${response.status}`
        let rawText = ''
        try {
          rawText = await response.text()
          const errJson = JSON.parse(rawText) as {
            detail?: { message?: string; status?: string } | string
            message?: string
          }
          if (typeof errJson.detail === 'string') {
            detail = errJson.detail
          } else if (errJson.detail?.message) {
            detail = errJson.detail.message
          } else if (errJson.message) {
            detail = errJson.message
          }
        } catch {
          if (rawText.trim()) {
            detail = rawText.trim().slice(0, 140)
          }
        }
        const retryable =
          response.status === 429 ||
          response.status === 502 ||
          response.status === 503 ||
          response.status === 504
        if (retryable && attempt < maxAttempts && !signal.aborted) {
          console.warn(
            `[ULTRON TTS] ElevenLabs HTTP ${response.status} (${detail}) — retrying once in 350ms...`,
          )
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 350)
            signal.addEventListener(
              'abort',
              () => {
                window.clearTimeout(timer)
                resolve()
              },
              { once: true },
            )
          })
          continue
        }
        const err = new Error(detail) as Error & { status?: number }
        err.status = response.status
        throw err
      }

      const buffer = await response.arrayBuffer()
      if (!buffer || buffer.byteLength < 64) {
        if (attempt < maxAttempts && !signal.aborted) {
          console.warn('[ULTRON TTS] ElevenLabs returned empty audio — retrying once in 350ms...')
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 350)
            signal.addEventListener(
              'abort',
              () => {
                window.clearTimeout(timer)
                resolve()
              },
              { once: true },
            )
          })
          continue
        }
        throw new Error('ElevenLabs returned an empty audio buffer.')
      }
      return buffer
    }

    throw new Error('ElevenLabs unavailable after retry.')
  }

  private async playWithWebAudio(
    audioData: ArrayBuffer,
    playbackId: number,
  ): Promise<PlaybackAttemptResult> {
    const ctx = this.ensureAudioContext()
    if (!ctx || !this.analyser) {
      return { ok: false, reason: 'Web Audio API unavailable in this browser.' }
    }

    try {
      if (ctx.state === 'suspended') {
        await this.resumeAudioContextWithTimeout(ctx)
      }
      if (playbackId !== this.activePlaybackId) return { ok: true }

      if (ctx.state !== 'running') {
        const reason = `AudioContext stayed ${ctx.state} (browser autoplay policy).`
        console.warn('[ULTRON TTS] Web Audio skipped:', reason)
        return { ok: false, reason }
      }

      // Clone ArrayBuffer so decoding won't detach fallback data if needed
      const decoded = await ctx.decodeAudioData(audioData.slice(0))
      if (playbackId !== this.activePlaybackId) return { ok: true }

      if (ctx.state !== 'running') {
        const reason = `AudioContext became ${ctx.state} before playback.`
        console.warn('[ULTRON TTS] Web Audio aborted:', reason)
        return { ok: false, reason }
      }

      return await new Promise<PlaybackAttemptResult>((resolve) => {
        let settled = false
        const source = ctx.createBufferSource()
        const gain = ctx.createGain()
        source.buffer = decoded

        const cleanupAndResolve = (result: PlaybackAttemptResult) => {
          if (settled) return
          settled = true
          window.clearTimeout(safetyTimer)
          if (this.activeCancelPlayback === onCancel) {
            this.activeCancelPlayback = null
          }
          if (this.activeSource === source) {
            this.activeSource = null
          }
          if (this.activeGain === gain) {
            this.activeGain = null
          }
          try {
            source.onended = null
            source.disconnect()
          } catch {
            // Ignore disconnect issues
          }
          try {
            this.analyser?.disconnect(gain)
          } catch {
            // Ignore disconnect issues
          }
          try {
            gain.disconnect()
          } catch {
            // Ignore disconnect issues
          }
          resolve(result)
        }

        const onCancel = () => cleanupAndResolve({ ok: true })
        this.activeCancelPlayback = onCancel

        // 150ms lead-in delay prevents Bluetooth/browser hardware from clipping the opening word
        const startAt = ctx.currentTime + TTS_LEAD_IN_MS / 1000
        gain.gain.setValueAtTime(0.001, ctx.currentTime)
        gain.gain.linearRampToValueAtTime(1.0, startAt)

        source.connect(this.analyser!)
        this.analyser!.connect(gain)
        gain.connect(ctx.destination)

        this.activeSource = source
        this.activeGain = gain

        const maxDurationMs = Math.max(2500, Math.ceil(decoded.duration * 1000) + 1800)
        const safetyTimer = window.setTimeout(() => {
          cleanupAndResolve({ ok: true })
        }, maxDurationMs)

        source.onended = () => {
          cleanupAndResolve({ ok: true })
        }

        try {
          source.start(startAt)
        } catch (startErr) {
          const reason = formatPlaybackError(startErr, 'Web Audio start failed.')
          console.warn('[ULTRON TTS] Web Audio source.start failed:', startErr)
          cleanupAndResolve({ ok: false, reason })
        }
      })
    } catch (err) {
      const reason = formatPlaybackError(err, 'Web Audio decoding/playback failed.')
      console.warn('[ULTRON TTS] Web Audio playback failed:', err)
      return { ok: false, reason }
    }
  }

  private async playWithAudioElement(
    audioData: ArrayBuffer,
    playbackId: number,
  ): Promise<PlaybackAttemptResult> {
    if (typeof Audio === 'undefined') {
      return { ok: false, reason: 'HTMLAudioElement unavailable.' }
    }

    const blob = new Blob([audioData], { type: 'audio/mpeg' })
    const url = URL.createObjectURL(blob)
    this.activeObjectUrl = url

    const audio = new Audio()
    audio.preload = 'auto'
    audio.muted = false
    audio.volume = 1.0
    audio.src = url
    this.activeAudioElement = audio

    return await new Promise<PlaybackAttemptResult>((resolve) => {
      let settled = false
      let readinessTimer: number | null = null
      let playAttempted = false

      const finish = (result: PlaybackAttemptResult) => {
        if (settled) return
        settled = true
        if (readinessTimer !== null) {
          window.clearTimeout(readinessTimer)
          readinessTimer = null
        }
        if (this.leadInTimer !== null) {
          window.clearTimeout(this.leadInTimer)
          this.leadInTimer = null
        }
        window.clearTimeout(safetyTimer)
        if (this.activeCancelPlayback === onCancel) {
          this.activeCancelPlayback = null
        }
        audio.onended = null
        audio.onerror = null
        audio.oncanplaythrough = null
        audio.oncanplay = null
        if (this.activeAudioElement === audio) {
          this.activeAudioElement = null
        }
        if (this.activeObjectUrl === url) {
          URL.revokeObjectURL(url)
          this.activeObjectUrl = null
        }
        resolve(result)
      }

      const onCancel = () => finish({ ok: true })
      this.activeCancelPlayback = onCancel

      const safetyTimer = window.setTimeout(() => {
        finish(
          playAttempted
            ? { ok: true }
            : { ok: false, reason: 'Audio element timed out before playback started.' },
        )
      }, 60000)

      audio.onended = () => finish({ ok: true })
      audio.onerror = () => {
        if (playbackId !== this.activePlaybackId) {
          finish({ ok: true })
          return
        }
        const mediaErr = audio.error
        const reason = mediaErr?.message
          ? `Audio element error: ${mediaErr.message}`
          : `Audio element failed (code ${mediaErr?.code ?? 'unknown'}).`
        console.warn('[ULTRON TTS] Audio element error:', reason, mediaErr)
        finish({ ok: false, reason })
      }

      // Buffer before playing + 150ms silence lead-in
      const startPlayback = () => {
        if (settled || playAttempted) return
        if (readinessTimer !== null) {
          window.clearTimeout(readinessTimer)
          readinessTimer = null
        }
        if (playbackId !== this.activePlaybackId) {
          finish({ ok: true })
          return
        }
        playAttempted = true
        this.leadInTimer = window.setTimeout(() => {
          this.leadInTimer = null
          if (settled || playbackId !== this.activePlaybackId) {
            finish({ ok: true })
            return
          }
          audio.play().catch((err: unknown) => {
            if (playbackId !== this.activePlaybackId) {
              finish({ ok: true })
              return
            }
            const reason = formatPlaybackError(err, 'audio.play() was blocked by the browser.')
            console.warn('[ULTRON TTS] audio.play() rejected:', err)
            finish({ ok: false, reason })
          })
        }, TTS_LEAD_IN_MS)
      }

      if (audio.readyState >= 3) {
        startPlayback()
      } else {
        audio.oncanplaythrough = startPlayback
        audio.oncanplay = startPlayback
        // Guard against browsers that never emit canplaythrough on blob URLs
        readinessTimer = window.setTimeout(startPlayback, AUDIO_READY_TIMEOUT_MS)
        try {
          audio.load()
        } catch (loadErr) {
          const reason = formatPlaybackError(loadErr, 'audio.load() failed.')
          console.warn('[ULTRON TTS] audio.load() failed:', loadErr)
          finish({ ok: false, reason })
        }
      }
    })
  }

  private waitForVoices(): Promise<SpeechSynthesisVoice[]> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return Promise.resolve([])
    }
    const existing = window.speechSynthesis.getVoices()
    if (existing.length > 0) return Promise.resolve(existing)

    return new Promise((resolve) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        try {
          window.speechSynthesis.removeEventListener?.('voiceschanged', done)
        } catch {
          // Ignore environments without EventTarget methods
        }
        resolve(window.speechSynthesis.getVoices())
      }
      const timer = window.setTimeout(done, VOICES_LOAD_TIMEOUT_MS)
      try {
        window.speechSynthesis.addEventListener?.('voiceschanged', done)
      } catch {
        done()
      }
    })
  }

  private pickPreferredVoice(
    voices: SpeechSynthesisVoice[],
    langMode: LanguageMode,
  ): SpeechSynthesisVoice | null {
    if (!voices.length) return null

    const target = LANGUAGE_LABELS[langMode].speechLang.toLowerCase()
    const exact = voices.find((v) => v.lang.toLowerCase() === target)
    if (exact) return exact

    if (langMode === 'hindi') {
      const hi = voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
      if (hi) return hi
      const enIn = voices.find((v) => v.lang.toLowerCase() === 'en-in')
      if (enIn) return enIn
    } else {
      const enIn = voices.find((v) => v.lang.toLowerCase() === 'en-in')
      if (enIn) return enIn
      if (langMode === 'hinglish') {
        const hi = voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
        if (hi) return hi
      }
    }

    const enAny = voices.find((v) => v.lang.toLowerCase().startsWith('en'))
    return enAny || voices[0] || null
  }

  private async speakWithBrowserSynthesis(
    cleanText: string,
    langMode: LanguageMode,
    playbackId: number,
  ): Promise<BrowserSpeechResult> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      console.warn('[ULTRON TTS] window.speechSynthesis is not supported in this browser.')
      return { errorReason: 'Browser speech synthesis is unavailable.' }
    }

    const voices = await this.waitForVoices()
    if (playbackId !== this.activePlaybackId) return {}

    return await new Promise<BrowserSpeechResult>((resolve) => {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore
      }

      let finished = false
      let selectedVoiceName: string | undefined
      let errorReason: string | undefined

      const finish = () => {
        if (finished) return
        finished = true
        this.synthSpeaking = false
        if (this.activeCancelPlayback === onCancel) {
          this.activeCancelPlayback = null
        }
        if (this.leadInTimer !== null) {
          window.clearTimeout(this.leadInTimer)
          this.leadInTimer = null
        }
        if (this.synthSafetyTimer !== null) {
          window.clearTimeout(this.synthSafetyTimer)
          this.synthSafetyTimer = null
        }
        resolve({ voiceName: selectedVoiceName, errorReason })
      }

      const onCancel = () => finish()
      this.activeCancelPlayback = onCancel

      this.leadInTimer = window.setTimeout(() => {
        this.leadInTimer = null
        if (playbackId !== this.activePlaybackId) {
          finish()
          return
        }

        const utterance = new SpeechSynthesisUtterance(cleanText)
        const voice = this.pickPreferredVoice(voices, langMode)
        if (voice) {
          utterance.voice = voice
          utterance.lang = voice.lang
          selectedVoiceName = `${voice.name} (${voice.lang})`
        } else {
          utterance.lang = LANGUAGE_LABELS[langMode].speechLang
        }
        utterance.rate = langMode === 'hindi' ? 0.98 : 1.02
        utterance.pitch = 0.94
        utterance.volume = 1.0

        utterance.onstart = () => {
          this.synthSpeaking = true
          this.synthStartedAt = performance.now()
        }
        utterance.onend = finish
        utterance.onerror = (event) => {
          const code = event?.error
          if (code && code !== 'canceled' && code !== 'interrupted') {
            errorReason = `Browser TTS error: ${code}`
            console.warn('[ULTRON TTS] speechSynthesis error:', code, event)
          }
          finish()
        }

        // Hard safety timeout so app never stays stuck in SPEAKING...
        const estimatedMs = Math.max(8000, cleanText.length * 95 + 4000)
        this.synthSafetyTimer = window.setTimeout(() => {
          if (!finished) {
            console.warn('[ULTRON TTS] speechSynthesis safety timeout reached; resetting state.')
          }
          finish()
        }, estimatedMs)

        try {
          this.synthSpeaking = true
          this.synthStartedAt = performance.now()
          window.speechSynthesis.speak(utterance)
          // Chrome workaround: speechSynthesis queue can occasionally remain paused
          if (typeof window.speechSynthesis.resume === 'function') {
            window.speechSynthesis.resume()
          }
        } catch (err) {
          errorReason = formatPlaybackError(err, 'speechSynthesis.speak() threw an error.')
          console.warn('[ULTRON TTS] speechSynthesis.speak() failed:', err)
          finish()
        }
      }, TTS_LEAD_IN_MS)
    })
  }

  public speak(
    options: SpeakOptions,
    config?: { interrupt?: boolean },
  ): Promise<SpeakResult> {
    if (config?.interrupt) {
      this.stop()
    }

    return new Promise<SpeakResult>((resolve) => {
      this.queue.push({ options, resolve })
      void this.drainQueue()
    })
  }

  private async drainQueue(): Promise<void> {
    if (this.isProcessingQueue) return
    this.isProcessingQueue = true

    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()
        if (!next) continue
        const result = await this.runSpeak(next.options)
        next.resolve(result)
      }
    } finally {
      this.isProcessingQueue = false
      // Guard against items pushed right as the loop exited
      if (this.queue.length > 0) {
        void this.drainQueue()
      }
    }
  }

  private async runSpeak({ text, settings, onFallbackNotice }: SpeakOptions): Promise<SpeakResult> {
    const cleanText = smoothTextForTts(sanitizeForSpeech(text), settings.languageMode)
    if (!cleanText) return { provider: 'none' }

    // Advance playbackId so any stale async callbacks from an earlier clip are ignored
    this.activePlaybackId += 1
    const playbackId = this.activePlaybackId
    this.lastProvider = ''
    this.lastError = ''

    const apiKey = settings.elevenLabsApiKey.trim()
    const voiceId = settings.elevenLabsVoiceId.trim()

    const finishResult = (res: SpeakResult): SpeakResult => {
      if (playbackId === this.activePlaybackId) {
        this.lastProvider = res.provider
        this.lastError = res.fallbackReason ?? ''
      }
      return res
    }

    try {
      if (!apiKey || !voiceId) {
        const reason = 'Add your ElevenLabs API key and Voice ID in Settings for studio multilingual voice.'
        console.info('[ULTRON TTS] No ElevenLabs key/voice configured — using browser speechSynthesis.')
        onFallbackNotice('Browser Voice Active', reason)
        const synthRes = await this.speakWithBrowserSynthesis(
          cleanText,
          settings.languageMode,
          playbackId,
        )
        return finishResult({
          provider: synthRes.errorReason ? 'none' : 'browser',
          voiceName: synthRes.voiceName,
          fallbackReason: synthRes.errorReason || reason,
        })
      }

      const controller = new AbortController()
      this.abortController = controller
      const timeoutId = window.setTimeout(() => controller.abort(), TTS_TIMEOUT_MS)

      let audioData: ArrayBuffer
      try {
        audioData = await this.fetchElevenLabsAudio(
          cleanText,
          apiKey,
          voiceId,
          controller.signal,
          settings.languageMode,
        )
      } catch (err) {
        window.clearTimeout(timeoutId)
        if (this.abortController === controller) {
          this.abortController = null
        }
        if (playbackId !== this.activePlaybackId) return { provider: 'none' }

        const { status, reason } = formatElevenLabsError(err)
        console.warn('[ULTRON TTS] ElevenLabs failed, falling back to browser voice:', {
          status,
          reason,
          error: err,
        })
        onFallbackNotice('Voice Fallback Active', `${reason} — switched to browser voice.`)
        const synthRes = await this.speakWithBrowserSynthesis(
          cleanText,
          settings.languageMode,
          playbackId,
        )
        if (synthRes.errorReason) {
          onFallbackNotice('Voice Output Failed', `${reason}. ${synthRes.errorReason}`)
        }
        return finishResult({
          provider: synthRes.errorReason ? 'none' : 'browser',
          voiceName: synthRes.voiceName,
          fallbackReason: synthRes.errorReason ? `${reason}. ${synthRes.errorReason}` : reason,
        })
      }

      window.clearTimeout(timeoutId)
      if (this.abortController === controller) {
        this.abortController = null
      }
      if (playbackId !== this.activePlaybackId) return { provider: 'none' }

      const webAudioResult = await this.playWithWebAudio(audioData, playbackId)
      if (webAudioResult.ok) {
        return finishResult({
          provider: playbackId === this.activePlaybackId ? 'elevenlabs' : 'none',
          voiceName: voiceId,
        })
      }
      if (playbackId !== this.activePlaybackId) return { provider: 'none' }

      const audioElResult = await this.playWithAudioElement(audioData, playbackId)
      if (audioElResult.ok) {
        return finishResult({
          provider: playbackId === this.activePlaybackId ? 'elevenlabs' : 'none',
          voiceName: voiceId,
        })
      }
      if (playbackId !== this.activePlaybackId) return { provider: 'none' }

      const playbackReason =
        audioElResult.reason || webAudioResult.reason || 'Browser blocked audio playback.'
      console.warn(
        '[ULTRON TTS] ElevenLabs audio playback blocked/failed, falling back to browser voice:',
        {
          webAudioReason: webAudioResult.reason,
          audioElementReason: audioElResult.reason,
        },
      )
      onFallbackNotice(
        'Audio Playback Blocked',
        `${playbackReason} Switching to browser voice.`,
      )
      const synthRes = await this.speakWithBrowserSynthesis(
        cleanText,
        settings.languageMode,
        playbackId,
      )
      if (synthRes.errorReason) {
        onFallbackNotice('Voice Output Failed', `${playbackReason} ${synthRes.errorReason}`)
      }
      return finishResult({
        provider: synthRes.errorReason ? 'none' : 'browser',
        voiceName: synthRes.voiceName,
        fallbackReason: synthRes.errorReason
          ? `${playbackReason} ${synthRes.errorReason}`
          : playbackReason,
      })
    } catch (unexpectedErr) {
      const reason = formatPlaybackError(unexpectedErr, 'Unexpected voice playback error.')
      console.warn('[ULTRON TTS] Unexpected error in speak():', unexpectedErr)
      onFallbackNotice('Voice Output Error', reason)
      return finishResult({ provider: 'none', fallbackReason: reason })
    }
  }

  public playTimerChime(): void {
    try {
      const ctx = this.ensureAudioContext()
      if (!ctx) return
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {})
      }

      const notes = [587.33, 880, 1174.66]
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        const start = ctx.currentTime + idx * 0.16
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, start)
        gain.gain.setValueAtTime(0.001, start)
        gain.gain.exponentialRampToValueAtTime(0.22, start + 0.025)
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(start)
        osc.stop(start + 0.6)
      })
    } catch {
      // Ignore audio errors on muted devices
    }
  }
}

export const ttsEngine = new UltronSpeechEngine()

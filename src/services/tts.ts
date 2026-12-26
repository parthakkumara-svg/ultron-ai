import { LANGUAGE_LABELS, TTS_LEAD_IN_MS, TTS_TIMEOUT_MS } from '../constants/defaults'
import type { AudioMeter, LanguageMode, UltronSettings } from '../types/ultron'
import { sanitizeForSpeech } from './actionParser'

export interface SpeakOptions {
  text: string
  settings: UltronSettings
  onFallbackNotice: (title: string, message: string) => void
}

const SILENT_BINS = 32

class UltronSpeechEngine {
  private audioCtx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private freqBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(SILENT_BINS))
  private activeSource: AudioBufferSourceNode | null = null
  private activeAudioElement: HTMLAudioElement | null = null
  private activeObjectUrl: string | null = null
  private abortController: AbortController | null = null
  private leadInTimer: number | null = null
  private synthSafetyTimer: number | null = null
  private activePlaybackId = 0
  private synthSpeaking = false
  private synthStartedAt = 0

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

  public unlockAudio(): void {
    const ctx = this.ensureAudioContext()
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
  }

  public stop(): void {
    this.activePlaybackId += 1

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

    if (this.activeAudioElement) {
      try {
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
  ): Promise<ArrayBuffer> {
    const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`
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
          stability: 0.48,
          similarity_boost: 0.78,
          style: 0.25,
          use_speaker_boost: true,
        },
      }),
    })

    if (!response.ok) {
      let detail = `HTTP ${response.status}`
      try {
        const errJson = (await response.json()) as {
          detail?: { message?: string; status?: string } | string
        }
        if (typeof errJson.detail === 'string') {
          detail = errJson.detail
        } else if (errJson.detail?.message) {
          detail = errJson.detail.message
        }
      } catch {
        // Keep HTTP status fallback
      }
      const err = new Error(detail) as Error & { status?: number }
      err.status = response.status
      throw err
    }

    const buffer = await response.arrayBuffer()
    if (!buffer || buffer.byteLength < 64) {
      throw new Error('ElevenLabs returned an empty audio buffer.')
    }
    return buffer
  }

  private async playWithWebAudio(audioData: ArrayBuffer, playbackId: number): Promise<boolean> {
    const ctx = this.ensureAudioContext()
    if (!ctx || !this.analyser) return false

    try {
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }

      // Clone ArrayBuffer so decoding won't detach fallback data if needed
      const decoded = await ctx.decodeAudioData(audioData.slice(0))
      if (playbackId !== this.activePlaybackId) return true

      await new Promise<void>((resolve) => {
        const source = ctx.createBufferSource()
        const gain = ctx.createGain()
        source.buffer = decoded

        // 150ms lead-in delay prevents Bluetooth/browser hardware from clipping the opening word
        const startAt = ctx.currentTime + TTS_LEAD_IN_MS / 1000
        gain.gain.setValueAtTime(0.001, ctx.currentTime)
        gain.gain.linearRampToValueAtTime(1.0, startAt)

        source.connect(this.analyser!)
        this.analyser!.connect(gain)
        gain.connect(ctx.destination)

        this.activeSource = source

        const maxDurationMs = Math.max(2500, Math.ceil(decoded.duration * 1000) + 1800)
        const safetyTimer = window.setTimeout(() => {
          if (this.activeSource === source) {
            this.activeSource = null
          }
          resolve()
        }, maxDurationMs)

        source.onended = () => {
          window.clearTimeout(safetyTimer)
          if (this.activeSource === source) {
            this.activeSource = null
          }
          try {
            source.disconnect()
            gain.disconnect()
          } catch {
            // Ignore disconnect issues
          }
          resolve()
        }

        source.start(startAt)
      })

      return true
    } catch {
      return false
    }
  }

  private async playWithAudioElement(audioData: ArrayBuffer, playbackId: number): Promise<void> {
    const blob = new Blob([audioData], { type: 'audio/mpeg' })
    const url = URL.createObjectURL(blob)
    this.activeObjectUrl = url

    const audio = new Audio()
    audio.preload = 'auto'
    audio.src = url
    this.activeAudioElement = audio

    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        if (this.leadInTimer !== null) {
          window.clearTimeout(this.leadInTimer)
          this.leadInTimer = null
        }
        window.clearTimeout(safetyTimer)
        if (this.activeAudioElement === audio) {
          this.activeAudioElement = null
        }
        if (this.activeObjectUrl === url) {
          URL.revokeObjectURL(url)
          this.activeObjectUrl = null
        }
        resolve()
      }

      const safetyTimer = window.setTimeout(finish, 60000)
      audio.onended = finish
      audio.onerror = finish

      // Buffer before playing + 150ms silence lead-in
      const startPlayback = () => {
        if (playbackId !== this.activePlaybackId) {
          finish()
          return
        }
        this.leadInTimer = window.setTimeout(() => {
          if (playbackId !== this.activePlaybackId) {
            finish()
            return
          }
          void audio.play().catch(finish)
        }, TTS_LEAD_IN_MS)
      }

      if (audio.readyState >= 3) {
        startPlayback()
      } else {
        audio.oncanplaythrough = () => {
          audio.oncanplaythrough = null
          startPlayback()
        }
        audio.load()
      }
    })
  }

  private pickPreferredVoice(langMode: LanguageMode): SpeechSynthesisVoice | null {
    const voices = window.speechSynthesis.getVoices()
    if (!voices.length) return null

    const target = LANGUAGE_LABELS[langMode].speechLang.toLowerCase()
    const exact = voices.find((v) => v.lang.toLowerCase() === target)
    if (exact) return exact

    if (langMode === 'hindi') {
      const hi = voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
      if (hi) return hi
    }

    const enIn = voices.find((v) => v.lang.toLowerCase() === 'en-in')
    if (enIn) return enIn

    const enAny = voices.find((v) => v.lang.toLowerCase().startsWith('en'))
    return enAny || voices[0] || null
  }

  private speakWithBrowserSynthesis(
    cleanText: string,
    langMode: LanguageMode,
    playbackId: number,
  ): Promise<void> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve()
        return
      }

      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore
      }

      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        this.synthSpeaking = false
        if (this.leadInTimer !== null) {
          window.clearTimeout(this.leadInTimer)
          this.leadInTimer = null
        }
        if (this.synthSafetyTimer !== null) {
          window.clearTimeout(this.synthSafetyTimer)
          this.synthSafetyTimer = null
        }
        resolve()
      }

      this.leadInTimer = window.setTimeout(() => {
        if (playbackId !== this.activePlaybackId) {
          finish()
          return
        }

        const utterance = new SpeechSynthesisUtterance(cleanText)
        const voice = this.pickPreferredVoice(langMode)
        if (voice) {
          utterance.voice = voice
          utterance.lang = voice.lang
        } else {
          utterance.lang = LANGUAGE_LABELS[langMode].speechLang
        }
        utterance.rate = langMode === 'hindi' ? 0.98 : 1.02
        utterance.pitch = 0.94

        utterance.onstart = () => {
          this.synthSpeaking = true
          this.synthStartedAt = performance.now()
        }
        utterance.onend = finish
        utterance.onerror = finish

        // Hard safety timeout so app never stays stuck in SPEAKING...
        const estimatedMs = Math.max(8000, cleanText.length * 95 + 4000)
        this.synthSafetyTimer = window.setTimeout(finish, estimatedMs)

        try {
          this.synthSpeaking = true
          this.synthStartedAt = performance.now()
          window.speechSynthesis.speak(utterance)
        } catch {
          finish()
        }
      }, TTS_LEAD_IN_MS)
    })
  }

  public async speak({ text, settings, onFallbackNotice }: SpeakOptions): Promise<void> {
    this.stop()
    const cleanText = sanitizeForSpeech(text)
    if (!cleanText) return

    const playbackId = this.activePlaybackId
    const apiKey = settings.elevenLabsApiKey.trim()
    const voiceId = settings.elevenLabsVoiceId.trim()

    if (!apiKey || !voiceId) {
      onFallbackNotice(
        'Browser Voice Active',
        'Add your ElevenLabs API key and Voice ID in Settings for studio multilingual voice.',
      )
      await this.speakWithBrowserSynthesis(cleanText, settings.languageMode, playbackId)
      return
    }

    const controller = new AbortController()
    this.abortController = controller
    const timeoutId = window.setTimeout(() => controller.abort(), TTS_TIMEOUT_MS)

    try {
      const audioData = await this.fetchElevenLabsAudio(cleanText, apiKey, voiceId, controller.signal)
      window.clearTimeout(timeoutId)
      if (this.abortController === controller) {
        this.abortController = null
      }
      if (playbackId !== this.activePlaybackId) return

      const playedViaWebAudio = await this.playWithWebAudio(audioData, playbackId)
      if (!playedViaWebAudio && playbackId === this.activePlaybackId) {
        await this.playWithAudioElement(audioData, playbackId)
      }
    } catch (err) {
      window.clearTimeout(timeoutId)
      if (this.abortController === controller) {
        this.abortController = null
      }
      if (playbackId !== this.activePlaybackId) return

      const status = (err as { status?: number })?.status
      let reason = 'ElevenLabs unavailable — switched to browser voice.'
      if (status === 401 || status === 403) {
        reason = 'ElevenLabs key invalid or unauthorized — switched to browser voice.'
      } else if (status === 429) {
        reason = 'ElevenLabs quota limit reached — switched to browser voice.'
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        reason = 'ElevenLabs timed out — switched to browser voice.'
      } else if (err instanceof Error && err.message) {
        reason = `ElevenLabs fallback: ${err.message.slice(0, 90)}`
      }

      onFallbackNotice('Voice Fallback Active', reason)
      await this.speakWithBrowserSynthesis(cleanText, settings.languageMode, playbackId)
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

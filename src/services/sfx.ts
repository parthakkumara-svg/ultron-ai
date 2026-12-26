/**
 * Subtle futuristic sci-fi UI chimes synthesized via Web Audio API.
 * Zero external audio files required.
 */

class UltronSfxEngine {
  private ctx: AudioContext | null = null

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    try {
      if (!this.ctx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!Ctx) return null
        this.ctx = new Ctx()
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {})
      }
      return this.ctx
    } catch {
      return null
    }
  }

  public unlock(): void {
    this.ensureContext()
  }

  /**
   * Clean ascending two-tone synth ping when "Hey Ultron" wake word is detected.
   */
  public playWakeChime(): void {
    const ctx = this.ensureContext()
    if (!ctx) return

    const now = ctx.currentTime
    const notes = [
      { freq: 520, start: 0, dur: 0.14, gain: 0.065, type: 'sine' as OscillatorType },
      { freq: 780, start: 0.075, dur: 0.22, gain: 0.07, type: 'triangle' as OscillatorType },
    ]

    for (const n of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = n.type
      osc.frequency.setValueAtTime(n.freq, now + n.start)
      osc.frequency.exponentialRampToValueAtTime(n.freq * 1.06, now + n.start + n.dur)

      gain.gain.setValueAtTime(0.0001, now + n.start)
      gain.gain.linearRampToValueAtTime(n.gain, now + n.start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur)

      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + n.start)
      osc.stop(now + n.start + n.dur + 0.02)
    }
  }

  /**
   * Soft warm confirmation chime when an action executes (URL open, timer start, note saved).
   */
  public playConfirmChime(): void {
    const ctx = this.ensureContext()
    if (!ctx) return

    const now = ctx.currentTime
    const notes = [
      { freq: 440, start: 0, dur: 0.11, gain: 0.048, type: 'sine' as OscillatorType },
      { freq: 659.25, start: 0.06, dur: 0.18, gain: 0.055, type: 'sine' as OscillatorType },
    ]

    for (const n of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = n.type
      osc.frequency.setValueAtTime(n.freq, now + n.start)

      gain.gain.setValueAtTime(0.0001, now + n.start)
      gain.gain.linearRampToValueAtTime(n.gain, now + n.start + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur)

      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + n.start)
      osc.stop(now + n.start + n.dur + 0.02)
    }
  }
}

export const sfxEngine = new UltronSfxEngine()

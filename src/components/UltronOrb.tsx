import React, { useEffect, useRef } from 'react'
import { ttsEngine } from '../services/tts'
import type { AssistantState } from '../types/ultron'

interface UltronOrbProps {
  state: AssistantState
  onClick: () => void
}

export const UltronOrb: React.FC<UltronOrbProps> = ({ state, onClick }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapperRef = useRef<HTMLButtonElement | null>(null)
  const stateRef = useRef<AssistantState>(state)

  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const bins = new Uint8Array(new ArrayBuffer(64))
    let rafId = 0
    let smoothLevel = 0
    let phase = 0
    let lastTime = performance.now()

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now

      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = canvas.getBoundingClientRect()
      const size = Math.max(200, Math.round(rect.width))
      if (canvas.width !== Math.round(size * dpr) || canvas.height !== Math.round(size * dpr)) {
        canvas.width = Math.round(size * dpr)
        canvas.height = Math.round(size * dpr)
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, size, size)

      const cx = size / 2
      const cy = size / 2
      const baseR = size * 0.285
      const currentState = stateRef.current

      let targetLevel = 0
      if (currentState === 'SPEAKING') {
        targetLevel = ttsEngine.meter.getLevel()
        ttsEngine.meter.getFrequencyData(bins)
      } else if (currentState === 'LISTENING') {
        targetLevel = 0.28 + 0.14 * Math.sin(now * 0.008)
      } else if (currentState === 'THINKING') {
        targetLevel = 0.22 + 0.08 * Math.cos(now * 0.011)
      } else {
        targetLevel = 0.05 + 0.03 * Math.sin(now * 0.002)
      }

      smoothLevel += (targetLevel - smoothLevel) * (currentState === 'SPEAKING' ? 0.34 : 0.12)
      const speed =
        currentState === 'THINKING'
          ? 3.8
          : currentState === 'SPEAKING'
            ? 2.2 + smoothLevel * 2.4
            : currentState === 'LISTENING'
              ? 1.5
              : 0.45
      phase += dt * speed

      // Soft crimson halo behind the orb
      const glowRadius = baseR * (1.72 + smoothLevel * 0.55)
      const halo = ctx.createRadialGradient(cx, cy, baseR * 0.15, cx, cy, glowRadius)
      halo.addColorStop(
        0,
        `rgba(255, 36, 62, ${currentState === 'LISTENING' ? 0.48 : 0.34 + smoothLevel * 0.35})`,
      )
      halo.addColorStop(
        0.42,
        `rgba(220, 14, 38, ${0.14 + smoothLevel * 0.2})`,
      )
      halo.addColorStop(1, 'rgba(5, 1, 1, 0)')
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2)
      ctx.fill()

      // Outer segmented HUD ring
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(phase * 0.42)
      const outerR = baseR * (1.36 + smoothLevel * 0.16)
      ctx.strokeStyle =
        currentState === 'LISTENING'
          ? 'rgba(255, 72, 92, 0.7)'
          : 'rgba(255, 30, 56, 0.38)'
      ctx.lineWidth = currentState === 'LISTENING' ? 1.8 : 1.25
      const segments = 4
      for (let i = 0; i < segments; i += 1) {
        const start = (i * Math.PI * 2) / segments + 0.16
        const end = start + Math.PI / 2 - 0.32
        ctx.beginPath()
        ctx.arc(0, 0, outerR, start, end)
        ctx.stroke()
      }
      ctx.restore()

      // Audio-reactive radial spectrum bars (crisp minimalist ring)
      const barCount = 72
      const ringR = baseR * (1.1 + smoothLevel * 0.08)
      ctx.save()
      ctx.translate(cx, cy)
      for (let i = 0; i < barCount; i += 1) {
        const angle = (i / barCount) * Math.PI * 2 + (currentState === 'THINKING' ? phase * 0.9 : 0)
        let amp = 0
        if (currentState === 'SPEAKING') {
          const binIdx = Math.floor((i % (barCount / 2)) * (bins.length / (barCount / 2)))
          amp = (bins[binIdx] / 255) * 0.95 + smoothLevel * 0.25
        } else if (currentState === 'LISTENING') {
          amp = 0.24 + 0.26 * Math.abs(Math.sin(phase * 2.2 + i * 0.35))
        } else if (currentState === 'THINKING') {
          amp = 0.15 + 0.35 * Math.pow(Math.max(0, Math.sin(phase * 2.4 - i * 0.28)), 2)
        } else {
          amp = 0.06 + 0.05 * Math.sin(phase * 1.4 + i * 0.4)
        }

        const len = 3 + amp * (currentState === 'SPEAKING' ? 28 : currentState === 'LISTENING' ? 17 : 13)
        const x1 = Math.cos(angle) * ringR
        const y1 = Math.sin(angle) * ringR
        const x2 = Math.cos(angle) * (ringR + len)
        const y2 = Math.sin(angle) * (ringR + len)

        ctx.strokeStyle =
          currentState === 'IDLE'
            ? `rgba(255, 36, 62, ${0.28 + amp * 0.4})`
            : `rgba(255, ${currentState === 'LISTENING' ? 88 : 52}, ${currentState === 'SPEAKING' ? 98 : 74}, ${0.42 + amp * 0.56})`
        ctx.lineWidth = currentState === 'SPEAKING' ? 2 : 1.5
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
      }
      ctx.restore()

      // Inner spinning dashed orbit ring
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(-phase * 0.95)
      ctx.setLineDash(currentState === 'THINKING' ? [14, 8, 6, 8] : [24, 12])
      ctx.strokeStyle =
        currentState === 'THINKING'
          ? 'rgba(255, 92, 110, 0.88)'
          : 'rgba(255, 42, 66, 0.62)'
      ctx.lineWidth = currentState === 'THINKING' ? 2.4 : 1.8
      ctx.beginPath()
      ctx.arc(0, 0, baseR * (0.93 + smoothLevel * 0.08), 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()

      // Glowing solid crimson ring
      ctx.save()
      ctx.strokeStyle =
        currentState === 'IDLE'
          ? 'rgba(255, 28, 56, 0.72)'
          : 'rgba(255, 68, 92, 0.95)'
      ctx.lineWidth = 2.2
      ctx.shadowColor = '#ff1a35'
      ctx.shadowBlur = currentState === 'IDLE' ? 16 : 28 + smoothLevel * 20
      ctx.beginPath()
      ctx.arc(cx, cy, baseR * (0.74 + smoothLevel * 0.1), 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()

      // Core plasma sphere
      const coreR = baseR * (0.48 + smoothLevel * 0.14)
      const coreGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coreR)
      if (currentState === 'LISTENING') {
        coreGrad.addColorStop(0, 'rgba(255, 210, 216, 0.98)')
        coreGrad.addColorStop(0.32, 'rgba(255, 58, 82, 0.92)')
        coreGrad.addColorStop(0.75, 'rgba(180, 10, 32, 0.72)')
        coreGrad.addColorStop(1, 'rgba(40, 2, 8, 0.15)')
      } else if (currentState === 'SPEAKING') {
        coreGrad.addColorStop(0, 'rgba(255, 196, 204, 0.96)')
        coreGrad.addColorStop(0.35, 'rgba(255, 34, 62, 0.9)')
        coreGrad.addColorStop(0.78, 'rgba(165, 8, 28, 0.68)')
        coreGrad.addColorStop(1, 'rgba(28, 2, 6, 0.12)')
      } else if (currentState === 'THINKING') {
        coreGrad.addColorStop(0, 'rgba(255, 168, 180, 0.92)')
        coreGrad.addColorStop(0.4, 'rgba(240, 24, 52, 0.85)')
        coreGrad.addColorStop(0.82, 'rgba(128, 6, 22, 0.6)')
        coreGrad.addColorStop(1, 'rgba(20, 2, 6, 0.08)')
      } else {
        coreGrad.addColorStop(0, 'rgba(255, 128, 144, 0.86)')
        coreGrad.addColorStop(0.42, 'rgba(218, 16, 42, 0.76)')
        coreGrad.addColorStop(0.82, 'rgba(105, 5, 18, 0.5)')
        coreGrad.addColorStop(1, 'rgba(15, 1, 4, 0.06)')
      }

      ctx.fillStyle = coreGrad
      ctx.beginPath()
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2)
      ctx.fill()

      // Subtle inner precision reticle crosshairs in THINKING/LISTENING
      if (currentState === 'THINKING' || currentState === 'LISTENING') {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(-phase * 0.55)
        ctx.strokeStyle = 'rgba(255, 220, 226, 0.35)'
        ctx.lineWidth = 1
        const rIn = coreR * 0.42
        const rOut = coreR * 0.72
        for (let i = 0; i < 4; i += 1) {
          const a = (i * Math.PI) / 2
          ctx.beginPath()
          ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn)
          ctx.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut)
          ctx.stroke()
        }
        ctx.restore()
      }

      // Apply subtle CSS scale feedback on wrapper for silky GPU acceleration during speaking
      if (wrapperRef.current && currentState === 'SPEAKING') {
        const s = 1 + smoothLevel * 0.075
        wrapperRef.current.style.transform = `scale(${s.toFixed(3)})`
      } else if (wrapperRef.current) {
        wrapperRef.current.style.transform = ''
      }

      rafId = window.requestAnimationFrame(render)
    }

    rafId = window.requestAnimationFrame(render)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  const ringClass =
    state === 'THINKING'
      ? 'animate-ultron-spin-fast'
      : state === 'LISTENING'
        ? 'animate-ultron-listen'
        : 'animate-ultron-breathe'

  const outerArcClass =
    state === 'THINKING' ? 'animate-ultron-spin-fast-rev' : 'animate-ultron-spin-slow-rev'

  return (
    <button
      ref={wrapperRef}
      type="button"
      id="ultron-orb-button"
      onClick={onClick}
      aria-label={state === 'IDLE' ? 'Activate ULTRON microphone' : 'Stop ULTRON'}
      className="group relative flex h-[280px] w-[280px] sm:h-[340px] sm:w-[340px] md:h-[372px] md:w-[372px] cursor-pointer items-center justify-center rounded-full bg-transparent transition-transform duration-300 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-crimson/60"
    >
      {/* Concentric CSS ambient rings */}
      <span
        className={`pointer-events-none absolute inset-0 rounded-full border border-crimson/20 transition-all duration-500 ${
          state === 'LISTENING'
            ? 'scale-105 border-crimson/50 shadow-[0_0_60px_rgba(255,26,53,0.3)]'
            : state === 'THINKING'
              ? 'scale-100 border-crimson/40'
              : 'group-hover:border-crimson/35'
        } ${ringClass}`}
      />
      <span
        className={`pointer-events-none absolute inset-5 rounded-full border border-dashed border-crimson/25 ${outerArcClass}`}
      />
      {state === 'THINKING' && (
        <>
          <span className="pointer-events-none absolute inset-10 rounded-full border border-crimson-bright/65 animate-ultron-ripple" />
          <span
            className="pointer-events-none absolute inset-10 rounded-full border border-crimson/50 animate-ultron-ripple"
            style={{ animationDelay: '0.7s' }}
          />
        </>
      )}
      {state === 'LISTENING' && (
        <span className="pointer-events-none absolute inset-6 rounded-full border border-crimson-bright/55 animate-ultron-ripple" />
      )}

      {/* High-precision audio-reactive Canvas core */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none h-full w-full drop-shadow-[0_0_40px_rgba(255,26,53,0.32)]"
      />
    </button>
  )
}

import React from 'react'
import { Pause, Play, RotateCcw, Timer, X } from 'lucide-react'
import { formatTimerDuration } from '../services/actionParser'
import type { ActiveTimer } from '../types/ultron'

interface TimerWidgetProps {
  timers: ActiveTimer[]
  onTogglePause: (id: string) => void
  onReset: (id: string) => void
  onDismiss: (id: string) => void
}

export const TimerWidget: React.FC<TimerWidgetProps> = ({
  timers,
  onTogglePause,
  onReset,
  onDismiss,
}) => {
  if (timers.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="fixed left-4 top-20 z-25 flex flex-col gap-2.5 sm:left-8"
    >
      {timers.map((timer) => {
        const progress =
          timer.totalSeconds > 0
            ? Math.max(0, Math.min(1, timer.remainingSeconds / timer.totalSeconds))
            : 0
        const circumference = 2 * Math.PI * 19
        const dashOffset = circumference * (1 - progress)

        return (
          <div
            key={timer.id}
            className={`glass-obsidian animate-ultron-toast flex min-w-[230px] items-center gap-3 rounded-2xl px-3.5 py-3 transition-all ${
              timer.completed
                ? 'border-crimson-bright/80 shadow-[0_0_28px_rgba(255,26,53,0.4)]'
                : 'border-crimson/25'
            }`}
          >
            {/* Circular SVG progress ring */}
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
              <svg className="h-12 w-12 -rotate-90" viewBox="0 0 46 46">
                <circle
                  cx="23"
                  cy="23"
                  r="19"
                  fill="none"
                  stroke="rgba(255,255,255,0.1)"
                  strokeWidth="2.8"
                />
                <circle
                  cx="23"
                  cy="23"
                  r="19"
                  fill="none"
                  stroke={timer.completed ? '#ff6c7d' : '#ff1a35'}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-[stroke-dashoffset] duration-700 linear"
                />
              </svg>
              <Timer
                className={`absolute h-4 w-4 ${
                  timer.completed ? 'animate-pulse text-crimson-core' : 'text-crimson-bright'
                }`}
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium text-white/70">{timer.label}</p>
              <p className="font-mono text-lg font-semibold tracking-wider text-white tabular-nums">
                {timer.completed ? 'DONE' : formatTimerDuration(timer.remainingSeconds)}
              </p>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1">
                {!timer.completed ? (
                  <button
                    type="button"
                    onClick={() => onTogglePause(timer.id)}
                    aria-label={timer.paused ? 'Resume timer' : 'Pause timer'}
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-white/10 bg-white/5 text-white/75 hover:border-crimson/50 hover:text-white"
                  >
                    {timer.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onReset(timer.id)}
                    aria-label="Restart timer"
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-crimson/40 bg-crimson/15 text-crimson-core hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDismiss(timer.id)}
                  aria-label="Dismiss timer"
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-white/10 bg-white/5 text-white/55 hover:border-crimson/45 hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

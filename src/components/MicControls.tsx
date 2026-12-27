import React from 'react'
import { AlertCircle, Mic, MicOff, Square, X } from 'lucide-react'
import type { WakeStatus } from '../hooks/useUltronEngine'
import type { VoiceLockLastMatch } from '../services/voiceLock'
import type { AgentRole, AssistantState } from '../types/ultron'

interface MicControlsProps {
  state: AssistantState
  followUpActive?: boolean
  activeAgent?: AgentRole | null
  liveTranscript: string
  retryStatus: string | null
  inlineError: string | null
  wakeStatus: WakeStatus
  hasGeminiKey: boolean
  voiceLockLastMatch?: VoiceLockLastMatch | null
  shortcuts?: React.ReactNode
  onToggleMic: () => void
  onDismissError: () => void
  onOpenSettings: () => void
}

const STATUS_LABEL: Record<AssistantState, string> = {
  IDLE: 'IDLE',
  LISTENING: 'LISTENING...',
  THINKING: 'THINKING...',
  SPEAKING: 'SPEAKING...',
}

const AGENT_BADGE_STYLE: Record<AgentRole, string> = {
  OPERATOR: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
  CREATOR: 'border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-200',
  RESEARCHER: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  GENERAL: 'border-crimson/45 bg-crimson/15 text-rose-200',
}

export const MicControls: React.FC<MicControlsProps> = ({
  state,
  followUpActive = false,
  activeAgent = null,
  liveTranscript,
  retryStatus,
  inlineError,
  wakeStatus,
  hasGeminiKey,
  voiceLockLastMatch,
  shortcuts,
  onToggleMic,
  onDismissError,
  onOpenSettings,
}) => {
  const isBusy = state === 'THINKING' || state === 'SPEAKING'
  const isListening = state === 'LISTENING'
  const isFollowUp = isListening && followUpActive
  const isRetrying = state === 'THINKING' && Boolean(retryStatus)

  return (
    <div className="relative z-10 flex w-full max-w-lg flex-col items-center px-4 text-center">
      {/* Crisp minimal status text directly beneath the orb */}
      <p
        id="ultron-status-label"
        className={`font-display text-xs sm:text-[13px] font-medium tracking-[0.44em] select-none transition-all duration-300 ${
          state === 'IDLE'
            ? 'text-white/55'
            : isRetrying
              ? 'animate-pulse text-amber-300 drop-shadow-[0_0_12px_rgba(251,191,36,0.65)]'
              : isFollowUp
                ? 'animate-pulse text-rose-200 drop-shadow-[0_0_16px_rgba(255,44,72,0.95)]'
                : state === 'LISTENING'
                  ? 'text-crimson-core drop-shadow-[0_0_14px_rgba(255,44,72,0.85)]'
                  : 'text-crimson-bright drop-shadow-[0_0_12px_rgba(255,26,53,0.75)]'
        }`}
      >
        {isRetrying ? 'RETRYING...' : isFollowUp ? 'FOLLOW-UP...' : STATUS_LABEL[state]}
      </p>

      {/* Active Multi-Agent Role badge during command processing/reply */}
      {activeAgent && (state === 'THINKING' || state === 'SPEAKING') && (
        <span
          id="ultron-active-agent-badge"
          className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[9px] font-semibold tracking-[0.18em] uppercase ${AGENT_BADGE_STYLE[activeAgent]}`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-current opacity-85" />
          AGENT: {activeAgent}
        </span>
      )}

      {/* Brief biometric voiceprint match score badge */}
      {voiceLockLastMatch && (
        <span
          className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] tracking-[0.14em] uppercase ${
            voiceLockLastMatch.matched
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
              : 'border-crimson/55 bg-crimson/18 text-rose-200'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              voiceLockLastMatch.matched ? 'bg-emerald-400' : 'bg-crimson-bright'
            }`}
          />
          {voiceLockLastMatch.matched
            ? `${Math.round(voiceLockLastMatch.score)}% match`
            : `Voice rejected (${Math.round(voiceLockLastMatch.score)}%)`}
        </span>
      )}

      {/* Compact Quick Shortcuts pill bar above the mic button */}
      {shortcuts && <div className="mt-5 w-full flex justify-center">{shortcuts}</div>}

      {/* Sleek mic toggle button below shortcuts */}
      <div className={`${shortcuts ? 'mt-4' : 'mt-6'} relative flex items-center justify-center`}>
        {isListening && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute h-14 w-14 sm:h-[60px] sm:w-[60px] rounded-full border animate-ping ${
              isFollowUp ? 'border-rose-300/75' : 'border-crimson-bright/60'
            }`}
          />
        )}
        <button
          type="button"
          id="ultron-mic-btn"
          onClick={onToggleMic}
          aria-label={
            isFollowUp
              ? 'Stop follow-up listening'
              : isListening
                ? 'Stop listening'
                : isBusy
                  ? 'Interrupt ULTRON'
                  : 'Start listening'
          }
          className={`group relative flex h-14 w-14 sm:h-[60px] sm:w-[60px] cursor-pointer items-center justify-center rounded-full border backdrop-blur-md transition-all duration-250 focus:outline-none focus-visible:ring-2 focus-visible:ring-crimson/70 ${
            isListening
              ? 'border-crimson-bright bg-crimson/28 text-white shadow-[0_0_32px_rgba(255,26,53,0.58),inset_0_0_14px_rgba(255,110,126,0.35)] scale-105'
              : isBusy
                ? 'border-crimson/60 bg-crimson/18 text-crimson-core shadow-[0_0_24px_rgba(255,26,53,0.38)] hover:bg-crimson/28'
                : 'border-white/15 bg-[#120406]/80 text-white/85 shadow-[0_10px_30px_rgba(0,0,0,0.65)] hover:border-crimson/60 hover:bg-crimson/15 hover:text-white hover:shadow-[0_0_24px_rgba(255,26,53,0.32)]'
          }`}
        >
          {isListening ? (
            <Mic className="h-6 w-6 animate-pulse" />
          ) : isBusy ? (
            <Square className="h-5 w-5 fill-current" />
          ) : (
            <Mic className="h-6 w-6 transition-transform duration-200 group-hover:scale-110" />
          )}
        </button>
      </div>

      {/* Subtle shortcut caption / live caption (non-blocking, single whisper line) */}
      <div className="mt-4 min-h-[22px] w-full">
        {isRetrying && retryStatus ? (
          <p className="mx-auto max-w-sm truncate font-mono text-[10px] tracking-[0.14em] text-amber-200/80 uppercase">
            {retryStatus}
          </p>
        ) : liveTranscript ? (
          <p className="mx-auto max-w-sm truncate font-sans text-xs sm:text-sm text-white/80">
            “{liveTranscript}”
          </p>
        ) : isFollowUp ? (
          <p className="font-mono text-[10px] tracking-[0.18em] text-rose-200/80 uppercase select-none">
            Listening for follow-up (7s) · Say “Stop” or “So jao”
          </p>
        ) : (
          <p className="font-mono text-[10px] tracking-[0.2em] text-white/32 uppercase select-none">
            {wakeStatus === 'armed'
              ? 'Say “Jaago” · Space · Ctrl+Shift+U'
              : 'Space · Ctrl+Shift+U'}
          </p>
        )}
      </div>

      {/* Compact setup nudge only when no Gemini key is configured */}
      {!hasGeminiKey && !inlineError && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-full border border-crimson/25 bg-crimson/10 px-3.5 py-1 font-sans text-[11px] text-crimson-core/90 transition-colors hover:border-crimson/55 hover:bg-crimson/20 hover:text-white"
        >
          <MicOff className="h-3 w-3 opacity-80" />
          <span>Add Gemini API key in Settings to activate AI</span>
        </button>
      )}

      {/* Friendly inline error notice (never traps app in THINKING/SPEAKING) */}
      {inlineError && (
        <div
          role="alert"
          className="mt-3 flex max-w-sm items-start gap-2.5 rounded-xl border border-crimson/40 bg-[#1a0508]/92 px-3.5 py-2.5 text-left text-xs text-rose-100 shadow-[0_10px_28px_rgba(0,0,0,0.65)] backdrop-blur-md"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-crimson-bright" />
          <p className="flex-1 leading-relaxed">{inlineError}</p>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss error"
            className="cursor-pointer rounded p-0.5 text-white/50 transition-colors hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}

import React, { useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Download,
  Gamepad2,
  Loader2,
  Play,
  Sparkles,
  X,
} from 'lucide-react'
import {
  downloadGameHtml,
  GAME_BUILDER_QUICK_IDEAS,
  runGameBuilderPipeline,
  type GameBuilderProgress,
} from '../services/gameBuilder'
import type { ChatMessage, GameBuilderBundle, UltronSettings } from '../types/ultron'

interface GameBuilderModalProps {
  open: boolean
  initialPrompt?: string
  settings: UltronSettings
  history: ChatMessage[]
  onClose: () => void
  onPlayGame: (htmlCode: string, title: string) => void
  onBundleCreated: (bundle: GameBuilderBundle) => void
}

const INITIAL_STAGES: GameBuilderProgress[] = [
  { stepIndex: 0, role: 'CREATOR', label: '05 CREATOR · Concept & core loop', status: 'pending' },
  { stepIndex: 1, role: 'BUILDER', label: '02 BUILDER · Single-file index.html', status: 'pending' },
  { stepIndex: 2, role: 'CRITIC', label: '10 CRITIC · Physics & QA audit', status: 'pending' },
  { stepIndex: 3, role: 'MARKETER', label: '07 MARKETER · CrazyGames metadata', status: 'pending' },
]

export const GameBuilderModal: React.FC<GameBuilderModalProps> = ({
  open,
  initialPrompt = '',
  settings,
  history,
  onClose,
  onPlayGame,
  onBundleCreated,
}) => {
  if (!open) return null
  return (
    <GameBuilderModalInner
      key={initialPrompt}
      initialPrompt={initialPrompt}
      settings={settings}
      history={history}
      onClose={onClose}
      onPlayGame={onPlayGame}
      onBundleCreated={onBundleCreated}
    />
  )
}

interface InnerProps {
  initialPrompt: string
  settings: UltronSettings
  history: ChatMessage[]
  onClose: () => void
  onPlayGame: (htmlCode: string, title: string) => void
  onBundleCreated: (bundle: GameBuilderBundle) => void
}

const GameBuilderModalInner: React.FC<InnerProps> = ({
  initialPrompt,
  settings,
  history,
  onClose,
  onPlayGame,
  onBundleCreated,
}) => {
  const [prompt, setPrompt] = useState(initialPrompt)
  const [includeCrazyGamesSdk, setIncludeCrazyGamesSdk] = useState(true)
  const [running, setRunning] = useState(false)
  const [stages, setStages] = useState<GameBuilderProgress[]>(INITIAL_STAGES)
  const [bundle, setBundle] = useState<GameBuilderBundle | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const handleClose = () => {
    abortRef.current?.abort()
    onClose()
  }

  const handleRun = async () => {
    const trimmed = prompt.trim()
    if (!trimmed) {
      setErrorMsg('Enter a game idea (or pick a quick template below).')
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setRunning(true)
    setErrorMsg(null)
    setBundle(null)
    setStages(INITIAL_STAGES.map((s) => ({ ...s })))

    try {
      const result = await runGameBuilderPipeline({
        prompt: trimmed,
        includeCrazyGamesSdk,
        settings,
        history,
        signal: controller.signal,
        onProgress: (update) => {
          setStages((prev) =>
            prev.map((item) => (item.stepIndex === update.stepIndex ? { ...item, ...update } : item)),
          )
        },
      })
      setBundle(result)
      onBundleCreated(result)
    } catch (err) {
      if (controller.signal.aborted) return
      setErrorMsg(err instanceof Error ? err.message : 'Game Builder pipeline failed.')
    } finally {
      if (!controller.signal.aborted) {
        setRunning(false)
      }
    }
  }

  const builderBrainId = settings.agentBrains?.BUILDER?.vaultEntryId
  const builderEntry = builderBrainId
    ? settings.apiKeyVault?.find((v) => v.id === builderBrainId)
    : undefined
  const activeBuilderModel =
    settings.agentBrains?.BUILDER?.model?.trim() ||
    builderEntry?.defaultModel?.trim() ||
    'Default (Gemini → Groq)'

  return (
    <div
      className="fixed inset-0 z-[72] flex items-center justify-center bg-black/78 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="game-builder-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose()
      }}
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-cyan-400/35 bg-[#080408]/98 shadow-[0_0_55px_rgba(34,211,238,0.14)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-crimson/18 via-[#0d0508] to-cyan-500/14 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Gamepad2 className="h-4 w-4 shrink-0 text-cyan-300" />
              <h2
                id="game-builder-modal-title"
                className="font-mono text-xs font-semibold tracking-[0.14em] text-white uppercase"
              >
                Game Builder Pipeline
              </h2>
              <span className="rounded-full border border-cyan-400/35 bg-cyan-500/12 px-2 py-0.5 font-mono text-[8.5px] font-semibold text-cyan-200">
                CrazyGames HTML5
              </span>
            </div>
            <p className="mt-1 font-mono text-[9.5px] text-white/50">
              05 CREATOR → 02 BUILDER ({activeBuilderModel}) → 10 CRITIC → 07 MARKETER
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Game Builder"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-white/65 transition-colors hover:border-crimson/55 hover:bg-crimson/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="ultron-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Prompt Input */}
          <div className="space-y-2">
            <label
              htmlFor="game-builder-prompt"
              className="block font-mono text-[9.5px] font-semibold tracking-[0.14em] text-white/65 uppercase"
            >
              Game Idea
            </label>
            <textarea
              id="game-builder-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={running}
              placeholder="e.g. Build a fast neon space dodger with laser walls, shield power-ups, and escalating waves..."
              className="w-full resize-none rounded-xl border border-white/15 bg-black/55 px-3.5 py-2.5 text-xs leading-relaxed text-white placeholder-white/32 outline-none focus:border-cyan-400/65 disabled:opacity-60"
            />
            <div className="flex flex-wrap gap-1.5">
              {GAME_BUILDER_QUICK_IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  disabled={running}
                  onClick={() => setPrompt(idea)}
                  className="cursor-pointer rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[10px] text-white/70 transition-colors hover:border-cyan-400/45 hover:bg-cyan-500/12 hover:text-white disabled:opacity-45"
                >
                  {idea}
                </button>
              ))}
            </div>
          </div>

          {/* CrazyGames SDK Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/45 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white/90">Include CrazyGames SDK v3</div>
              <p className="mt-0.5 text-[10.5px] text-white/50">
                Injects <code className="font-mono text-cyan-200/85">crazygames-sdk-v3.js</code> and safe <code className="font-mono text-white/70">gameplayStart</code>, <code className="font-mono text-white/70">gameplayStop</code>, <code className="font-mono text-white/70">requestAd</code> hooks.
              </p>
            </div>
            <button
              type="button"
              id="crazygames-sdk-toggle"
              role="switch"
              aria-checked={includeCrazyGamesSdk}
              disabled={running}
              onClick={() => setIncludeCrazyGamesSdk((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                includeCrazyGamesSdk
                  ? 'border-cyan-300/70 bg-cyan-500/40'
                  : 'border-white/20 bg-white/10'
              } disabled:opacity-50`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                  includeCrazyGamesSdk ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Launch Button */}
          <div className="flex items-center justify-end gap-2">
            {running && (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort()
                  setRunning(false)
                }}
                className="cursor-pointer rounded-lg border border-white/15 bg-white/[0.05] px-3 py-2 font-mono text-[10px] text-white/75 hover:border-red-400/50 hover:text-red-200"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              id="build-game-btn"
              onClick={() => void handleRun()}
              disabled={running || !prompt.trim()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-cyan-300/60 bg-gradient-to-r from-crimson/40 to-cyan-500/35 px-4 py-2 font-mono text-[11px] font-semibold text-white transition-all hover:border-cyan-200 hover:shadow-[0_0_20px_rgba(34,211,238,0.28)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-cyan-200" />
              )}
              <span>{running ? 'Running 4-Agent Pipeline...' : 'Build Playable Game'}</span>
            </button>
          </div>

          {/* Error Notice */}
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/12 px-3 py-2.5 text-[11.5px] text-red-100">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          {/* 4-Agent Pipeline Progress */}
          <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/45 p-3">
            {stages.map((st) => (
              <div
                key={st.role}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {st.status === 'running' ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-300" />
                  ) : st.status === 'done' ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : st.status === 'error' ? (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  ) : (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-white/25" />
                  )}
                  <span className="truncate font-mono text-[10px] text-white/85">{st.label}</span>
                </div>
                {st.modelUsed && (
                  <span className="shrink-0 truncate font-mono text-[8.5px] text-cyan-200/75">
                    {st.modelUsed}
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Instant Result Actions */}
          {bundle && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-emerald-400/35 bg-emerald-500/[0.09] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-semibold tracking-[0.08em] text-emerald-200 uppercase">
                  Ready · {bundle.storeMetadata.title}
                </div>
                <p className="mt-0.5 truncate text-[11px] text-emerald-50/75">
                  Saved to Memory drawer with Concept, Code, QA Audit &amp; Store Metadata.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onPlayGame(bundle.htmlCode, bundle.storeMetadata.title)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-cyan-300/60 bg-cyan-500/30 px-3 py-1.5 font-mono text-[10px] font-semibold text-white transition-colors hover:bg-cyan-500/45"
                >
                  <Play className="h-3 w-3 fill-current" />
                  <span>Play Game</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadGameHtml(bundle.htmlCode, 'index.html')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-3 py-1.5 font-mono text-[10px] font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/35 hover:text-white"
                >
                  <Download className="h-3 w-3" />
                  <span>Download index.html</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

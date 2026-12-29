import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Download,
  Gamepad2,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Wrench,
  X,
} from 'lucide-react'
import {
  buildPreviewSrcDoc,
  downloadGameHtml,
  repairGameWithBuilder,
  sanitizeGameHtml,
  validateGameScripts,
} from '../services/gameBuilder'
import type { UltronSettings } from '../types/ultron'

type RuntimePreviewErrorKind = 'error' | 'rejection' | 'console-error' | 'blank-canvas'

interface RuntimePreviewError {
  message: string
  line: number
  column?: number
  snippet?: string
  kind: RuntimePreviewErrorKind
}

interface GamePreviewModalProps {
  game: { title: string; htmlCode: string } | null
  settings?: UltronSettings
  onUpdateGameHtml?: (htmlCode: string) => void
  onClose: () => void
}

interface GamePreviewInnerProps {
  title: string
  htmlCode: string
  initialRepairedBy?: string | null
  settings?: UltronSettings
  onUpdateGameHtml?: (htmlCode: string, modelUsed?: string) => void
  onClose: () => void
}

const GamePreviewInner: React.FC<GamePreviewInnerProps> = ({
  title,
  htmlCode,
  initialRepairedBy = null,
  settings,
  onUpdateGameHtml,
  onClose,
}) => {
  const [reloadKey, setReloadKey] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const [forceRun, setForceRun] = useState(false)
  const [runtimeError, setRuntimeError] = useState<RuntimePreviewError | null>(null)
  const [dismissedRuntime, setDismissedRuntime] = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [repairError, setRepairError] = useState<string | null>(null)
  const repairedByModel = initialRepairedBy

  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const repairAbortRef = useRef<AbortController | null>(null)

  const sanitizedHtml = useMemo(() => sanitizeGameHtml(htmlCode), [htmlCode])
  const htmlLines = useMemo(() => sanitizedHtml.split('\n'), [sanitizedHtml])
  const validation = useMemo(() => validateGameScripts(sanitizedHtml), [sanitizedHtml])
  const previewSrcDoc = useMemo(() => buildPreviewSrcDoc(sanitizedHtml), [sanitizedHtml])

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return
      const data = event.data as {
        source?: unknown
        kind?: unknown
        message?: unknown
        lineno?: unknown
        colno?: unknown
      } | null
      if (!data || data.source !== 'ultron-game-preview') return

      const rawKind = data.kind
      const kind: RuntimePreviewErrorKind =
        rawKind === 'rejection'
          ? 'rejection'
          : rawKind === 'console-error'
            ? 'console-error'
            : rawKind === 'blank-canvas'
              ? 'blank-canvas'
              : 'error'

      const rawLine = typeof data.lineno === 'number' && data.lineno > 0 ? data.lineno : 0
      const rawCol = typeof data.colno === 'number' && data.colno > 0 ? data.colno : undefined
      const snippet =
        rawLine > 0 && rawLine <= htmlLines.length
          ? htmlLines[rawLine - 1]?.trim().slice(0, 160) || undefined
          : undefined
      const message =
        typeof data.message === 'string' && data.message.trim()
          ? data.message.trim()
          : 'Runtime script error'

      setRuntimeError((prev) => {
        // Real JS errors always take priority over blank-canvas warnings
        if (prev && prev.kind !== 'blank-canvas' && kind === 'blank-canvas') {
          return prev
        }
        return { kind, message, line: rawLine, column: rawCol, snippet }
      })
      setDismissedRuntime(false)
    }

    window.addEventListener('message', handleMessage)
    return () => {
      window.removeEventListener('message', handleMessage)
    }
  }, [htmlLines])

  useEffect(() => {
    return () => {
      repairAbortRef.current?.abort()
    }
  }, [])

  const activeError = useMemo(() => {
    if (!validation.valid && validation.errors[0]) {
      const first = validation.errors[0]
      return {
        label: 'Syntax Error',
        isWarning: false,
        message: first.message,
        line: first.line,
        column: first.column,
        snippet: first.snippet,
      }
    }
    if (runtimeError && !dismissedRuntime) {
      const label =
        runtimeError.kind === 'rejection'
          ? 'Unhandled Promise Error'
          : runtimeError.kind === 'console-error'
            ? 'Console Error'
            : runtimeError.kind === 'blank-canvas'
              ? 'Blank Canvas Warning'
              : 'Runtime Error'
      return {
        label,
        isWarning: runtimeError.kind === 'blank-canvas',
        message: runtimeError.message,
        line: runtimeError.line,
        column: runtimeError.column,
        snippet: runtimeError.snippet,
      }
    }
    return null
  }, [validation, runtimeError, dismissedRuntime])

  const handleRestart = useCallback(() => {
    setRuntimeError(null)
    setDismissedRuntime(false)
    setRepairError(null)
    setReloadKey((k) => k + 1)
  }, [])

  const handleFixWithBuilder = useCallback(async () => {
    if (!settings || !activeError || repairing) return
    repairAbortRef.current?.abort()
    const controller = new AbortController()
    repairAbortRef.current = controller

    setRepairing(true)
    setRepairError(null)
    try {
      const result = await repairGameWithBuilder({
        title,
        htmlCode: sanitizedHtml,
        errorMessage: activeError.message,
        line: activeError.line > 0 ? activeError.line : undefined,
        snippet: activeError.snippet,
        settings,
        signal: controller.signal,
      })
      setRuntimeError(null)
      setDismissedRuntime(false)
      setForceRun(false)
      onUpdateGameHtml?.(result.htmlCode, result.modelUsed)
      setReloadKey((k) => k + 1)
    } catch (err) {
      if (controller.signal.aborted) return
      setRepairError(err instanceof Error ? err.message : '02 BUILDER repair failed. Try again.')
    } finally {
      setRepairing(false)
    }
  }, [settings, activeError, repairing, title, sanitizedHtml, onUpdateGameHtml])

  const showBlockingSyntaxPanel = !validation.valid && !forceRun
  const canAutoRepair = Boolean(settings && onUpdateGameHtml && activeError)

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-2 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="game-preview-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`flex flex-col overflow-hidden rounded-2xl border border-cyan-400/40 bg-[#050307] shadow-[0_0_60px_rgba(34,211,238,0.18)] transition-[transform,opacity] duration-200 ease-out ${
          fullscreen ? 'h-[98dvh] w-[98vw]' : 'h-[86dvh] w-full max-w-5xl'
        }`}
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-gradient-to-r from-crimson/18 via-[#0d0508] to-cyan-500/15 px-3.5 py-2.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Gamepad2 className="h-4 w-4 shrink-0 text-cyan-300" />
            <h2
              id="game-preview-title"
              className="truncate font-mono text-xs font-semibold tracking-[0.12em] text-white uppercase"
            >
              {title || 'HTML5 Game Preview'}
            </h2>
            {activeError ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[8.5px] font-semibold ${
                  activeError.isWarning
                    ? 'border-amber-400/45 bg-amber-500/20 text-amber-100'
                    : 'border-rose-400/45 bg-rose-500/20 text-rose-100'
                }`}
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                {activeError.label}
              </span>
            ) : (
              <span className="hidden rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[8.5px] font-semibold text-emerald-200 sm:inline-flex">
                Live Sandbox
              </span>
            )}
            {repairedByModel && (
              <span className="hidden rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 font-mono text-[8.5px] text-cyan-100 md:inline-flex">
                Repaired · {repairedByModel}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {canAutoRepair && (
              <button
                type="button"
                onClick={() => void handleFixWithBuilder()}
                disabled={repairing}
                title="Send code and error to 02 BUILDER to fix"
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-400/55 bg-amber-500/20 px-2.5 py-1.5 font-mono text-[10px] font-semibold text-amber-100 transition-colors hover:border-amber-300 hover:bg-amber-500/35 hover:text-white disabled:cursor-wait disabled:opacity-70"
              >
                {repairing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Wrench className="h-3 w-3" />
                )}
                <span className="hidden sm:inline">
                  {repairing ? 'Fixing...' : 'Fix with 02 BUILDER'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRestart}
              title="Restart game"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1.5 font-mono text-[10px] font-medium text-white/80 transition-colors hover:border-cyan-400/50 hover:bg-cyan-500/15 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">Restart</span>
            </button>

            <button
              type="button"
              onClick={() => downloadGameHtml(sanitizedHtml, 'index.html')}
              title="Download sanitized index.html for CrazyGames"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/18 px-2.5 py-1.5 font-mono text-[10px] font-semibold text-emerald-100 transition-colors hover:border-emerald-300 hover:bg-emerald-500/30 hover:text-white"
            >
              <Download className="h-3 w-3" />
              <span>Download index.html</span>
            </button>

            <button
              type="button"
              onClick={() => setFullscreen((prev) => !prev)}
              aria-label={fullscreen ? 'Exit expanded view' : 'Expand preview'}
              title={fullscreen ? 'Restore size' : 'Expand preview'}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-white/65 transition-colors hover:border-cyan-400/45 hover:text-white"
            >
              {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close game preview"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-white/65 transition-colors hover:border-crimson/55 hover:bg-crimson/20 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Playable Sandboxed Iframe or Clear Pre-Flight Error Panel */}
        <div className="relative min-h-0 flex-1 bg-black">
          {showBlockingSyntaxPanel && activeError ? (
            <div className="flex h-full w-full items-center justify-center overflow-auto bg-[#070306] p-4 sm:p-6">
              <div className="w-full max-w-2xl rounded-xl border border-rose-500/45 bg-[#12060a]/95 p-5 shadow-[0_0_40px_rgba(244,63,94,0.18)]">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rose-400/40 bg-rose-500/20 text-rose-300">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-mono text-xs font-semibold tracking-[0.12em] text-rose-200 uppercase">
                      {activeError.label} Detected Before Launch
                    </h3>
                    <p className="mt-1 font-mono text-xs leading-relaxed text-white/90">
                      {activeError.message}
                    </p>
                    <p className="mt-1 font-mono text-[10.5px] text-rose-200/80">
                      about:srcdoc
                      {activeError.line > 0 ? `:${activeError.line}` : ''}
                      {activeError.column ? `:${activeError.column}` : ''}
                      {validation.errors.length > 1
                        ? ` · ${validation.errors.length} script errors found`
                        : ''}
                    </p>
                  </div>
                </div>

                {activeError.snippet && (
                  <pre className="ultron-scroll mt-3 overflow-x-auto rounded-lg border border-rose-400/25 bg-black/70 px-3 py-2 font-mono text-[11px] text-rose-100/90">
                    <code>
                      {activeError.line > 0 ? `${activeError.line} | ` : ''}
                      {activeError.snippet}
                    </code>
                  </pre>
                )}

                {repairError && (
                  <div className="mt-3 rounded-lg border border-amber-400/35 bg-amber-500/12 px-3 py-2 font-mono text-[10.5px] text-amber-100">
                    Repair failed: {repairError}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {canAutoRepair && (
                    <button
                      type="button"
                      onClick={() => void handleFixWithBuilder()}
                      disabled={repairing}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-cyan-300/60 bg-cyan-500/25 px-3.5 py-2 font-mono text-[11px] font-semibold text-cyan-50 transition-colors hover:border-cyan-200 hover:bg-cyan-500/40 disabled:cursor-wait disabled:opacity-70"
                    >
                      {repairing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wrench className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {repairing
                          ? 'Repairing with 02 BUILDER...'
                          : repairError
                            ? 'Retry Fix with 02 BUILDER'
                            : 'Fix with 02 BUILDER'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRuntimeError(null)
                      setDismissedRuntime(false)
                      setForceRun(true)
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-2 font-mono text-[11px] text-white/75 transition-colors hover:border-white/30 hover:text-white"
                  >
                    Run Anyway
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <iframe
                ref={iframeRef}
                key={reloadKey}
                title={title || 'Playable HTML5 Game'}
                srcDoc={previewSrcDoc}
                sandbox="allow-scripts allow-same-origin"
                className="h-full w-full border-0 bg-black"
              />

              {activeError && (
                <div
                  className={`pointer-events-auto absolute right-3 bottom-3 left-3 z-20 mx-auto max-w-3xl rounded-xl border p-3 backdrop-blur-md ${
                    activeError.isWarning
                      ? 'border-amber-400/55 bg-[#140e04]/95 shadow-[0_0_32px_rgba(245,158,11,0.25)]'
                      : 'border-rose-500/55 bg-[#140509]/95 shadow-[0_0_32px_rgba(244,63,94,0.28)]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <AlertTriangle
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          activeError.isWarning ? 'text-amber-300' : 'text-rose-400'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`font-mono text-[10px] font-semibold tracking-[0.1em] uppercase ${
                            activeError.isWarning ? 'text-amber-200' : 'text-rose-200'
                          }`}
                        >
                          {activeError.label}
                          {activeError.line > 0
                            ? ` · about:srcdoc:${activeError.line}${activeError.column ? `:${activeError.column}` : ''}`
                            : ''}
                        </div>
                        <p className="mt-0.5 break-words font-mono text-[11px] text-white/90">
                          {activeError.message}
                        </p>
                        {activeError.snippet && (
                          <code className="mt-1 block truncate rounded bg-black/60 px-2 py-1 font-mono text-[10px] text-rose-100/85">
                            {activeError.line > 0 ? `${activeError.line} | ` : ''}
                            {activeError.snippet}
                          </code>
                        )}
                        {repairError && (
                          <p className="mt-1 font-mono text-[10px] text-amber-200">
                            Repair failed: {repairError}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {canAutoRepair && (
                        <button
                          type="button"
                          onClick={() => void handleFixWithBuilder()}
                          disabled={repairing}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-cyan-300/60 bg-cyan-500/25 px-2.5 py-1 font-mono text-[10px] font-semibold text-cyan-50 transition-colors hover:border-cyan-200 hover:bg-cyan-500/40 disabled:cursor-wait disabled:opacity-70"
                        >
                          {repairing ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Wrench className="h-3 w-3" />
                          )}
                          <span>
                            {repairing ? 'Fixing...' : repairError ? 'Retry Fix' : 'Fix with 02 BUILDER'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleRestart}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/15 bg-white/[0.06] px-2 py-1 font-mono text-[10px] text-white/80 hover:border-white/30 hover:text-white"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={() => setDismissedRuntime(true)}
                        aria-label="Dismiss error overlay"
                        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-white/12 bg-white/[0.05] text-white/60 hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Compact Footer Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#080305] px-4 py-1.5 font-mono text-[9.5px] text-white/45">
          <span>Click inside the game canvas to focus keyboard controls · Touch/mouse supported</span>
          <span>Esc to close · Syntax, runtime &amp; canvas checked</span>
        </div>
      </div>
    </div>
  )
}

export const GamePreviewModal: React.FC<GamePreviewModalProps> = ({
  game,
  settings,
  onUpdateGameHtml,
  onClose,
}) => {
  const [repairedBadge, setRepairedBadge] = useState<{ html: string; model: string } | null>(null)
  if (!game) return null

  const activeBadge = repairedBadge && repairedBadge.html === game.htmlCode ? repairedBadge.model : null

  return (
    <GamePreviewInner
      key={`${game.title}::${game.htmlCode.length}::${game.htmlCode.slice(0, 64)}::${game.htmlCode.slice(-64)}`}
      title={game.title}
      htmlCode={game.htmlCode}
      initialRepairedBy={activeBadge}
      settings={settings}
      onUpdateGameHtml={
        onUpdateGameHtml
          ? (fixedHtml, modelUsed) => {
              if (modelUsed) setRepairedBadge({ html: fixedHtml, model: modelUsed })
              onUpdateGameHtml(fixedHtml)
            }
          : undefined
      }
      onClose={onClose}
    />
  )
}

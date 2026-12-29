import React, { useState } from 'react'
import { Download, Gamepad2, Maximize2, Minimize2, RotateCcw, X } from 'lucide-react'
import { downloadGameHtml } from '../services/gameBuilder'

interface GamePreviewModalProps {
  game: { title: string; htmlCode: string } | null
  onClose: () => void
}

export const GamePreviewModal: React.FC<GamePreviewModalProps> = ({ game, onClose }) => {
  const [reloadKey, setReloadKey] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)

  if (!game) return null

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
              {game.title || 'HTML5 Game Preview'}
            </h2>
            <span className="hidden rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[8.5px] font-semibold text-emerald-200 sm:inline-flex">
              Live Sandbox
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              title="Restart game"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1.5 font-mono text-[10px] font-medium text-white/80 transition-colors hover:border-cyan-400/50 hover:bg-cyan-500/15 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">Restart</span>
            </button>

            <button
              type="button"
              onClick={() => downloadGameHtml(game.htmlCode, 'index.html')}
              title="Download index.html for CrazyGames"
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

        {/* Playable Sandboxed Iframe */}
        <div className="relative min-h-0 flex-1 bg-black">
          <iframe
            key={reloadKey}
            title={game.title || 'Playable HTML5 Game'}
            srcDoc={game.htmlCode}
            sandbox="allow-scripts allow-same-origin"
            className="h-full w-full border-0 bg-black"
          />
        </div>

        {/* Compact Footer Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#080305] px-4 py-1.5 font-mono text-[9.5px] text-white/45">
          <span>Click inside the game canvas to focus keyboard controls · Touch/mouse supported</span>
          <span>Esc to close · Sandbox: allow-scripts allow-same-origin</span>
        </div>
      </div>
    </div>
  )
}

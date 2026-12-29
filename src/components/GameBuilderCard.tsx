import React, { useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  Download,
  Gamepad2,
  Megaphone,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { downloadGameHtml } from '../services/gameBuilder'
import type { GameBuilderBundle } from '../types/ultron'

interface GameBuilderCardProps {
  bundle: GameBuilderBundle
  copiedKey: string | null
  onCopyText: (text: string, key: string) => void
  onPlayGame: (htmlCode: string, title: string) => void
}

const SmallCopy: React.FC<{
  label?: string
  copyKey: string
  value: string
  copiedKey: string | null
  onCopy: (text: string, key: string) => void
}> = ({ label, copyKey, value, copiedKey, onCopy }) => {
  const isCopied = copiedKey === copyKey
  return (
    <button
      type="button"
      onClick={() => onCopy(value, copyKey)}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-white/12 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-white/65 transition-colors hover:border-cyan-400/45 hover:bg-cyan-500/15 hover:text-white"
    >
      {isCopied ? (
        <Check className="h-2.5 w-2.5 text-emerald-400" />
      ) : (
        <Copy className="h-2.5 w-2.5" />
      )}
      {label && <span>{isCopied ? 'Copied' : label}</span>}
    </button>
  )
}

export const GameBuilderCard: React.FC<GameBuilderCardProps> = ({
  bundle,
  copiedKey,
  onCopyText,
  onPlayGame,
}) => {
  const [showCode, setShowCode] = useState(false)
  const gameTitle = bundle.storeMetadata.title || bundle.concept.title || 'HTML5 Game'
  const sizeKb = Math.max(1, Math.round(bundle.htmlCode.length / 1024))

  return (
    <div className="mt-1 overflow-hidden rounded-xl border border-cyan-400/35 bg-[#06090f]/92 shadow-[0_0_28px_rgba(34,211,238,0.1)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-400/20 bg-gradient-to-r from-crimson/18 via-fuchsia-500/10 to-cyan-500/15 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Gamepad2 className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
            <span className="truncate font-mono text-[9.5px] font-semibold tracking-[0.14em] text-cyan-100 uppercase">
              Game Builder · {gameTitle}
            </span>
            {bundle.crazyGamesSdk && (
              <span className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-[1px] font-mono text-[8px] font-semibold text-emerald-200 uppercase">
                CrazyGames SDK v3
              </span>
            )}
          </div>
          <p className="mt-0.5 font-mono text-[8.5px] text-white/50">
            05 CREATOR → 02 BUILDER → 10 CRITIC → 07 MARKETER · index.html ({sizeKb} KB)
          </p>
        </div>

        {/* Primary Game Actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPlayGame(bundle.htmlCode, gameTitle)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-cyan-300/60 bg-cyan-500/25 px-2.5 py-1 font-mono text-[9.5px] font-semibold text-cyan-50 transition-colors hover:border-cyan-200 hover:bg-cyan-500/40"
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            <span>Play Game</span>
          </button>
          <button
            type="button"
            onClick={() => downloadGameHtml(bundle.htmlCode, 'index.html')}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-emerald-400/45 bg-emerald-500/18 px-2.5 py-1 font-mono text-[9.5px] font-semibold text-emerald-100 transition-colors hover:border-emerald-300 hover:bg-emerald-500/32 hover:text-white"
          >
            <Download className="h-2.5 w-2.5" />
            <span>Download index.html</span>
          </button>
        </div>
      </div>

      <div className="divide-y divide-white/[0.06]">
        {/* Stage 1: 05 CREATOR */}
        <div className="px-3 py-2.5">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-mono text-[8.5px] font-semibold tracking-[0.14em] text-fuchsia-300 uppercase">
              <Sparkles className="h-2.5 w-2.5" />
              05 Creator · Concept
            </span>
            {bundle.modelsUsed.creator && (
              <span className="font-mono text-[8px] text-white/35">{bundle.modelsUsed.creator}</span>
            )}
          </div>
          <p className="text-[11.5px] leading-relaxed text-white/88">{bundle.concept.coreLoop}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
            <span className="rounded border border-fuchsia-400/25 bg-fuchsia-500/10 px-1.5 py-0.5 text-fuchsia-100">
              {bundle.concept.genre}
            </span>
            <span className="rounded border border-white/12 bg-white/[0.04] px-1.5 py-0.5 text-white/75">
              Controls: {bundle.concept.controls}
            </span>
          </div>
          {bundle.concept.mechanics.length > 0 && (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[10.5px] text-white/70">
              {bundle.concept.mechanics.map((m, idx) => (
                <li key={idx}>{m}</li>
              ))}
            </ul>
          )}
        </div>

        {/* Stage 2: 02 BUILDER */}
        <div className="px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[8.5px] font-semibold tracking-[0.14em] text-cyan-300 uppercase">
                <Code2 className="h-2.5 w-2.5" />
                02 Builder · index.html ({sizeKb} KB)
              </span>
              {bundle.modelsUsed.builder && (
                <span className="rounded border border-cyan-400/25 bg-cyan-500/10 px-1.5 py-[1px] font-mono text-[8px] text-cyan-200/90">
                  {bundle.modelsUsed.builder}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowCode((p) => !p)}
                className="cursor-pointer rounded-md border border-white/12 bg-white/[0.04] px-2 py-0.5 font-mono text-[9px] text-white/70 transition-colors hover:border-cyan-400/45 hover:text-white"
              >
                {showCode ? 'Hide Code' : 'View Code'}
              </button>
              <SmallCopy
                label="Copy Code"
                copyKey="gb-html"
                value={bundle.htmlCode}
                copiedKey={copiedKey}
                onCopy={onCopyText}
              />
            </div>
          </div>

          {showCode && (
            <pre className="ultron-scroll mt-2 max-h-56 overflow-auto rounded-lg border border-cyan-400/20 bg-[#020508] p-2.5 font-mono text-[10px] leading-relaxed text-cyan-100/88">
              <code>{bundle.htmlCode}</code>
            </pre>
          )}
        </div>

        {/* Stage 3: 10 CRITIC */}
        {(bundle.qaReview || bundle.qaRawText) && (
          <div className="px-3 py-2.5">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[8.5px] font-semibold tracking-[0.14em] text-rose-300 uppercase">
                <ShieldCheck className="h-2.5 w-2.5" />
                10 Critic · CrazyGames QA
              </span>
              {bundle.qaReview && (
                <span className="rounded border border-rose-400/35 bg-rose-500/15 px-1.5 py-[1px] font-mono text-[8.5px] font-semibold text-rose-100">
                  {bundle.qaReview.score} · {bundle.qaReview.verdict}
                </span>
              )}
            </div>
            {bundle.qaReview ? (
              <div className="space-y-1.5 text-[10.5px]">
                {bundle.qaReview.issues.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4 text-amber-100/85">
                    {bundle.qaReview.issues.slice(0, 4).map((iss, i) => (
                      <li key={i}>{iss}</li>
                    ))}
                  </ul>
                )}
                {bundle.qaReview.fixes.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4 text-emerald-100/80">
                    {bundle.qaReview.fixes.slice(0, 4).map((fix, i) => (
                      <li key={i}>{fix}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="whitespace-pre-wrap text-[10.5px] leading-relaxed text-white/70">
                {bundle.qaRawText}
              </p>
            )}
          </div>
        )}

        {/* Stage 4: 07 MARKETER */}
        <div className="space-y-2 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-mono text-[8.5px] font-semibold tracking-[0.14em] text-orange-300 uppercase">
              <Megaphone className="h-2.5 w-2.5" />
              07 Marketer · Store Metadata
            </span>
            <SmallCopy
              label="Copy Metadata"
              copyKey="gb-meta"
              value={`Title: ${bundle.storeMetadata.title}\n\nDescription:\n${bundle.storeMetadata.description}\n\nHow to Play:\n${bundle.storeMetadata.howToPlay}\n\nThumbnail Prompt:\n${bundle.storeMetadata.thumbnailPrompt}\n\nTags: ${bundle.storeMetadata.tags.join(', ')}`}
              copiedKey={copiedKey}
              onCopy={onCopyText}
            />
          </div>

          <div className="space-y-1.5 text-[11px] leading-relaxed">
            <p className="text-white/88">
              <span className="font-mono text-[9px] text-orange-200/80 uppercase">Description: </span>
              {bundle.storeMetadata.description}
            </p>
            <p className="text-white/78">
              <span className="font-mono text-[9px] text-orange-200/80 uppercase">How to Play: </span>
              {bundle.storeMetadata.howToPlay}
            </p>
            <div className="flex items-start justify-between gap-2 rounded-lg border border-orange-400/20 bg-black/40 p-2">
              <p className="text-[10.5px] text-orange-100/85">
                <span className="font-mono text-[8.5px] text-orange-300 uppercase">Cover / Thumbnail Prompt: </span>
                {bundle.storeMetadata.thumbnailPrompt}
              </p>
              <SmallCopy
                copyKey="gb-thumb"
                value={bundle.storeMetadata.thumbnailPrompt}
                copiedKey={copiedKey}
                onCopy={onCopyText}
              />
            </div>
            {bundle.storeMetadata.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {bundle.storeMetadata.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded border border-white/12 bg-white/[0.04] px-1.5 py-[1px] font-mono text-[8.5px] text-white/65"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

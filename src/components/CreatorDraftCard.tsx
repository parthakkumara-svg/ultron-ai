import React, { useState } from 'react'
import { BookmarkCheck, BookmarkPlus, Check, Clapperboard, Copy, Film, Image as ImageIcon } from 'lucide-react'
import { formatCreatorDraftText } from '../services/creatorStudio'
import type { CreatorDraft } from '../types/ultron'

interface CreatorDraftCardProps {
  draft: CreatorDraft
  isSavedToNotes: boolean
  onSaveToNotes: (draft: CreatorDraft) => void
  onCopyText: (text: string, key: string) => void
  copiedKey: string | null
}

interface CopyChipProps {
  label?: string
  copyKey: string
  value: string
  copiedKey: string | null
  onCopy: (text: string, key: string) => void
}

const CopyButton: React.FC<CopyChipProps> = ({ label, copyKey, value, copiedKey, onCopy }) => {
  const isCopied = copiedKey === copyKey
  return (
    <button
      type="button"
      onClick={() => onCopy(value, copyKey)}
      aria-label={label ? `Copy ${label}` : 'Copy section'}
      title={isCopied ? 'Copied!' : label ? `Copy ${label}` : 'Copy'}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-white/55 transition-colors hover:border-fuchsia-400/45 hover:bg-fuchsia-500/15 hover:text-white"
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

export const CreatorDraftCard: React.FC<CreatorDraftCardProps> = ({
  draft,
  isSavedToNotes,
  onSaveToNotes,
  onCopyText,
  copiedKey,
}) => {
  const [expanded, setExpanded] = useState(true)
  const tagItems = draft.tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
  const fullDraftText = formatCreatorDraftText(draft)

  return (
    <div className="mt-1 overflow-hidden rounded-xl border border-fuchsia-400/28 bg-[#0c050a]/85 shadow-[0_0_24px_rgba(217,70,239,0.08)]">
      {/* Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-fuchsia-400/18 bg-fuchsia-500/[0.08] px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex cursor-pointer items-center gap-1.5 text-left"
        >
          <Clapperboard className="h-3.5 w-3.5 shrink-0 text-fuchsia-300" />
          <span className="font-mono text-[9px] font-semibold tracking-[0.16em] text-fuchsia-200 uppercase">
            YouTube Creator Draft
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSaveToNotes(draft)}
            aria-label={isSavedToNotes ? 'Saved to Notes' : 'Save draft to Notes'}
            title={isSavedToNotes ? 'Already in Notes tab' : 'Save to Notes tab'}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[9px] font-medium transition-colors ${
              isSavedToNotes
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                : 'border-crimson/35 bg-crimson/15 text-rose-100 hover:border-crimson-bright hover:bg-crimson/28'
            }`}
          >
            {isSavedToNotes ? (
              <BookmarkCheck className="h-2.5 w-2.5" />
            ) : (
              <BookmarkPlus className="h-2.5 w-2.5" />
            )}
            <span>{isSavedToNotes ? 'Saved' : 'Save to Notes'}</span>
          </button>

          <CopyButton
            label="All"
            copyKey="all"
            value={fullDraftText}
            copiedKey={copiedKey}
            onCopy={onCopyText}
          />
        </div>
      </div>

      {/* Title always visible */}
      <div className="border-b border-white/8 px-3 py-2.5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-fuchsia-300/80 uppercase">
            Title
          </span>
          <CopyButton
            copyKey="title"
            value={draft.title}
            copiedKey={copiedKey}
            onCopy={onCopyText}
          />
        </div>
        <p className="text-[12.5px] font-semibold leading-snug text-white">{draft.title}</p>
      </div>

      {expanded && (
        <div className="divide-y divide-white/[0.06]">
          {draft.hook && (
            <div className="px-3 py-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-amber-300/85 uppercase">
                  Hook · 0–3s
                </span>
                <CopyButton
                  copyKey="hook"
                  value={draft.hook}
                  copiedKey={copiedKey}
                  onCopy={onCopyText}
                />
              </div>
              <p className="whitespace-pre-wrap text-[11.5px] leading-relaxed text-amber-50/92">
                {draft.hook}
              </p>
            </div>
          )}

          {draft.script && (
            <div className="px-3 py-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-white/55 uppercase">
                  Script
                </span>
                <CopyButton
                  copyKey="script"
                  value={draft.script}
                  copiedKey={copiedKey}
                  onCopy={onCopyText}
                />
              </div>
              <p className="ultron-scroll max-h-44 overflow-y-auto whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-rose-50/92">
                {draft.script}
              </p>
            </div>
          )}

          {draft.description && (
            <div className="px-3 py-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-white/55 uppercase">
                  Description
                </span>
                <CopyButton
                  copyKey="description"
                  value={draft.description}
                  copiedKey={copiedKey}
                  onCopy={onCopyText}
                />
              </div>
              <p className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-white/80">
                {draft.description}
              </p>
            </div>
          )}

          {tagItems.length > 0 && (
            <div className="px-3 py-2">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-white/55 uppercase">
                  Tags ({tagItems.length})
                </span>
                <CopyButton
                  copyKey="tags"
                  value={draft.tags}
                  copiedKey={copiedKey}
                  onCopy={onCopyText}
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {tagItems.map((tag, idx) => (
                  <span
                    key={`${tag}-${idx}`}
                    className="rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9px] text-white/75"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {draft.thumbnailPrompt && (
            <div className="px-3 py-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-sky-300/85 uppercase">
                  <ImageIcon className="h-2.5 w-2.5" />
                  Thumbnail Prompt
                </span>
                <CopyButton
                  copyKey="thumbnail"
                  value={draft.thumbnailPrompt}
                  copiedKey={copiedKey}
                  onCopy={onCopyText}
                />
              </div>
              <p className="whitespace-pre-wrap break-words text-[10.5px] leading-relaxed text-white/72">
                {draft.thumbnailPrompt}
              </p>
            </div>
          )}

          {draft.veoPrompts.length > 0 && (
            <div className="px-3 py-2">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-emerald-300/85 uppercase">
                  <Film className="h-2.5 w-2.5" />
                  Video / Veo Prompts
                </span>
                <CopyButton
                  copyKey="veo-all"
                  value={draft.veoPrompts.map((p, i) => `Scene ${i + 1}: ${p}`).join('\n')}
                  copiedKey={copiedKey}
                  onCopy={onCopyText}
                />
              </div>
              <div className="space-y-1.5">
                {draft.veoPrompts.map((scene, idx) => (
                  <div
                    key={`scene-${idx}`}
                    className="flex items-start justify-between gap-2 rounded-lg border border-white/8 bg-black/40 px-2 py-1.5"
                  >
                    <p className="min-w-0 flex-1 text-[10.5px] leading-relaxed text-white/75">
                      <span className="mr-1 font-mono text-[9px] text-emerald-300/85">
                        S{idx + 1}:
                      </span>
                      {scene}
                    </p>
                    <CopyButton
                      copyKey={`veo-${idx}`}
                      value={scene}
                      copiedKey={copiedKey}
                      onCopy={onCopyText}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Scissors,
  Sparkles,
  Table2,
} from 'lucide-react'
import {
  buildPollinationsThumbnailUrl,
  buildThumbnailFilename,
  formatCreatorDraftText,
  formatStoryboardTableMarkdown,
  type ThumbnailAspect,
} from '../services/creatorStudio'
import type { CreatorDraft } from '../types/ultron'

interface CreatorDraftCardProps {
  draft: CreatorDraft
  isSavedToNotes: boolean
  onSaveToNotes: (draft: CreatorDraft) => void
  onOpenFfmpegEditor?: (draft: CreatorDraft) => void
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

const THUMBNAIL_TIMEOUT_MS = 25000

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
  onOpenFfmpegEditor,
  onCopyText,
  copiedKey,
}) => {
  const [expanded, setExpanded] = useState(true)
  const [aspect, setAspect] = useState<ThumbnailAspect>('16:9')
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null)
  const [thumbStatus, setThumbStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle')
  const [thumbError, setThumbError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)

  const tagItems = draft.tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
  const fullDraftText = formatCreatorDraftText(draft)

  // Guard against hung image fetches so the card never stays stuck on the shimmer forever
  useEffect(() => {
    if (thumbStatus !== 'loading' || !thumbnailUrl) return
    const timer = window.setTimeout(() => {
      setThumbStatus('error')
      setThumbError('Thumbnail took too long to load. Please retry or open directly.')
    }, THUMBNAIL_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [thumbStatus, thumbnailUrl])

  const triggerGenerateThumbnail = (nextAspect: ThumbnailAspect = aspect) => {
    if (!draft.thumbnailPrompt.trim()) return
    const nextUrl = buildPollinationsThumbnailUrl(draft.thumbnailPrompt, nextAspect)
    setAspect(nextAspect)
    setThumbError(null)
    setThumbStatus('loading')
    setThumbnailUrl(nextUrl)
  }

  const handleAspectSelect = (nextAspect: ThumbnailAspect) => {
    setAspect(nextAspect)
    if (thumbnailUrl) {
      triggerGenerateThumbnail(nextAspect)
    }
  }

  const handleDownload = async () => {
    if (!thumbnailUrl || downloading) return
    setDownloading(true)
    try {
      const resp = await fetch(thumbnailUrl, { mode: 'cors' })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const blob = await resp.blob()
      const objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = objectUrl
      anchor.download = buildThumbnailFilename(draft.title, aspect)
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch {
      // If CORS prevents direct blob download, open the generated image in a new tab gracefully
      const win = window.open(thumbnailUrl, '_blank')
      if (win) win.opener = null
    } finally {
      setDownloading(false)
    }
  }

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

        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenFfmpegEditor && (
            <button
              type="button"
              onClick={() => onOpenFfmpegEditor(draft)}
              title="Inspect, trim, and burn storyboard captions via Local FFmpeg Bridge"
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-amber-400/35 bg-amber-500/14 px-2 py-0.5 font-mono text-[9px] font-medium text-amber-100 transition-colors hover:border-amber-300/70 hover:bg-amber-500/25 hover:text-white"
            >
              <Scissors className="h-2.5 w-2.5" />
              <span>Send to Local FFmpeg</span>
            </button>
          )}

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
            <div className="px-3 py-2.5">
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

              {/* On-demand Pollinations.ai Auto-Thumbnail Preview Controls */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Thumbnail aspect ratio"
                  className="inline-flex items-center rounded-lg border border-white/10 bg-black/50 p-0.5"
                >
                  {(['16:9', '9:16'] as ThumbnailAspect[]).map((ratio) => {
                    const active = aspect === ratio
                    return (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => handleAspectSelect(ratio)}
                        aria-pressed={active}
                        title={ratio === '16:9' ? 'Standard YouTube (1280×720)' : 'Vertical Shorts (720×1280)'}
                        className={`cursor-pointer rounded-md px-2 py-0.5 font-mono text-[9px] font-medium transition-colors ${
                          active
                            ? 'bg-sky-500/25 text-sky-100 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.45)]'
                            : 'text-white/50 hover:text-white/85'
                        }`}
                      >
                        {ratio}
                      </button>
                    )
                  })}
                </div>

                {!thumbnailUrl && (
                  <button
                    type="button"
                    onClick={() => triggerGenerateThumbnail(aspect)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/16 px-2.5 py-1 font-mono text-[9.5px] font-medium text-sky-100 transition-all hover:border-sky-300/75 hover:bg-sky-500/28 hover:text-white"
                  >
                    <Sparkles className="h-3 w-3 text-sky-300" />
                    <span>Generate Thumbnail</span>
                  </button>
                )}
              </div>

              {thumbnailUrl && (
                <div className="mt-2.5 space-y-2">
                  <div
                    className={`relative overflow-hidden rounded-lg border border-white/12 bg-black/60 ${
                      aspect === '9:16' ? 'mx-auto aspect-[9/16] max-h-72 w-auto' : 'aspect-video w-full'
                    }`}
                  >
                    {thumbStatus === 'loading' && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-fuchsia-950/35 via-black/75 to-sky-950/35 animate-pulse">
                        <Loader2 className="h-5 w-5 animate-spin text-sky-300" />
                        <span className="font-mono text-[9.5px] tracking-[0.08em] text-white/65">
                          Generating {aspect} preview...
                        </span>
                      </div>
                    )}

                    {thumbStatus === 'error' && (
                      <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 px-3 py-4 text-center">
                        <AlertCircle className="h-4 w-4 text-crimson-core" />
                        <p className="text-[10.5px] leading-snug text-rose-100/85">
                          {thumbError || 'Could not load thumbnail preview.'}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => triggerGenerateThumbnail(aspect)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-crimson/45 bg-crimson/20 px-2.5 py-1 font-mono text-[9px] font-medium text-white transition-colors hover:bg-crimson/35"
                          >
                            <RefreshCw className="h-2.5 w-2.5" />
                            <span>Retry</span>
                          </button>
                          <a
                            href={thumbnailUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.06] px-2.5 py-1 font-mono text-[9px] text-white/80 transition-colors hover:border-sky-400/50 hover:text-white"
                          >
                            <ExternalLink className="h-2.5 w-2.5" />
                            <span>Open Image</span>
                          </a>
                        </div>
                      </div>
                    )}

                    <img
                      key={thumbnailUrl}
                      src={thumbnailUrl}
                      alt={`Thumbnail preview for ${draft.title}`}
                      onLoad={() => {
                        setThumbStatus('loaded')
                        setThumbError(null)
                      }}
                      onError={() => {
                        setThumbStatus('error')
                        setThumbError('Failed to fetch thumbnail from Pollinations.ai. Try again.')
                      }}
                      className={`h-full w-full object-cover transition-opacity duration-300 ${
                        thumbStatus === 'loaded' ? 'opacity-100' : 'pointer-events-none opacity-0'
                      } ${thumbStatus === 'error' ? 'hidden' : ''}`}
                    />
                  </div>

                  {thumbStatus !== 'error' && (
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => triggerGenerateThumbnail(aspect)}
                        disabled={thumbStatus === 'loading'}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/12 bg-white/[0.05] px-2 py-1 font-mono text-[9px] text-white/80 transition-colors hover:border-fuchsia-400/45 hover:bg-fuchsia-500/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <RefreshCw
                          className={`h-2.5 w-2.5 ${thumbStatus === 'loading' ? 'animate-spin' : ''}`}
                        />
                        <span>Regenerate</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDownload()}
                        disabled={thumbStatus !== 'loaded' || downloading}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-sky-400/35 bg-sky-500/14 px-2 py-1 font-mono text-[9px] text-sky-100 transition-colors hover:border-sky-300/65 hover:bg-sky-500/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {downloading ? (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        ) : (
                          <Download className="h-2.5 w-2.5" />
                        )}
                        <span>{downloading ? 'Saving...' : 'Download'}</span>
                      </button>

                      <a
                        href={thumbnailUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open full image in new tab"
                        className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-white/[0.05] px-2 py-1 font-mono text-[9px] text-white/75 transition-colors hover:border-white/30 hover:text-white"
                      >
                        <ExternalLink className="h-2.5 w-2.5" />
                        <span>Open</span>
                      </a>
                    </div>
                  )}
                </div>
              )}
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

          {draft.storyboard && draft.storyboard.length > 0 && (
            <div className="px-3 py-2.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-fuchsia-300/85 uppercase">
                  <Table2 className="h-2.5 w-2.5" />
                  Storyboard / Edit Plan ({draft.storyboard.length})
                </span>
                <CopyButton
                  label="Table"
                  copyKey="storyboard-table"
                  value={formatStoryboardTableMarkdown(draft.storyboard)}
                  copiedKey={copiedKey}
                  onCopy={onCopyText}
                />
              </div>
              <div className="ultron-scroll overflow-x-auto rounded-lg border border-fuchsia-400/20 bg-black/50">
                <table className="w-full min-w-[540px] border-collapse text-left text-[10px] leading-snug">
                  <thead>
                    <tr className="border-b border-fuchsia-400/18 bg-fuchsia-500/[0.08] font-mono text-[8px] tracking-[0.1em] text-fuchsia-200/85 uppercase">
                      <th className="whitespace-nowrap px-2 py-1.5 font-semibold">Time</th>
                      <th className="px-2 py-1.5 font-semibold">Voiceover</th>
                      <th className="px-2 py-1.5 font-semibold">On screen</th>
                      <th className="px-2 py-1.5 font-semibold">Caption</th>
                      <th className="px-2 py-1.5 font-semibold">B-roll / prompt</th>
                      <th className="px-1.5 py-1.5 text-right font-semibold">Copy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {draft.storyboard.map((row, idx) => {
                      const rowCopyText = `[${row.time}] VO: ${row.voiceover} | On screen: ${row.onScreen} | Caption: ${row.caption} | B-roll: ${row.brollPrompt}`
                      return (
                        <tr
                          key={`sb-${idx}-${row.time}`}
                          className="align-top transition-colors hover:bg-white/[0.025]"
                        >
                          <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[9.5px] font-semibold text-amber-200/90">
                            {row.time}
                          </td>
                          <td className="max-w-[140px] px-2 py-1.5 text-rose-50/90">
                            {row.voiceover || '—'}
                          </td>
                          <td className="max-w-[120px] px-2 py-1.5 text-white/75">
                            {row.onScreen || '—'}
                          </td>
                          <td className="max-w-[90px] px-2 py-1.5 font-medium text-fuchsia-100/90">
                            {row.caption || '—'}
                          </td>
                          <td className="max-w-[170px] px-2 py-1.5 text-white/68">
                            <div className="flex items-start gap-1">
                              <span className="min-w-0 flex-1 break-words">
                                {row.brollPrompt || '—'}
                              </span>
                              {row.brollPrompt && (
                                <CopyButton
                                  copyKey={`sb-broll-${idx}`}
                                  value={row.brollPrompt}
                                  copiedKey={copiedKey}
                                  onCopy={onCopyText}
                                />
                              )}
                            </div>
                          </td>
                          <td className="px-1.5 py-1.5 text-right">
                            <CopyButton
                              copyKey={`sb-row-${idx}`}
                              value={rowCopyText}
                              copiedKey={copiedKey}
                              onCopy={onCopyText}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

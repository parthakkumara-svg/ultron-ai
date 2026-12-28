import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  Download,
  Film,
  Loader2,
  Plus,
  RefreshCw,
  Scissors,
  Settings,
  Subtitles,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react'
import {
  burnCaptions,
  checkLocalBridgeHealth,
  getVideoInfo,
  normalizeBridgeUrl,
  storyboardToCaptionCues,
  trimVideo,
  type LocalBridgeHealthResult,
  type LocalCaptionCue,
  type LocalCaptionsResult,
  type LocalTrimResult,
  type LocalVideoInfo,
} from '../services/localBridge'
import type { CreatorDraft } from '../types/ultron'

interface LocalFfmpegModalProps {
  draft: CreatorDraft | null
  bridgeUrl: string
  onClose: () => void
  onOpenBridgeSettings: () => void
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export const LocalFfmpegModal: React.FC<LocalFfmpegModalProps> = ({
  draft,
  bridgeUrl,
  onClose,
  onOpenBridgeSettings,
}) => {
  if (!draft) return null
  const modalKey = `${draft.title}:${draft.storyboard?.length ?? 0}:${normalizeBridgeUrl(bridgeUrl)}`
  return (
    <LocalFfmpegModalInner
      key={modalKey}
      draft={draft}
      bridgeUrl={bridgeUrl}
      onClose={onClose}
      onOpenBridgeSettings={onOpenBridgeSettings}
    />
  )
}

interface LocalFfmpegModalInnerProps {
  draft: CreatorDraft
  bridgeUrl: string
  onClose: () => void
  onOpenBridgeSettings: () => void
}

const LocalFfmpegModalInner: React.FC<LocalFfmpegModalInnerProps> = ({
  draft,
  bridgeUrl,
  onClose,
  onOpenBridgeSettings,
}) => {
  const [checkingHealth, setCheckingHealth] = useState(true)
  const [health, setHealth] = useState<LocalBridgeHealthResult | null>(null)

  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [inspecting, setInspecting] = useState(false)
  const [videoInfo, setVideoInfo] = useState<LocalVideoInfo | null>(null)

  const [trimStart, setTrimStart] = useState('0')
  const [trimEnd, setTrimEnd] = useState('15')
  const [trimming, setTrimming] = useState(false)
  const [trimResult, setTrimResult] = useState<LocalTrimResult | null>(null)

  const [captionMode, setCaptionMode] = useState<'cues' | 'srt'>('cues')
  const [cues, setCues] = useState<LocalCaptionCue[]>(() =>
    storyboardToCaptionCues(draft.storyboard, draft),
  )
  const [srtText, setSrtText] = useState('')
  const [burning, setBurning] = useState(false)
  const [captionsResult, setCaptionsResult] = useState<LocalCaptionsResult | null>(null)

  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const normalizedUrl = normalizeBridgeUrl(bridgeUrl)

  const runHealthCheck = async (targetUrl: string) => {
    setCheckingHealth(true)
    const res = await checkLocalBridgeHealth(targetUrl)
    setHealth(res)
    setCheckingHealth(false)
  }

  useEffect(() => {
    let active = true
    void checkLocalBridgeHealth(normalizedUrl).then((res) => {
      if (!active) return
      setHealth(res)
      setCheckingHealth(false)
    })
    return () => {
      active = false
    }
  }, [normalizedUrl])

  const isOffline = health !== null && !health.online
  const ffmpegMissing = health !== null && health.online && !health.ffmpeg.installed

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    setVideoFile(file)
    setVideoInfo(null)
    setTrimResult(null)
    setCaptionsResult(null)
    setErrorMsg(null)
  }

  const handleInspect = async () => {
    if (!videoFile) {
      setErrorMsg('Select a local video file first.')
      return
    }
    setInspecting(true)
    setErrorMsg(null)
    try {
      const info = await getVideoInfo(normalizedUrl, videoFile)
      setVideoInfo(info)
      if (info.duration && info.duration > 0) {
        setTrimStart('0')
        setTrimEnd(String(Number(info.duration.toFixed(2))))
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to inspect video.')
    } finally {
      setInspecting(false)
    }
  }

  const handleTrim = async () => {
    if (!videoFile) {
      setErrorMsg('Select a local video file first.')
      return
    }
    const start = Number.parseFloat(trimStart)
    const end = Number.parseFloat(trimEnd)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      setErrorMsg('Enter valid Start and End times (Start >= 0 and End > Start).')
      return
    }
    setTrimming(true)
    setErrorMsg(null)
    setTrimResult(null)
    try {
      const res = await trimVideo(normalizedUrl, videoFile, start, end)
      setTrimResult(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to trim video.')
    } finally {
      setTrimming(false)
    }
  }

  const handleBurnCaptions = async () => {
    if (!videoFile) {
      setErrorMsg('Select a local video file first.')
      return
    }
    setBurning(true)
    setErrorMsg(null)
    setCaptionsResult(null)
    try {
      const res = await burnCaptions(
        normalizedUrl,
        videoFile,
        captionMode === 'srt' ? { srtText } : { cues },
      )
      setCaptionsResult(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to burn captions.')
    } finally {
      setBurning(false)
    }
  }

  const handleUpdateCue = (idx: number, patch: Partial<LocalCaptionCue>) => {
    setCues((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)))
  }

  const handleAddCue = () => {
    const lastEnd = cues.length > 0 ? cues[cues.length - 1].end : 0
    setCues((prev) => [
      ...prev,
      { start: Number(lastEnd.toFixed(2)), end: Number((lastEnd + 3).toFixed(2)), text: '' },
    ])
  }

  const handleRemoveCue = (idx: number) => {
    setCues((prev) => prev.filter((_, i) => i !== idx))
  }

  const actionsDisabled = !videoFile || isOffline || ffmpegMissing

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ffmpeg-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-crimson/35 bg-[#0a0305]/98 shadow-[0_0_50px_rgba(220,20,60,0.18)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-crimson/[0.08] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Scissors className="h-4 w-4 shrink-0 text-crimson-core" />
              <h2
                id="ffmpeg-modal-title"
                className="font-mono text-xs font-semibold tracking-[0.14em] text-white uppercase"
              >
                Local FFmpeg Editor
              </h2>
              {checkingHealth ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 font-mono text-[9px] text-white/60">
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  Checking...
                </span>
              ) : health?.online ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[9px] font-semibold text-emerald-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Bridge Online
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[9px] font-semibold text-amber-200">
                  <WifiOff className="h-2.5 w-2.5" />
                  Bridge Offline
                </span>
              )}
            </div>
            <p className="mt-1 truncate text-[11px] text-white/55">
              Draft: <span className="text-rose-100/90">{draft.title}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Local FFmpeg Editor"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-white/65 transition-colors hover:border-crimson/55 hover:bg-crimson/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="ultron-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Offline / FFmpeg missing inline notice */}
          {isOffline && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/[0.09] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <div>
                  <p className="text-xs font-semibold text-amber-100">
                    Local Bridge is offline
                  </p>
                  <p className="mt-0.5 text-[11px] leading-snug text-amber-50/75">
                    Start <code className="font-mono text-amber-100">local_backend/start_bridge.bat</code> on <code className="font-mono">{normalizedUrl}</code> to inspect, trim, and caption local videos.
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void runHealthCheck(normalizedUrl)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 font-mono text-[10px] text-white/80 transition-colors hover:border-white/35 hover:text-white"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenBridgeSettings}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2.5 py-1.5 font-mono text-[10px] font-semibold text-amber-100 transition-colors hover:bg-amber-500/30 hover:text-white"
                >
                  <Settings className="h-3 w-3" />
                  <span>Settings → Local Bridge</span>
                </button>
              </div>
            </div>
          )}

          {ffmpegMissing && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/[0.09] px-3.5 py-2.5 text-[11px] text-amber-100">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Bridge is online, but <strong>FFmpeg</strong> was not detected on PATH. Install it via <code className="font-mono">winget install Gyan.FFmpeg</code> and restart <code className="font-mono">start_bridge.bat</code>.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/12 px-3 py-2.5 text-[11.5px] text-red-100">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          {/* Section 1: Pick Video + Inspect */}
          <section className="space-y-2.5 rounded-xl border border-white/10 bg-black/45 p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-[0.14em] text-white/65 uppercase">
              <Film className="h-3.5 w-3.5 text-fuchsia-300" />
              <span>1. Video File &amp; Inspect</span>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-white/20 bg-white/[0.03] px-3 py-2 text-xs text-white/80 transition-colors hover:border-crimson/55 hover:bg-crimson/[0.06]">
                <Upload className="h-3.5 w-3.5 shrink-0 text-crimson-core" />
                <span className="truncate">
                  {videoFile
                    ? `${videoFile.name} (${formatBytes(videoFile.size)})`
                    : 'Choose local video file...'}
                </span>
                <input
                  type="file"
                  accept="video/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => void handleInspect()}
                disabled={actionsDisabled || inspecting}
                className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-fuchsia-400/45 bg-fuchsia-500/18 px-3.5 py-2 font-mono text-[10.5px] font-semibold text-fuchsia-100 transition-colors hover:border-fuchsia-300/75 hover:bg-fuchsia-500/28 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {inspecting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Film className="h-3.5 w-3.5" />
                )}
                <span>{inspecting ? 'Inspecting...' : 'Inspect Video'}</span>
              </button>
            </div>

            {videoInfo && (
              <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
                <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5">
                  <div className="font-mono text-[8px] tracking-[0.12em] text-white/40 uppercase">
                    Duration
                  </div>
                  <div className="font-mono text-xs font-semibold text-white">
                    {videoInfo.duration !== null ? `${videoInfo.duration}s` : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5">
                  <div className="font-mono text-[8px] tracking-[0.12em] text-white/40 uppercase">
                    Resolution
                  </div>
                  <div className="font-mono text-xs font-semibold text-white">
                    {videoInfo.resolution ?? '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5">
                  <div className="font-mono text-[8px] tracking-[0.12em] text-white/40 uppercase">
                    FPS
                  </div>
                  <div className="font-mono text-xs font-semibold text-white">
                    {videoInfo.fps !== null ? videoInfo.fps : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5">
                  <div className="font-mono text-[8px] tracking-[0.12em] text-white/40 uppercase">
                    Codec
                  </div>
                  <div className="truncate font-mono text-xs font-semibold text-white">
                    {videoInfo.codec ?? '—'}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Section 2: Trim Video */}
          <section className="space-y-2.5 rounded-xl border border-white/10 bg-black/45 p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-[0.14em] text-white/65 uppercase">
              <Scissors className="h-3.5 w-3.5 text-amber-300" />
              <span>2. Trim Video</span>
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <div className="w-28">
                <label
                  htmlFor="ffmpeg-trim-start"
                  className="mb-1 block font-mono text-[9px] text-white/50 uppercase"
                >
                  Start (s)
                </label>
                <input
                  id="ffmpeg-trim-start"
                  type="number"
                  min={0}
                  step="0.1"
                  value={trimStart}
                  onChange={(e) => setTrimStart(e.target.value)}
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-amber-400/65"
                />
              </div>
              <div className="w-28">
                <label
                  htmlFor="ffmpeg-trim-end"
                  className="mb-1 block font-mono text-[9px] text-white/50 uppercase"
                >
                  End (s)
                </label>
                <input
                  id="ffmpeg-trim-end"
                  type="number"
                  min={0.1}
                  step="0.1"
                  value={trimEnd}
                  onChange={(e) => setTrimEnd(e.target.value)}
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-amber-400/65"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleTrim()}
                disabled={actionsDisabled || trimming}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-500/18 px-3.5 py-2 font-mono text-[10.5px] font-semibold text-amber-100 transition-colors hover:border-amber-300/75 hover:bg-amber-500/28 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {trimming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Scissors className="h-3.5 w-3.5" />
                )}
                <span>{trimming ? 'Trimming...' : 'Trim Video'}</span>
              </button>
            </div>

            {trimResult && (
              <div className="flex flex-col gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/[0.08] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] font-semibold text-emerald-200">
                    <span>Trim complete ({trimResult.duration}s)</span>
                    <span className="rounded border border-emerald-400/30 bg-black/35 px-1.5 py-[1px] text-[8.5px] uppercase">
                      {trimResult.method}
                    </span>
                  </div>
                  <p
                    className="mt-0.5 truncate font-mono text-[9.5px] text-white/60"
                    title={trimResult.output_path}
                  >
                    {trimResult.output_path}
                  </p>
                </div>
                <a
                  href={trimResult.download_url}
                  download={trimResult.filename}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-3 py-1.5 font-mono text-[10px] font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/32 hover:text-white"
                >
                  <Download className="h-3 w-3" />
                  <span>Download</span>
                </a>
              </div>
            )}
          </section>

          {/* Section 3: Burn Captions (pre-filled from Storyboard) */}
          <section className="space-y-2.5 rounded-xl border border-white/10 bg-black/45 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-[0.14em] text-white/65 uppercase">
                <Subtitles className="h-3.5 w-3.5 text-sky-300" />
                <span>3. Burn Captions</span>
              </div>

              <div className="inline-flex rounded-lg border border-white/10 bg-black/50 p-0.5">
                {(['cues', 'srt'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setCaptionMode(mode)}
                    className={`cursor-pointer rounded-md px-2 py-0.5 font-mono text-[9px] font-semibold uppercase transition-colors ${
                      captionMode === mode
                        ? 'bg-sky-500/25 text-sky-100'
                        : 'text-white/45 hover:text-white/80'
                    }`}
                  >
                    {mode === 'cues' ? 'Storyboard Cues' : 'Raw SRT'}
                  </button>
                ))}
              </div>
            </div>

            {captionMode === 'cues' ? (
              <div className="space-y-1.5">
                {cues.length === 0 ? (
                  <p className="text-[11px] text-white/45">
                    No storyboard captions found — add a row below or switch to Raw SRT.
                  </p>
                ) : (
                  <div className="ultron-scroll max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                    {cues.map((cue, idx) => (
                      <div key={`cue-${idx}`} className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          value={cue.start}
                          onChange={(e) =>
                            handleUpdateCue(idx, { start: Number.parseFloat(e.target.value) || 0 })
                          }
                          aria-label={`Caption ${idx + 1} start seconds`}
                          className="w-16 shrink-0 rounded-md border border-white/12 bg-black/60 px-2 py-1 font-mono text-[10.5px] text-white outline-none focus:border-sky-400/60"
                        />
                        <span className="font-mono text-[10px] text-white/35">→</span>
                        <input
                          type="number"
                          min={0.1}
                          step="0.1"
                          value={cue.end}
                          onChange={(e) =>
                            handleUpdateCue(idx, { end: Number.parseFloat(e.target.value) || 0 })
                          }
                          aria-label={`Caption ${idx + 1} end seconds`}
                          className="w-16 shrink-0 rounded-md border border-white/12 bg-black/60 px-2 py-1 font-mono text-[10.5px] text-white outline-none focus:border-sky-400/60"
                        />
                        <input
                          type="text"
                          value={cue.text}
                          onChange={(e) => handleUpdateCue(idx, { text: e.target.value })}
                          placeholder="Caption text..."
                          className="min-w-0 flex-1 rounded-md border border-white/12 bg-black/60 px-2 py-1 text-[11px] text-white placeholder-white/30 outline-none focus:border-sky-400/60"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveCue(idx)}
                          aria-label={`Remove caption ${idx + 1}`}
                          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-white/10 bg-white/[0.03] text-white/45 transition-colors hover:border-red-400/45 hover:text-red-200"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleAddCue}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/12 bg-white/[0.04] px-2.5 py-1 font-mono text-[9.5px] text-white/75 transition-colors hover:border-white/30 hover:text-white"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Cue</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleBurnCaptions()}
                    disabled={actionsDisabled || burning}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-400/45 bg-sky-500/18 px-3.5 py-2 font-mono text-[10.5px] font-semibold text-sky-100 transition-colors hover:border-sky-300/75 hover:bg-sky-500/28 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {burning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Subtitles className="h-3.5 w-3.5" />
                    )}
                    <span>{burning ? 'Burning...' : 'Burn Captions'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <textarea
                  rows={5}
                  value={srtText}
                  onChange={(e) => setSrtText(e.target.value)}
                  placeholder={'1\n00:00:00,000 --> 00:00:03,000\nHook caption here'}
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-white/90 placeholder-white/28 outline-none focus:border-sky-400/60"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleBurnCaptions()}
                    disabled={actionsDisabled || burning}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-400/45 bg-sky-500/18 px-3.5 py-2 font-mono text-[10.5px] font-semibold text-sky-100 transition-colors hover:border-sky-300/75 hover:bg-sky-500/28 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {burning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Subtitles className="h-3.5 w-3.5" />
                    )}
                    <span>{burning ? 'Burning...' : 'Burn Captions'}</span>
                  </button>
                </div>
              </div>
            )}

            {captionsResult && (
              <div className="flex flex-col gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/[0.08] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="font-mono text-[9.5px] font-semibold text-emerald-200">
                    Captions burned ({captionsResult.cues_count ?? 0} cue(s))
                  </div>
                  <p
                    className="mt-0.5 truncate font-mono text-[9.5px] text-white/60"
                    title={captionsResult.output_path}
                  >
                    {captionsResult.output_path}
                  </p>
                </div>
                <a
                  href={captionsResult.download_url}
                  download={captionsResult.filename}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-3 py-1.5 font-mono text-[10px] font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/32 hover:text-white"
                >
                  <Download className="h-3 w-3" />
                  <span>Download</span>
                </a>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

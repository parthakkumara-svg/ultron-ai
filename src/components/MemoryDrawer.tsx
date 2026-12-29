import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  Globe,
  Plus,
  Search,
  Send,
  Square,
  StickyNote,
  Timer,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import { getAgentBadgeClass } from '../constants/agents'
import { isGameBuilderIntent } from '../services/gameBuilder'
import { CreatorDraftCard } from './CreatorDraftCard'
import { GameBuilderCard } from './GameBuilderCard'
import {
  ArchitectPlanCard,
  BuilderSolutionCard,
  CriticReviewCard,
  EvolverUpgradeCard,
  MarketerCampaignCard,
  SalesOutreachCard,
  TraderBriefCard,
} from './SpecialistAgentCards'
import {
  buildMarketerSpokenSummary,
  buildSalesSpokenSummary,
  buildTraderSpokenSummary,
  getTraderNoteHeader,
  parseMarketerCampaignFromText,
  parseSalesOutreachFromText,
  parseTraderBriefFromText,
} from '../services/businessAgents'
import {
  buildCreatorSpokenSummary,
  getCreatorDraftNoteHeader,
  parseCreatorDraftFromText,
} from '../services/creatorStudio'
import {
  buildArchitectSpokenSummary,
  buildBuilderSpokenSummary,
  buildCriticSpokenSummary,
  buildEvolverSpokenSummary,
  getArchitectNoteHeader,
  parseArchitectPlanFromText,
  parseBuilderSolution,
  parseCriticReviewFromText,
  parseEvolverUpgradeFromText,
} from '../services/specialistAgents'
import { compareMessagesChronologically } from '../services/storage'
import { getSourceChipLabel, stripUrlsForSpeech } from '../services/webSearch'
import type {
  ArchitectPlan,
  AssistantState,
  ChatMessage,
  CreatorDraft,
  LanguageMode,
  TraderBrief,
  UltronNote,
} from '../types/ultron'

export type SideDrawerTab = 'memory' | 'notes'

interface MemoryDrawerProps {
  open: boolean
  activeTab: SideDrawerTab
  onTabChange: (tab: SideDrawerTab) => void
  messages: ChatMessage[]
  notes: UltronNote[]
  replayingMessageId: string | null
  assistantState: AssistantState
  languageMode?: LanguageMode
  onClose: () => void
  onSendText: (text: string) => void
  onClearMemory: () => void
  onReplayMessage: (messageId: string, text: string) => void
  onNotifyCopied: () => void
  onAddNote: (text: string) => void
  onSaveDraftToNotes: (draft: CreatorDraft) => void
  onSavePlanToNotes: (plan: ArchitectPlan) => void
  onSaveBriefToNotes: (brief: TraderBrief) => void
  onOpenFfmpegEditor?: (draft: CreatorDraft) => void
  onPlayGame?: (htmlCode: string, title: string) => void
  onOpenGameBuilder?: (initialPrompt: string) => void
  onToggleNote: (id: string) => void
  onDeleteNote: (id: string) => void
  onClearNotes: (filter: 'all' | 'completed') => void
}

function formatTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

function findPrecedingUserQuery(messages: ChatMessage[], assistantIndex: number): string {
  for (let i = assistantIndex - 1; i >= 0; i -= 1) {
    const candidate = messages[i]
    if (candidate?.role === 'user' && candidate.text.trim()) {
      return candidate.text.trim()
    }
  }
  return ''
}

function buildPerplexitySearchUrl(query: string): string {
  return `https://www.perplexity.ai/search?q=${encodeURIComponent(query.trim())}`
}

function openInPerplexity(query: string): void {
  const url = buildPerplexitySearchUrl(query)
  window.open(url, '_blank', 'noopener,noreferrer')
}

export const MemoryDrawer: React.FC<MemoryDrawerProps> = ({
  open,
  activeTab,
  onTabChange,
  messages,
  notes,
  replayingMessageId,
  assistantState,
  languageMode = 'hinglish',
  onClose,
  onSendText,
  onClearMemory,
  onReplayMessage,
  onNotifyCopied,
  onAddNote,
  onSaveDraftToNotes,
  onSavePlanToNotes,
  onSaveBriefToNotes,
  onOpenFfmpegEditor,
  onPlayGame,
  onOpenGameBuilder,
  onToggleNote,
  onDeleteNote,
  onClearNotes,
}) => {
  const [draft, setDraft] = useState('')
  const [noteDraft, setNoteDraft] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)

  const orderedMessages = useMemo(
    () => [...messages].sort(compareMessagesChronologically),
    [messages],
  )
  const pendingCount = notes.filter((n) => !n.completed).length
  const completedCount = notes.length - pendingCount

  useEffect(() => {
    if (open && activeTab === 'memory') {
      endRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [open, activeTab, messages.length])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed) return
    if (onOpenGameBuilder && isGameBuilderIntent(trimmed)) {
      onOpenGameBuilder(trimmed)
      setDraft('')
      return
    }
    onSendText(trimmed)
    setDraft('')
  }

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = noteDraft.trim()
    if (!trimmed) return
    onAddNote(trimmed)
    setNoteDraft('')
  }

  const handleCopy = async (id: string, text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        document.body.removeChild(area)
      }
      setCopiedId(id)
      onNotifyCopied()
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current))
      }, 1800)
    } catch {
      // Ignore clipboard permission errors safely
    }
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 z-[45] bg-black/45 backdrop-blur-[1px] transition-opacity duration-300 ${
          open
            ? 'visible opacity-100 pointer-events-auto'
            : 'invisible opacity-0 pointer-events-none'
        }`}
      />

      <aside
        id="memory-drawer"
        aria-label={activeTab === 'memory' ? 'Conversation History' : 'Smart Notes and To-Do'}
        aria-hidden={!open}
        className={`glass-obsidian fixed inset-y-0 right-0 z-50 flex w-full max-w-[400px] flex-col border-l border-crimson/22 transition-[transform,visibility] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          open
            ? 'visible translate-x-0 pointer-events-auto'
            : 'invisible translate-x-full pointer-events-none'
        }`}
      >
        {/* Header with Memory | Notes tab switch */}
        <div className="safe-top border-b border-white/8 px-5 pb-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold tracking-[0.26em] text-white uppercase">
                {activeTab === 'memory' ? 'Memory' : 'Smart Notes'}
              </h2>
              <p className="mt-0.5 text-[11px] text-white/45">
                {activeTab === 'memory'
                  ? 'Last 12 turns sent as Gemini context'
                  : 'Persisted locally in your browser'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {activeTab === 'memory' && messages.length > 0 && (
                <button
                  type="button"
                  onClick={onClearMemory}
                  aria-label="Clear conversation history"
                  title="Clear Memory"
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/60 transition-colors hover:border-crimson/55 hover:bg-crimson/15 hover:text-crimson-core"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                id="close-memory-btn"
                onClick={onClose}
                aria-label="Close side drawer"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/70 transition-colors hover:border-crimson/50 hover:bg-crimson/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Drawer sections"
            className="mt-3.5 grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-black/45 p-1"
          >
            <button
              type="button"
              id="drawer-tab-memory"
              role="tab"
              aria-selected={activeTab === 'memory'}
              onClick={() => onTabChange('memory')}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                activeTab === 'memory'
                  ? 'border border-crimson/55 bg-crimson/22 text-white shadow-[0_0_12px_rgba(255,26,53,0.22)]'
                  : 'border border-transparent text-white/55 hover:text-white/90'
              }`}
            >
              <span>Memory</span>
              {messages.length > 0 && (
                <span className="font-mono text-[9px] text-white/65">{messages.length}</span>
              )}
            </button>

            <button
              type="button"
              id="drawer-tab-notes"
              role="tab"
              aria-selected={activeTab === 'notes'}
              onClick={() => onTabChange('notes')}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                activeTab === 'notes'
                  ? 'border border-crimson/55 bg-crimson/22 text-white shadow-[0_0_12px_rgba(255,26,53,0.22)]'
                  : 'border border-transparent text-white/55 hover:text-white/90'
              }`}
            >
              <StickyNote className="h-3.5 w-3.5" />
              <span>Notes</span>
              {pendingCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-crimson/85 px-1 font-mono text-[9px] font-semibold text-white">
                  {pendingCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {activeTab === 'memory' ? (
          <>
            {/* Messages list */}
            <div className="ultron-scroll flex-1 space-y-3.5 overflow-y-auto px-5 py-5">
              {messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-crimson/25 bg-crimson/10 shadow-[0_0_24px_rgba(255,26,53,0.18)]">
                    <span className="h-3 w-3 rounded-full bg-crimson/80" />
                  </div>
                  <p className="text-sm font-medium text-white/75">No memory logged yet</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-white/40">
                    Press <span className="font-mono text-white/65">Space</span> or tap the orb to speak, e.g. “YouTube pe lofi beats chalao” or “note likho: lab file submit karni hai”.
                  </p>
                </div>
              ) : (
                orderedMessages.map((msg, msgIndex) => {
                  const isUser = msg.role === 'user'
                  const isCopied = copiedId === msg.id
                  const isReplaying = replayingMessageId === msg.id && assistantState === 'SPEAKING'
                  const hasWebSources = Boolean(
                    msg.resultData?.sources && msg.resultData.sources.length > 0,
                  )
                  const isResearchResponse =
                    !isUser &&
                    (msg.agentRole === 'RESEARCHER' ||
                      msg.resultData?.kind === 'web_sources' ||
                      hasWebSources)
                  const perplexityQuery = isResearchResponse
                    ? findPrecedingUserQuery(orderedMessages, msgIndex)
                    : ''
                  const creatorDraft = !isUser
                    ? (msg.resultData?.creatorDraft ??
                      (msg.agentRole === 'CREATOR' ? parseCreatorDraftFromText(msg.text) : null))
                    : null
                  const architectPlan =
                    !isUser && !creatorDraft
                      ? (msg.resultData?.architectPlan ??
                        (msg.agentRole === 'ARCHITECT' ? parseArchitectPlanFromText(msg.text) : null))
                      : null
                  const builderSolution =
                    !isUser && !creatorDraft && !architectPlan
                      ? (msg.resultData?.builderSolution ??
                        (msg.agentRole === 'BUILDER' ? parseBuilderSolution(msg.text).solution : null))
                      : null
                  const criticReview =
                    !isUser && !creatorDraft && !architectPlan && !builderSolution
                      ? (msg.resultData?.criticReview ??
                        (msg.agentRole === 'CRITIC' ? parseCriticReviewFromText(msg.text) : null))
                      : null
                  const evolverUpgrade =
                    !isUser && !creatorDraft && !architectPlan && !builderSolution && !criticReview
                      ? (msg.resultData?.evolverUpgrade ??
                        (msg.agentRole === 'EVOLVER' ? parseEvolverUpgradeFromText(msg.text) : null))
                      : null
                  const traderBrief =
                    !isUser &&
                    !creatorDraft &&
                    !architectPlan &&
                    !builderSolution &&
                    !criticReview &&
                    !evolverUpgrade
                      ? (msg.resultData?.traderBrief ??
                        (msg.agentRole === 'TRADER' ? parseTraderBriefFromText(msg.text) : null))
                      : null
                  const marketerCampaign =
                    !isUser &&
                    !creatorDraft &&
                    !architectPlan &&
                    !builderSolution &&
                    !criticReview &&
                    !evolverUpgrade &&
                    !traderBrief
                      ? (msg.resultData?.marketerCampaign ??
                        (msg.agentRole === 'MARKETER' ? parseMarketerCampaignFromText(msg.text) : null))
                      : null
                  const salesOutreach =
                    !isUser &&
                    !creatorDraft &&
                    !architectPlan &&
                    !builderSolution &&
                    !criticReview &&
                    !evolverUpgrade &&
                    !traderBrief &&
                    !marketerCampaign
                      ? (msg.resultData?.salesOutreach ??
                        (msg.agentRole === 'SALES' ? parseSalesOutreachFromText(msg.text) : null))
                      : null

                  const isDraftSaved = creatorDraft
                    ? notes.some((n) => n.text.startsWith(getCreatorDraftNoteHeader(creatorDraft.title)))
                    : false
                  const isPlanSaved = architectPlan
                    ? notes.some((n) => n.text.startsWith(getArchitectNoteHeader(architectPlan.goalSummary)))
                    : false
                  const isBriefSaved = traderBrief
                    ? notes.some((n) => n.text.startsWith(getTraderNoteHeader(traderBrief.marketSummary)))
                    : false
                  const gameBuilderBundle = !isUser ? (msg.resultData?.gameBuilder ?? null) : null
                  const replayText = gameBuilderBundle
                    ? `Game ${gameBuilderBundle.storeMetadata.title} is ready to play and download as index.html.`
                    : creatorDraft
                      ? buildCreatorSpokenSummary(creatorDraft, isDraftSaved, languageMode)
                      : architectPlan
                        ? buildArchitectSpokenSummary(architectPlan, languageMode)
                        : builderSolution
                          ? buildBuilderSpokenSummary(builderSolution, languageMode)
                          : criticReview
                            ? buildCriticSpokenSummary(criticReview, languageMode)
                            : evolverUpgrade
                              ? buildEvolverSpokenSummary(evolverUpgrade, languageMode)
                              : traderBrief
                                ? buildTraderSpokenSummary(traderBrief, languageMode)
                                : marketerCampaign
                                  ? buildMarketerSpokenSummary(marketerCampaign, languageMode)
                                  : salesOutreach
                                    ? buildSalesSpokenSummary(salesOutreach, languageMode)
                                    : msg.agentRole === 'RESEARCHER' && msg.resultData?.kind === 'web_sources'
                                      ? stripUrlsForSpeech(msg.text)
                                      : msg.text

                  const scopedCopiedKey = copiedId?.startsWith(`${msg.id}:`)
                    ? copiedId.slice(msg.id.length + 1)
                    : null

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      {gameBuilderBundle ? (
                        <div className="w-full max-w-[96%]">
                          <GameBuilderCard
                            bundle={gameBuilderBundle}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                            onPlayGame={(html, title) => onPlayGame?.(html, title)}
                          />
                        </div>
                      ) : creatorDraft ? (
                        <div className="w-full max-w-[96%]">
                          <CreatorDraftCard
                            draft={creatorDraft}
                            isSavedToNotes={isDraftSaved}
                            onSaveToNotes={onSaveDraftToNotes}
                            onOpenFfmpegEditor={onOpenFfmpegEditor}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                          />
                        </div>
                      ) : architectPlan ? (
                        <div className="w-full max-w-[96%]">
                          <ArchitectPlanCard
                            plan={architectPlan}
                            isSavedToNotes={isPlanSaved}
                            onSaveToNotes={onSavePlanToNotes}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                          />
                        </div>
                      ) : builderSolution ? (
                        <div className="w-full max-w-[96%]">
                          <BuilderSolutionCard
                            solution={builderSolution}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                            onPlayGame={onPlayGame}
                          />
                        </div>
                      ) : criticReview ? (
                        <div className="w-full max-w-[96%]">
                          <CriticReviewCard
                            review={criticReview}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                          />
                        </div>
                      ) : evolverUpgrade ? (
                        <div className="w-full max-w-[96%]">
                          <EvolverUpgradeCard
                            upgrade={evolverUpgrade}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                          />
                        </div>
                      ) : traderBrief ? (
                        <div className="w-full max-w-[96%]">
                          <TraderBriefCard
                            brief={traderBrief}
                            sources={msg.resultData?.sources}
                            isSavedToNotes={isBriefSaved}
                            onSaveToNotes={onSaveBriefToNotes}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                          />
                          {hasWebSources && perplexityQuery && (
                            <div className="mt-1.5 flex justify-end">
                              <button
                                type="button"
                                onClick={() => openInPerplexity(perplexityQuery)}
                                title={`Verify in Perplexity: "${perplexityQuery}"`}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/12 px-2.5 py-1 font-mono text-[9.5px] font-semibold tracking-[0.06em] text-cyan-100 transition-colors hover:border-crimson/60 hover:bg-crimson/20 hover:text-white"
                              >
                                <Search className="h-3 w-3 shrink-0 text-cyan-300" />
                                <span>Open in Perplexity</span>
                                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-80" />
                              </button>
                            </div>
                          )}
                        </div>
                      ) : marketerCampaign ? (
                        <div className="w-full max-w-[96%]">
                          <MarketerCampaignCard
                            campaign={marketerCampaign}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                          />
                        </div>
                      ) : salesOutreach ? (
                        <div className="w-full max-w-[96%]">
                          <SalesOutreachCard
                            outreach={salesOutreach}
                            copiedKey={scopedCopiedKey}
                            onCopyText={(value, key) => void handleCopy(`${msg.id}:${key}`, value)}
                          />
                        </div>
                      ) : (
                      <div
                        className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                          isUser
                            ? 'rounded-br-sm border border-white/12 bg-white/[0.08] text-white/95'
                            : 'rounded-bl-sm border border-crimson/24 bg-crimson/[0.1] text-rose-50'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                        {msg.action?.type === 'open_url' && (
                          <a
                            href={msg.action.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-crimson/45 bg-crimson/15 px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:border-crimson-bright hover:bg-crimson/30"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>Open {msg.action.label}</span>
                          </a>
                        )}

                        {msg.action?.type === 'start_timer' && (
                          <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-crimson/30 bg-black/45 px-2.5 py-1 text-[11px] text-crimson-core/95">
                            <Timer className="h-3 w-3" />
                            <span>
                              {msg.action.label} · {msg.action.minutes}m
                            </span>
                          </div>
                        )}

                        {msg.resultData?.kind === 'calendar_events' &&
                          msg.resultData.events &&
                          msg.resultData.events.length > 0 && (
                            <div className="mt-2.5 space-y-1.5">
                              {msg.resultData.events.map((evt) => (
                                <div
                                  key={evt.id}
                                  className="rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px]"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <span className="font-medium text-white/90">{evt.summary}</span>
                                    {evt.htmlLink && (
                                      <a
                                        href={evt.htmlLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={`Open ${evt.summary} in Google Calendar`}
                                        className="shrink-0 text-crimson-core hover:text-white"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                      </a>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-[10px] text-white/50">
                                    {evt.start}
                                    {evt.location ? ` · ${evt.location}` : ''}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}

                        {msg.resultData?.kind === 'calendar_created' && msg.resultData.createdEvent && (
                          <div className="mt-2.5 rounded-lg border border-emerald-400/25 bg-emerald-950/25 px-2.5 py-2 text-[11px]">
                            <div className="font-medium text-emerald-200">
                              {msg.resultData.createdEvent.summary}
                            </div>
                            <div className="mt-0.5 text-[10px] text-white/60">
                              {msg.resultData.createdEvent.start}
                            </div>
                            {msg.resultData.createdEvent.htmlLink && (
                              <a
                                href={msg.resultData.createdEvent.htmlLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300 hover:text-white"
                              >
                                <ExternalLink className="h-3 w-3" />
                                <span>View in Google Calendar</span>
                              </a>
                            )}
                          </div>
                        )}

                        {msg.resultData?.kind === 'youtube_channel' && msg.resultData.channel && (
                          <div className="mt-2.5 rounded-lg border border-crimson/30 bg-black/50 p-2.5 text-[11px]">
                            <div className="flex items-center gap-2.5">
                              {msg.resultData.channel.thumbnailUrl && (
                                <img
                                  src={msg.resultData.channel.thumbnailUrl}
                                  alt={msg.resultData.channel.title}
                                  className="h-8 w-8 rounded-full border border-white/15 object-cover"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold text-white">
                                  {msg.resultData.channel.title}
                                </div>
                                <div className="mt-0.5 font-mono text-[10px] text-crimson-core">
                                  {msg.resultData.channel.subscriberCount} subs ·{' '}
                                  {msg.resultData.channel.viewCount} views ·{' '}
                                  {msg.resultData.channel.videoCount} vids
                                </div>
                              </div>
                            </div>
                            <a
                              href={msg.resultData.channel.channelUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-2 inline-flex items-center gap-1 text-[10px] font-medium text-crimson-core hover:text-white"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>Open Channel</span>
                            </a>
                          </div>
                        )}

                        {msg.resultData?.kind === 'youtube_search' &&
                          msg.resultData.videos &&
                          msg.resultData.videos.length > 0 && (
                            <div className="mt-2.5 space-y-1.5">
                              {msg.resultData.videos.map((video) => (
                                <a
                                  key={video.videoId}
                                  href={video.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px] transition-colors hover:border-crimson/45 hover:bg-crimson/10"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate font-medium text-white/90">
                                      {video.title}
                                    </div>
                                    <div className="truncate text-[10px] text-white/50">
                                      {video.channelTitle}
                                    </div>
                                  </div>
                                  <ExternalLink className="h-3 w-3 shrink-0 text-crimson-core" />
                                </a>
                              ))}
                            </div>
                          )}

                        {msg.resultData?.kind === 'gmail_messages' &&
                          msg.resultData.emails &&
                          msg.resultData.emails.length > 0 && (
                            <div className="mt-2.5 space-y-1.5">
                              {msg.resultData.emails.map((email) => (
                                <a
                                  key={email.id}
                                  href={email.gmailUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block rounded-lg border border-white/10 bg-black/45 px-2.5 py-2 text-[11px] transition-colors hover:border-crimson/45 hover:bg-crimson/10"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-1.5">
                                      {email.isUnread && (
                                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-crimson" />
                                      )}
                                      <span className="truncate font-semibold text-white/95">
                                        {email.from}
                                      </span>
                                    </div>
                                    <ExternalLink className="h-3 w-3 shrink-0 text-crimson-core" />
                                  </div>
                                  <div className="mt-0.5 truncate font-medium text-crimson-core/95">
                                    {email.subject}
                                  </div>
                                  {email.snippet && (
                                    <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-white/55">
                                      {email.snippet}
                                    </p>
                                  )}
                                  {email.date && (
                                    <div className="mt-1 font-mono text-[9px] text-white/35">
                                      {email.date}
                                    </div>
                                  )}
                                </a>
                              ))}
                            </div>
                          )}

                        {msg.resultData?.kind === 'notes' &&
                          msg.resultData.notes &&
                          msg.resultData.notes.length > 0 && (
                            <div className="mt-2.5 space-y-1">
                              {msg.resultData.notes.map((n) => (
                                <button
                                  key={n.id}
                                  type="button"
                                  onClick={() => onTabChange('notes')}
                                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-left text-[11px] transition-colors hover:border-crimson/45"
                                >
                                  <span
                                    className={`h-2 w-2 shrink-0 rounded-full ${
                                      n.completed ? 'bg-emerald-400' : 'bg-crimson'
                                    }`}
                                  />
                                  <span
                                    className={`truncate ${
                                      n.completed ? 'line-through text-white/45' : 'text-white/88'
                                    }`}
                                  >
                                    {n.text}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                        {msg.resultData?.kind === 'web_sources' &&
                          msg.resultData.sources &&
                          msg.resultData.sources.length > 0 && (
                            <div className="mt-2.5 border-t border-emerald-400/18 pt-2">
                              <div className="mb-1.5 flex items-center gap-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-emerald-300/85 uppercase">
                                <Globe className="h-2.5 w-2.5" />
                                <span>Sources</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {msg.resultData.sources.map((src, idx) => (
                                  <a
                                    key={`${src.url}-${idx}`}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={src.snippet || src.title}
                                    className="inline-flex max-w-full items-center gap-1 rounded-md border border-emerald-400/28 bg-emerald-500/[0.08] px-2 py-0.5 text-[10px] text-emerald-100/90 transition-colors hover:border-emerald-300/60 hover:bg-emerald-500/20 hover:text-white"
                                  >
                                    <span className="max-w-[170px] truncate">
                                      {getSourceChipLabel(src)}
                                    </span>
                                    <ExternalLink className="h-2.5 w-2.5 shrink-0 text-emerald-300/80" />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}

                        {isResearchResponse && perplexityQuery && (
                          <div
                            className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 ${
                              hasWebSources ? 'pt-1.5' : 'border-t border-cyan-400/20 pt-2'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => openInPerplexity(perplexityQuery)}
                              title={`Verify in Perplexity: "${perplexityQuery}"`}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/12 px-2.5 py-1 font-mono text-[9.5px] font-semibold tracking-[0.06em] text-cyan-100 transition-colors hover:border-crimson/60 hover:bg-crimson/20 hover:text-white"
                            >
                              <Search className="h-3 w-3 shrink-0 text-cyan-300" />
                              <span>Open in Perplexity</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-80" />
                            </button>
                          </div>
                        )}
                      </div>
                      )}

                      {/* Metadata row + Copy & Replay buttons for ULTRON replies */}
                      <div
                        className={`mt-1 flex items-center gap-2 px-1 ${
                          isUser ? 'flex-row-reverse' : 'flex-row'
                        }`}
                      >
                        <span className="inline-flex flex-wrap items-center gap-1.5 font-mono text-[9px] text-white/32">
                          {isUser ? (
                            'YOU'
                          ) : (
                            <>
                              {msg.agentRole && (
                                <span
                                  className={`rounded border px-1.5 py-[1px] font-mono text-[8px] font-semibold tracking-[0.12em] uppercase ${getAgentBadgeClass(msg.agentRole)}`}
                                >
                                  {msg.agentRole}
                                </span>
                              )}
                              {(() => {
                                const rawModel = msg.modelUsed?.trim() ?? ''
                                const isGroq = rawModel.startsWith('groq')
                                const isGroqFallback = isGroq && /\bfallback\b/i.test(rawModel)
                                const cleanedGroq = rawModel.replace(/\s*·\s*fallback$/i, '')
                                const isCustomVault =
                                  !isGroq &&
                                  (rawModel.startsWith('openrouter ·') ||
                                    rawModel.startsWith('anthropic ·') ||
                                    rawModel.startsWith('deepseek ·') ||
                                    rawModel.startsWith('custom ·'))
                                const displayModel = cleanedGroq.startsWith('groq · ')
                                  ? cleanedGroq
                                  : cleanedGroq.startsWith('groq-')
                                    ? `groq · ${cleanedGroq.slice('groq-'.length)}`
                                    : rawModel.replace(/^gemini-/, '')

                                return (
                                  <span className="inline-flex flex-wrap items-center gap-1.5">
                                    <span>ULTRON</span>
                                    {displayModel && (
                                      <span
                                        className={
                                          isGroq
                                            ? 'rounded border border-amber-400/35 bg-amber-500/12 px-1.5 py-[1px] text-amber-200/95'
                                            : isCustomVault
                                              ? 'rounded border border-cyan-400/35 bg-cyan-500/12 px-1.5 py-[1px] text-cyan-200/95'
                                              : undefined
                                        }
                                      >
                                        {isGroq || isCustomVault ? displayModel : `· ${displayModel}`}
                                      </span>
                                    )}
                                    {isGroqFallback && (
                                      <span
                                        title="Gemini timed out or hit a transient error — answered via Groq fallback"
                                        className="rounded border border-amber-300/30 bg-amber-500/[0.08] px-1.5 py-[1px] font-mono text-[8px] tracking-[0.08em] text-amber-200/85 lowercase"
                                      >
                                        groq fallback
                                      </span>
                                    )}
                                  </span>
                                )
                              })()}
                            </>
                          )}{' '}
                          · {formatTime(msg.timestamp)}
                        </span>

                        {!isUser && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg.id, msg.text)}
                              aria-label="Copy reply"
                              title={isCopied ? 'Copied!' : 'Copy reply'}
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-transparent text-white/40 transition-colors hover:border-crimson/35 hover:bg-crimson/12 hover:text-white"
                            >
                              {isCopied ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => void onReplayMessage(msg.id, replayText)}
                              aria-label={isReplaying ? 'Stop replay' : 'Replay reply'}
                              title={isReplaying ? 'Stop speaking' : 'Replay reply'}
                              className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border transition-colors ${
                                isReplaying
                                  ? 'border-crimson/60 bg-crimson/25 text-crimson-core'
                                  : 'border-transparent text-white/40 hover:border-crimson/35 hover:bg-crimson/12 hover:text-white'
                              }`}
                            >
                              {isReplaying ? (
                                <Square className="h-2.5 w-2.5 fill-current" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
              <div ref={endRef} />
            </div>

            {/* Quiet text command input inside Memory drawer */}
            <form
              onSubmit={handleSubmit}
              className="safe-bottom flex items-center gap-2 border-t border-white/8 px-4 pt-3"
            >
              <input
                id="memory-text-input"
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  assistantState === 'THINKING'
                    ? 'Thinking...'
                    : 'Type a command to ULTRON...'
                }
                className="flex-1 rounded-xl border border-white/12 bg-black/55 px-3.5 py-2.5 text-xs text-white placeholder:text-white/30 transition-colors focus:border-crimson/60 focus:outline-none focus:ring-1 focus:ring-crimson/35"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Send command"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-crimson/45 bg-crimson/20 text-white transition-all hover:bg-crimson/35 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </>
        ) : (
          <>
            {/* Add Note form */}
            <form
              onSubmit={handleAddNote}
              className="flex items-center gap-2 border-b border-white/8 px-4 py-3"
            >
              <input
                id="notes-add-input"
                type="text"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Add a note or task..."
                className="flex-1 rounded-xl border border-white/12 bg-black/55 px-3.5 py-2 text-xs text-white placeholder:text-white/30 transition-colors focus:border-crimson/60 focus:outline-none focus:ring-1 focus:ring-crimson/35"
              />
              <button
                type="submit"
                id="notes-add-btn"
                disabled={!noteDraft.trim()}
                aria-label="Add note"
                className="flex h-8.5 w-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-crimson/45 bg-crimson/20 text-white transition-all hover:bg-crimson/35 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>

            {/* Notes list */}
            <div className="ultron-scroll flex-1 space-y-2 overflow-y-auto px-4 py-4">
              {notes.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-crimson/25 bg-crimson/10 shadow-[0_0_24px_rgba(255,26,53,0.18)]">
                    <CheckSquare className="h-5 w-5 text-crimson-core/85" />
                  </div>
                  <p className="text-sm font-medium text-white/75">No notes yet</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-white/40">
                    Type above or say “Ultron note likho: kal C lab file submit karni hai”.
                  </p>
                </div>
              ) : (
                notes.map((note) => (
                  <div
                    key={note.id}
                    className={`group flex items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
                      note.completed
                        ? 'border-white/8 bg-white/[0.025]'
                        : 'border-crimson/20 bg-crimson/[0.06] hover:border-crimson/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleNote(note.id)}
                      aria-label={note.completed ? 'Mark note pending' : 'Mark note completed'}
                      className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 cursor-pointer items-center justify-center rounded border transition-colors ${
                        note.completed
                          ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-300'
                          : 'border-white/25 bg-black/50 text-transparent hover:border-crimson-bright'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </button>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`whitespace-pre-wrap break-words text-xs leading-relaxed ${
                          note.completed ? 'line-through text-white/42' : 'text-white/92'
                        }`}
                      >
                        {note.text}
                      </p>
                      <span className="mt-0.5 block font-mono text-[9px] text-white/30">
                        {formatTime(note.createdAt)}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => void handleCopy(`note:${note.id}`, note.text)}
                        aria-label="Copy note"
                        title={copiedId === `note:${note.id}` ? 'Copied!' : 'Copy note'}
                        className="cursor-pointer rounded p-1 text-white/35 transition-colors hover:bg-white/10 hover:text-white"
                      >
                        {copiedId === `note:${note.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteNote(note.id)}
                        aria-label="Delete note"
                        className="cursor-pointer rounded p-1 text-white/35 transition-colors hover:bg-crimson/20 hover:text-crimson-bright"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer actions */}
            {notes.length > 0 && (
              <div className="safe-bottom flex items-center gap-2 border-t border-white/8 px-4 pt-3">
                {completedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onClearNotes('completed')}
                    className="flex-1 cursor-pointer rounded-xl border border-white/12 bg-white/5 px-3 py-2 text-[11px] font-medium text-white/75 transition-colors hover:border-crimson/45 hover:text-white"
                  >
                    Clear Done ({completedCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onClearNotes('all')}
                  className="flex-1 cursor-pointer rounded-xl border border-crimson/35 bg-crimson/12 px-3 py-2 text-[11px] font-medium text-crimson-core transition-colors hover:border-crimson-bright hover:bg-crimson/25 hover:text-white"
                >
                  Clear All ({notes.length})
                </button>
              </div>
            )}
          </>
        )}
      </aside>
    </>
  )
}

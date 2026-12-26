import React, { useEffect, useRef, useState } from 'react'
import { ExternalLink, Send, Timer, Trash2, X } from 'lucide-react'
import type { AssistantState, ChatMessage } from '../types/ultron'

interface MemoryDrawerProps {
  open: boolean
  messages: ChatMessage[]
  assistantState: AssistantState
  onClose: () => void
  onSendText: (text: string) => void
  onClearMemory: () => void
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

export const MemoryDrawer: React.FC<MemoryDrawerProps> = ({
  open,
  messages,
  assistantState,
  onClose,
  onSendText,
  onClearMemory,
}) => {
  const [draft, setDraft] = useState('')
  const endRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [open, messages.length])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed) return
    onSendText(trimmed)
    setDraft('')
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
        aria-label="Conversation History"
        aria-hidden={!open}
        className={`glass-obsidian fixed inset-y-0 right-0 z-50 flex w-full max-w-[390px] flex-col border-l border-crimson/22 transition-[transform,visibility] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          open
            ? 'visible translate-x-0 pointer-events-auto'
            : 'invisible translate-x-full pointer-events-none'
        }`}
      >
        {/* Header */}
        <div className="safe-top flex items-center justify-between border-b border-white/8 px-5 pb-4">
          <div>
            <h2 className="font-display text-sm font-semibold tracking-[0.26em] text-white uppercase">
              Memory
            </h2>
            <p className="mt-0.5 text-[11px] text-white/45">
              Last 12 turns sent as Gemini context
            </p>
          </div>
          <div className="flex items-center gap-2">
            {messages.length > 0 && (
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
              aria-label="Close conversation memory"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/70 transition-colors hover:border-crimson/50 hover:bg-crimson/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Messages list */}
        <div className="ultron-scroll flex-1 space-y-3.5 overflow-y-auto px-5 py-5">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center px-4">
              <div className="h-12 w-12 rounded-full border border-crimson/25 bg-crimson/10 flex items-center justify-center mb-3 shadow-[0_0_24px_rgba(255,26,53,0.18)]">
                <span className="h-3 w-3 rounded-full bg-crimson/80" />
              </div>
              <p className="text-sm font-medium text-white/75">No memory logged yet</p>
              <p className="mt-1.5 text-xs leading-relaxed text-white/40">
                Press <span className="font-mono text-white/65">Space</span> or tap the orb to speak, e.g. “YouTube pe lofi beats chalao” or “5 minute ka timer lagao”.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user'
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                      isUser
                        ? 'border border-white/12 bg-white/[0.08] text-white/95 rounded-br-sm'
                        : 'border border-crimson/24 bg-crimson/[0.1] text-rose-50 rounded-bl-sm'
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
                  </div>
                  <span className="mt-1 px-1 font-mono text-[9px] text-white/32">
                    {isUser ? 'YOU' : `ULTRON${msg.modelUsed ? ` · ${msg.modelUsed.replace('gemini-', '')}` : ''}`}{' '}
                    · {formatTime(msg.timestamp)}
                  </span>
                </div>
              )
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Optional quiet text input kept inside drawer so main orb stays clutter-free */}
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
      </aside>
    </>
  )
}

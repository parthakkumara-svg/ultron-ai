import React from 'react'
import { Gamepad2, Mail, PlaySquare, StickyNote, Timer } from 'lucide-react'

interface QuickShortcutsProps {
  pendingNotesCount: number
  onYouTube: () => void
  onTimer25m: () => void
  onUnreadEmails: () => void
  onOpenNotes: () => void
  onOpenGameBuilder?: () => void
}

export const QuickShortcuts: React.FC<QuickShortcutsProps> = ({
  pendingNotesCount,
  onYouTube,
  onTimer25m,
  onUnreadEmails,
  onOpenNotes,
  onOpenGameBuilder,
}) => {
  const pillClass =
    'group inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-white/12 bg-[#120406]/78 px-3 py-1.5 text-[11px] font-medium text-white/78 backdrop-blur-md transition-all duration-200 hover:border-crimson/55 hover:bg-crimson/16 hover:text-white hover:shadow-[0_0_16px_rgba(255,26,53,0.25)] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-crimson/60'

  return (
    <nav
      aria-label="Quick shortcuts"
      className="flex max-w-full flex-wrap items-center justify-center gap-2"
    >
      <button
        type="button"
        id="quick-youtube-btn"
        onClick={onYouTube}
        className={pillClass}
      >
        <PlaySquare className="h-3.5 w-3.5 text-crimson-core transition-transform duration-200 group-hover:scale-110" />
        <span>YouTube</span>
      </button>

      <button
        type="button"
        id="quick-timer-btn"
        onClick={onTimer25m}
        className={pillClass}
      >
        <Timer className="h-3.5 w-3.5 text-crimson-core transition-transform duration-200 group-hover:scale-110" />
        <span>Timer 25m</span>
      </button>

      <button
        type="button"
        id="quick-emails-btn"
        onClick={onUnreadEmails}
        className={pillClass}
      >
        <Mail className="h-3.5 w-3.5 text-crimson-core transition-transform duration-200 group-hover:scale-110" />
        <span>Unread Emails</span>
      </button>

      <button
        type="button"
        id="quick-notes-btn"
        onClick={onOpenNotes}
        className={pillClass}
      >
        <StickyNote className="h-3.5 w-3.5 text-crimson-core transition-transform duration-200 group-hover:scale-110" />
        <span>Notes</span>
        {pendingNotesCount > 0 && (
          <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-crimson/85 px-1 font-mono text-[9px] font-semibold text-white">
            {pendingNotesCount > 99 ? '99+' : pendingNotesCount}
          </span>
        )}
      </button>

      {onOpenGameBuilder && (
        <button
          type="button"
          id="quick-game-builder-btn"
          onClick={onOpenGameBuilder}
          className={pillClass}
        >
          <Gamepad2 className="h-3.5 w-3.5 text-cyan-300 transition-transform duration-200 group-hover:scale-110" />
          <span>Game Builder</span>
        </button>
      )}
    </nav>
  )
}

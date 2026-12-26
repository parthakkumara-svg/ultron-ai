import React from 'react'
import { MessageSquareText, Settings } from 'lucide-react'

interface TopBarProps {
  messageCount: number
  hasGeminiKey: boolean
  wakeWordEnabled: boolean
  onToggleMemory: () => void
  onToggleSettings: () => void
  memoryOpen: boolean
  settingsOpen: boolean
}

export const TopBar: React.FC<TopBarProps> = ({
  messageCount,
  hasGeminiKey,
  wakeWordEnabled,
  onToggleMemory,
  onToggleSettings,
  memoryOpen,
  settingsOpen,
}) => {
  return (
    <header className="safe-top fixed inset-x-0 top-0 z-40 flex items-center justify-between px-5 sm:px-8 pointer-events-none">
      <div className="relative z-10 pointer-events-auto flex items-center gap-3">
        <span
          className="h-2 w-2 rounded-full bg-crimson shadow-[0_0_12px_#ff1a35]"
          aria-hidden="true"
        />
        <h1
          className="font-display text-sm sm:text-[15px] font-semibold tracking-[0.42em] text-white/90 select-none"
          style={{ textShadow: '0 0 18px rgba(255, 26, 53, 0.45)' }}
        >
          ULTRON
        </h1>
        {wakeWordEnabled && (
          <span className="hidden sm:inline-flex items-center rounded-full border border-crimson/25 bg-crimson/10 px-2.5 py-0.5 font-mono text-[10px] tracking-[0.16em] text-crimson-core/90 uppercase">
            Wake Armed
          </span>
        )}
      </div>

      <div className="relative z-20 pointer-events-auto flex items-center gap-2.5">
        <button
          type="button"
          id="toggle-memory-btn"
          onClick={(e) => {
            e.stopPropagation()
            onToggleMemory()
          }}
          aria-label="Toggle conversation memory"
          aria-expanded={memoryOpen}
          aria-controls="memory-drawer"
          className={`relative z-10 pointer-events-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border backdrop-blur-md transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-crimson/70 ${
            memoryOpen
              ? 'border-crimson/70 bg-crimson/20 text-white shadow-[0_0_18px_rgba(255,26,53,0.35)]'
              : 'border-white/10 bg-[#120406]/70 text-white/75 hover:border-crimson/45 hover:bg-crimson/10 hover:text-white'
          }`}
        >
          <MessageSquareText className="pointer-events-none h-[18px] w-[18px]" />
          {messageCount > 0 && (
            <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-crimson px-1 font-mono text-[9px] font-semibold text-white shadow-[0_0_10px_rgba(255,26,53,0.7)]">
              {messageCount > 99 ? '99+' : messageCount}
            </span>
          )}
        </button>

        <button
          type="button"
          id="toggle-settings-btn"
          onClick={(e) => {
            e.stopPropagation()
            onToggleSettings()
          }}
          aria-label="Open settings drawer"
          aria-expanded={settingsOpen}
          aria-controls="settings-drawer"
          title="Settings"
          className={`group relative z-10 pointer-events-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border backdrop-blur-md transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-crimson/70 ${
            settingsOpen
              ? 'border-crimson/70 bg-crimson/20 text-white shadow-[0_0_18px_rgba(255,26,53,0.35)]'
              : 'border-white/10 bg-[#120406]/70 text-white/75 hover:border-crimson/45 hover:bg-crimson/10 hover:text-white'
          }`}
        >
          <Settings className="pointer-events-none h-[18px] w-[18px] transition-transform duration-300 group-hover:rotate-45" />
          {!hasGeminiKey && (
            <span
              className="pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full bg-crimson shadow-[0_0_8px_#ff1a35]"
              aria-hidden="true"
            />
          )}
        </button>
      </div>
    </header>
  )
}

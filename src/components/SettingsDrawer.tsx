import React, { useState } from 'react'
import {
  Eye,
  EyeOff,
  KeyRound,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import { LANGUAGE_LABELS } from '../constants/defaults'
import type { WakeStatus } from '../hooks/useUltronEngine'
import type { LanguageMode, TonePreset, UltronSettings } from '../types/ultron'

interface SettingsDrawerProps {
  open: boolean
  settings: UltronSettings
  messageCount: number
  wakeStatus: WakeStatus
  onClose: () => void
  onUpdate: (patch: Partial<UltronSettings>) => void
  onResetPrompt: () => void
  onClearMemory: () => void
}

const LANGUAGE_OPTIONS: LanguageMode[] = ['hinglish', 'english', 'hindi']
const TONE_OPTIONS: Array<{ id: TonePreset; label: string; desc: string }> = [
  { id: 'casual', label: 'Smart / Casual', desc: 'Witty & punchy' },
  { id: 'formal', label: 'Formal', desc: 'Composed & exact' },
]

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  settings,
  messageCount,
  wakeStatus,
  onClose,
  onUpdate,
  onResetPrompt,
  onClearMemory,
}) => {
  const [showGeminiKey, setShowGeminiKey] = useState(false)
  const [showElevenKey, setShowElevenKey] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true)
      window.setTimeout(() => setConfirmClear(false), 3500)
      return
    }
    onClearMemory()
    setConfirmClear(false)
  }

  return (
    <>
      {/* Subtle backdrop overlay */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 z-[45] bg-black/55 backdrop-blur-[2px] transition-opacity duration-300 ${
          open
            ? 'visible opacity-100 pointer-events-auto'
            : 'invisible opacity-0 pointer-events-none'
        }`}
      />

      <aside
        id="settings-drawer"
        aria-label="ULTRON Settings"
        aria-hidden={!open}
        className={`glass-obsidian fixed inset-y-0 right-0 z-50 flex w-full max-w-[400px] flex-col border-l border-crimson/22 transition-[transform,visibility] duration-350 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          open
            ? 'visible translate-x-0 pointer-events-auto'
            : 'invisible translate-x-full pointer-events-none'
        }`}
      >
        {/* Header */}
        <div className="safe-top flex items-center justify-between border-b border-white/8 px-6 pb-4">
          <div>
            <h2 className="font-display text-sm font-semibold tracking-[0.26em] text-white uppercase">
              Settings
            </h2>
            <p className="mt-0.5 text-[11px] text-white/45">
              Keys & preferences persist in localStorage
            </p>
          </div>
          <button
            type="button"
            id="close-settings-btn"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/70 transition-colors hover:border-crimson/50 hover:bg-crimson/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="ultron-scroll flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* API Keys Section */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 text-[11px] font-medium tracking-[0.2em] text-crimson-core/90 uppercase">
              <KeyRound className="h-3.5 w-3.5" />
              <span>API Credentials</span>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="gemini-api-key"
                className="block text-xs font-medium text-white/80"
              >
                Gemini API Key
              </label>
              <div className="relative">
                <input
                  id="gemini-api-key"
                  type={showGeminiKey ? 'text' : 'password'}
                  value={settings.geminiApiKey}
                  onChange={(e) => onUpdate({ geminiApiKey: e.target.value })}
                  placeholder="AIzaSy..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-xl border border-white/12 bg-black/55 py-2.5 pl-3.5 pr-10 font-mono text-xs text-white placeholder:text-white/25 transition-colors focus:border-crimson/65 focus:outline-none focus:ring-1 focus:ring-crimson/40"
                />
                <button
                  type="button"
                  onClick={() => setShowGeminiKey((v) => !v)}
                  aria-label={showGeminiKey ? 'Hide Gemini API key' : 'Show Gemini API key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-white/45 transition-colors hover:text-white"
                >
                  {showGeminiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-[10px] text-white/38">
                Uses <span className="font-mono text-white/55">gemini-2.5-flash</span> with automatic fallback to{' '}
                <span className="font-mono text-white/55">gemini-2.0-flash</span>.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="elevenlabs-api-key"
                className="block text-xs font-medium text-white/80"
              >
                ElevenLabs API Key
              </label>
              <div className="relative">
                <input
                  id="elevenlabs-api-key"
                  type={showElevenKey ? 'text' : 'password'}
                  value={settings.elevenLabsApiKey}
                  onChange={(e) => onUpdate({ elevenLabsApiKey: e.target.value })}
                  placeholder="sk_..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-xl border border-white/12 bg-black/55 py-2.5 pl-3.5 pr-10 font-mono text-xs text-white placeholder:text-white/25 transition-colors focus:border-crimson/65 focus:outline-none focus:ring-1 focus:ring-crimson/40"
                />
                <button
                  type="button"
                  onClick={() => setShowElevenKey((v) => !v)}
                  aria-label={showElevenKey ? 'Hide ElevenLabs API key' : 'Show ElevenLabs API key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-white/45 transition-colors hover:text-white"
                >
                  {showElevenKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="elevenlabs-voice-id"
                className="flex items-center gap-1.5 text-xs font-medium text-white/80"
              >
                <Volume2 className="h-3.5 w-3.5 text-white/50" />
                ElevenLabs Voice ID
              </label>
              <input
                id="elevenlabs-voice-id"
                type="text"
                value={settings.elevenLabsVoiceId}
                onChange={(e) => onUpdate({ elevenLabsVoiceId: e.target.value })}
                placeholder="e.g. JBFqnCBsd6RMkjVDRZzb"
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-xl border border-white/12 bg-black/55 px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-white/25 transition-colors focus:border-crimson/65 focus:outline-none focus:ring-1 focus:ring-crimson/40"
              />
              <p className="text-[10px] text-white/38">
                Model: <span className="font-mono text-white/55">eleven_multilingual_v2</span> · Auto-falls back to browser speech if unset or out of quota.
              </p>
            </div>
          </section>

          <hr className="border-white/8" />

          {/* Voice & Language Controls */}
          <section className="space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="language-mode-select"
                className="block text-xs font-medium text-white/80"
              >
                Language Mode
              </label>
              <select
                id="language-mode-select"
                value={settings.languageMode}
                onChange={(e) => onUpdate({ languageMode: e.target.value as LanguageMode })}
                className="w-full cursor-pointer rounded-xl border border-white/12 bg-[#0f0305] px-3.5 py-2.5 text-xs text-white transition-colors focus:border-crimson/65 focus:outline-none focus:ring-1 focus:ring-crimson/40"
              >
                {LANGUAGE_OPTIONS.map((mode) => (
                  <option key={mode} value={mode} className="bg-[#0d0305] text-white">
                    {LANGUAGE_LABELS[mode].title} — {LANGUAGE_LABELS[mode].subtitle}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-white/80">Tone Preset</span>
              <div className="grid grid-cols-2 gap-2.5">
                {TONE_OPTIONS.map((option) => {
                  const active = settings.tonePreset === option.id
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => onUpdate({ tonePreset: option.id })}
                      aria-pressed={active}
                      className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-all ${
                        active
                          ? 'border-crimson/70 bg-crimson/20 text-white shadow-[0_0_16px_rgba(255,26,53,0.22)]'
                          : 'border-white/10 bg-white/[0.03] text-white/65 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-medium">{option.label}</div>
                      <div className="mt-0.5 text-[10px] opacity-70">{option.desc}</div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Wake Word Toggle */}
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
              <div className="pr-3">
                <div className="text-xs font-medium text-white/90">
                  Wake Word (“Hey Ultron”)
                </div>
                <div className="mt-0.5 text-[10px] text-white/45">
                  {wakeStatus === 'armed'
                    ? 'Continuous listener active'
                    : wakeStatus === 'unavailable'
                      ? 'Unavailable in this browser'
                      : 'Fuzzy match activates command mic'}
                </div>
              </div>
              <button
                type="button"
                id="wake-word-toggle"
                role="switch"
                aria-checked={settings.wakeWordEnabled}
                onClick={() => onUpdate({ wakeWordEnabled: !settings.wakeWordEnabled })}
                className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ${
                  settings.wakeWordEnabled
                    ? 'border-crimson-bright bg-crimson/80 shadow-[0_0_12px_rgba(255,26,53,0.5)]'
                    : 'border-white/20 bg-white/10'
                }`}
              >
                <span
                  className={`block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform duration-200 ${
                    settings.wakeWordEnabled ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          </section>

          <hr className="border-white/8" />

          {/* System Prompt */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="system-prompt-textarea"
                className="text-xs font-medium text-white/80"
              >
                System Prompt
              </label>
              <button
                type="button"
                onClick={onResetPrompt}
                className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-medium text-crimson-core/85 transition-colors hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                Reset Default
              </button>
            </div>
            <textarea
              id="system-prompt-textarea"
              rows={7}
              value={settings.systemPrompt}
              onChange={(e) => onUpdate({ systemPrompt: e.target.value })}
              className="ultron-scroll w-full resize-none rounded-xl border border-white/12 bg-black/55 px-3.5 py-2.5 text-[11px] leading-relaxed text-white/90 placeholder:text-white/25 transition-colors focus:border-crimson/65 focus:outline-none focus:ring-1 focus:ring-crimson/40"
            />
          </section>

          {/* Local privacy note */}
          <div className="flex items-start gap-2.5 rounded-xl border border-white/8 bg-white/[0.025] px-3.5 py-2.5 text-[10px] leading-relaxed text-white/48">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-crimson-core/80" />
            <span>
              Zero hardcoded keys. All credentials remain locally in your browser&apos;s{' '}
              <span className="font-mono text-white/65">localStorage</span> and are sent directly to Gemini and ElevenLabs.
            </span>
          </div>
        </div>

        {/* Footer with Clear Memory */}
        <div className="safe-bottom border-t border-white/8 px-6 pt-4">
          <button
            type="button"
            id="settings-clear-memory-btn"
            onClick={handleClearClick}
            className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition-all ${
              confirmClear
                ? 'border-crimson-bright bg-crimson/30 text-white shadow-[0_0_20px_rgba(255,26,53,0.35)]'
                : 'border-crimson/30 bg-crimson/10 text-crimson-core hover:border-crimson/60 hover:bg-crimson/20 hover:text-white'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>
              {confirmClear
                ? 'Click again to confirm clearing memory'
                : `Clear Memory (${messageCount} messages)`}
            </span>
          </button>
        </div>
      </aside>
    </>
  )
}

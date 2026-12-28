import React, { useState } from 'react'
import {
  BookOpen,
  Calendar,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Mic,
  PlaySquare,
  Plug,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import { AgentBrainsSettings } from './AgentBrainsSettings'
import { AgentSkillsPanel } from './AgentSkillsPanel'
import { LocalBridgePanel } from './LocalBridgePanel'
import { LANGUAGE_LABELS } from '../constants/defaults'
import type { WakeStatus } from '../hooks/useUltronEngine'
import type { VoiceLockLastMatch, VoiceLockStatus } from '../services/voiceLock'
import type {
  GoogleAuthSession,
  LanguageMode,
  TonePreset,
  UltronSettings,
} from '../types/ultron'

interface SettingsDrawerProps {
  open: boolean
  settings: UltronSettings
  messageCount: number
  wakeStatus: WakeStatus
  testingVoice: boolean
  voiceLockStatus: VoiceLockStatus
  voiceLockChecking: boolean
  voiceLockEnrolling: boolean
  voiceLockEnrollProgress: {
    current: number
    total: number
    phase: 'recording' | 'uploading'
  } | null
  voiceLockLastMatch: VoiceLockLastMatch | null
  googleSession: GoogleAuthSession | null
  googleAuthLoading: boolean
  googleAuthError: string | null
  onClose: () => void
  onUpdate: (patch: Partial<UltronSettings>) => void
  onResetPrompt: () => void
  onClearMemory: () => void
  onTestVoice: () => void
  onRefreshVoiceLock: () => void
  onEnrollVoice: () => void
  onResetVoice: () => void
  onConnectGoogle: () => void
  onDisconnectGoogle: () => void
  activeTab?: SettingsTabId
  onTabChange?: (tab: SettingsTabId) => void
}

export type SettingsTabId =
  | 'api-keys'
  | 'voice-speech'
  | 'google-workspace'
  | 'local-bridge'
  | 'voiceprint-lock'
  | 'agent-brains'
  | 'agent-skills'
  | 'system-prompt'
  | 'memory'

interface NavItem {
  id: SettingsTabId
  label: string
  category: string
  title: string
  description: string
  icon: React.FC<{ className?: string }>
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'CORE',
    items: [
      {
        id: 'api-keys',
        label: 'API Keys',
        category: 'CORE',
        title: 'API Keys',
        description: 'Connect your Gemini and ElevenLabs credentials stored locally in your browser.',
        icon: KeyRound,
      },
      {
        id: 'voice-speech',
        label: 'Voice & Speech',
        category: 'CORE',
        title: 'Voice & Speech',
        description: 'Configure voice synthesis, language mode, tone preset, wake word, and SFX.',
        icon: Volume2,
      },
    ],
  },
  {
    label: 'INTEGRATIONS',
    items: [
      {
        id: 'google-workspace',
        label: 'Google Workspace',
        category: 'INTEGRATIONS',
        title: 'Google Workspace',
        description: 'OAuth 2.0 access for Google Calendar, YouTube Data API v3, and Gmail read-only.',
        icon: Calendar,
      },
      {
        id: 'local-bridge',
        label: 'Local Bridge',
        category: 'INTEGRATIONS',
        title: 'Local Python Bridge',
        description: 'Connect to your standalone FastAPI + FFmpeg backend running on localhost.',
        icon: Plug,
      },
    ],
  },
  {
    label: 'SECURITY',
    items: [
      {
        id: 'voiceprint-lock',
        label: 'Voiceprint Lock',
        category: 'SECURITY',
        title: 'Voiceprint Lock',
        description: 'Local biometric speaker verification powered by Resemblyzer on Windows 11.',
        icon: Fingerprint,
      },
    ],
  },
  {
    label: 'INTELLIGENCE',
    items: [
      {
        id: 'agent-brains',
        label: 'Agent Brains',
        category: 'INTELLIGENCE',
        title: 'BYOK Vault & 12-Agent Router',
        description: 'Store multiple provider keys and assign dedicated brains to Master ULTRON and all 12 blueprint agents.',
        icon: Cpu,
      },
      {
        id: 'agent-skills',
        label: 'Agent Skills',
        category: 'INTELLIGENCE',
        title: 'Agent Skills Library',
        description: 'Toggleable markdown instruction packs injected strictly into their assigned agents.',
        icon: BookOpen,
      },
      {
        id: 'system-prompt',
        label: 'System Prompt',
        category: 'INTELLIGENCE',
        title: 'System Prompt',
        description: 'Shape ULTRON’s persona, speaking rhythm, and action protocol instructions.',
        icon: Sparkles,
      },
      {
        id: 'memory',
        label: 'Memory',
        category: 'INTELLIGENCE',
        title: 'Conversation Memory',
        description: 'Manage stored chat history sent as rolling context to Gemini.',
        icon: Database,
      },
    ],
  },
]

const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items)

const TONE_OPTIONS: Array<{ id: TonePreset; label: string; desc: string }> = [
  { id: 'casual', label: 'Smart / Casual', desc: 'Witty & punchy' },
  { id: 'formal', label: 'Formal', desc: 'Composed & exact' },
]

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  settings,
  messageCount,
  wakeStatus,
  testingVoice,
  voiceLockStatus,
  voiceLockChecking,
  voiceLockEnrolling,
  voiceLockEnrollProgress,
  voiceLockLastMatch,
  googleSession,
  googleAuthLoading,
  googleAuthError,
  onClose,
  onUpdate,
  onResetPrompt,
  onClearMemory,
  onTestVoice,
  onRefreshVoiceLock,
  onEnrollVoice,
  onResetVoice,
  onConnectGoogle,
  onDisconnectGoogle,
  activeTab: controlledTab,
  onTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<SettingsTabId>('api-keys')
  const activeTab = controlledTab ?? internalTab
  const setActiveTab = (tab: SettingsTabId) => {
    setInternalTab(tab)
    onTabChange?.(tab)
  }
  const [showGeminiKey, setShowGeminiKey] = useState(false)
  const [showElevenKey, setShowElevenKey] = useState(false)
  const [showGroqKey, setShowGroqKey] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  const activeItem = ALL_NAV_ITEMS.find((item) => item.id === activeTab) ?? ALL_NAV_ITEMS[0]
  const hasGeminiKey = settings.geminiApiKey.trim().length > 0
  const hasElevenKey = settings.elevenLabsApiKey.trim().length > 0
  const hasGroqKey = settings.groqApiKey.trim().length > 0
  const vaultCount = settings.apiKeyVault?.length ?? 0
  const activeSkillsCount = (settings.agentSkills ?? []).filter((s) => s.enabled).length

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true)
      window.setTimeout(() => setConfirmClear(false), 3500)
      return
    }
    onClearMemory()
    setConfirmClear(false)
  }

  const renderTabBadge = (tabId: SettingsTabId) => {
    if (tabId === 'api-keys' && !hasGeminiKey) {
      return (
        <span
          className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-crimson shadow-[0_0_8px_#ff1a35]"
          aria-hidden="true"
        />
      )
    }
    if (tabId === 'google-workspace' && googleSession) {
      return (
        <span
          className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]"
          aria-hidden="true"
        />
      )
    }
    if (tabId === 'voiceprint-lock' && voiceLockStatus.online) {
      return (
        <span
          className={`ml-auto h-1.5 w-1.5 shrink-0 rounded-full ${
            voiceLockStatus.enrolled ? 'bg-emerald-400' : 'bg-amber-400'
          }`}
          aria-hidden="true"
        />
      )
    }
    if (tabId === 'agent-brains' && vaultCount > 0) {
      return (
        <span className="ml-auto rounded-full border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] text-white/60">
          {vaultCount}
        </span>
      )
    }
    if (tabId === 'agent-skills') {
      return (
        <span className="ml-auto rounded-full border border-emerald-400/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] text-emerald-200/85">
          {activeSkillsCount}
        </span>
      )
    }
    if (tabId === 'memory' && messageCount > 0) {
      return (
        <span className="ml-auto rounded-full border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] text-white/60">
          {messageCount > 99 ? '99+' : messageCount}
        </span>
      )
    }
    return null
  }

  return (
    <>
      {/* Backdrop overlay */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 z-[45] bg-black/72 backdrop-blur-sm transition-opacity duration-250 ${
          open
            ? 'visible opacity-100 pointer-events-auto'
            : 'invisible opacity-0 pointer-events-none'
        }`}
      />

      {/* Centered dashboard settings modal */}
      <div
        className={`fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-5 md:p-8 ${
          open ? 'visible pointer-events-none' : 'invisible pointer-events-none'
        }`}
      >
        <aside
          id="settings-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="ULTRON Settings"
          aria-hidden={!open}
          onClick={(e) => e.stopPropagation()}
          className={`glass-obsidian relative flex h-[min(680px,92dvh)] w-full max-w-[920px] flex-col overflow-hidden rounded-2xl border border-crimson/25 shadow-[0_32px_90px_rgba(0,0,0,0.88),0_0_50px_rgba(255,26,53,0.12)] transition-[opacity,transform,visibility] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] md:flex-row ${
            open
              ? 'visible translate-y-0 scale-100 opacity-100 pointer-events-auto'
              : 'invisible translate-y-2 scale-[0.98] opacity-0 pointer-events-none'
          }`}
        >
          {/* Desktop Fixed Left Sidebar (~224px) */}
          <nav
            aria-label="Settings categories"
            className="hidden w-[224px] shrink-0 flex-col border-r border-white/8 bg-[#080203]/92 md:flex"
          >
            {/* Sidebar header */}
            <div className="border-b border-white/8 px-5 py-5">
              <div className="flex items-center gap-2.5">
                <span
                  className="h-2 w-2 rounded-full bg-crimson shadow-[0_0_10px_#ff1a35]"
                  aria-hidden="true"
                />
                <h2 className="font-display text-xs font-semibold tracking-[0.28em] text-white uppercase">
                  Settings
                </h2>
              </div>
              <p className="mt-1.5 font-mono text-[10px] tracking-[0.06em] text-white/38">
                Local dashboard config
              </p>
            </div>

            {/* Categorized nav groups */}
            <div
              role="tablist"
              aria-orientation="vertical"
              className="ultron-scroll flex-1 space-y-5 overflow-y-auto px-3 py-4"
            >
              {NAV_GROUPS.map((group) => (
                <div key={group.label} className="space-y-1">
                  <div className="px-2.5 pb-1 font-mono text-[10px] font-medium tracking-[0.18em] text-white/35 uppercase">
                    {group.label}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon
                    const isActive = activeTab === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        id={`settings-tab-${item.id}`}
                        aria-selected={isActive}
                        aria-controls={`settings-panel-${item.id}`}
                        onClick={() => setActiveTab(item.id)}
                        className={`relative flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-all duration-150 ${
                          isActive
                            ? 'bg-crimson/16 text-white shadow-[inset_0_0_0_1px_rgba(255,44,72,0.38)]'
                            : 'text-white/58 hover:bg-white/[0.045] hover:text-white/90'
                        }`}
                      >
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-crimson shadow-[0_0_10px_#ff1a35]"
                          />
                        )}
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'text-crimson-core' : 'text-white/42'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                        {renderTabBadge(item.id)}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>

            {/* Clean sidebar footer */}
            <div className="border-t border-white/8 px-4 py-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-[10px] text-white/45">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    hasGeminiKey
                      ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]'
                      : 'bg-amber-400'
                  }`}
                />
                <span className="truncate font-mono">
                  {hasGeminiKey ? 'Keys stored locally' : 'Gemini key required'}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-white/65 transition-colors hover:border-crimson/45 hover:bg-crimson/12 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close</span>
              </button>
            </div>
          </nav>

          {/* Right Content Pane (full-width on mobile with top tabs) */}
          <div className="flex min-w-0 flex-1 flex-col bg-[#0c0204]/72">
            {/* Pane Header */}
            <div className="flex items-start justify-between gap-4 border-b border-white/8 px-5 py-4 md:px-8 md:py-5">
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-medium tracking-[0.2em] text-crimson-core/90 uppercase">
                  {activeItem.category}
                </div>
                <h3 className="mt-0.5 font-display text-sm font-semibold tracking-[0.14em] text-white uppercase md:text-[15px]">
                  {activeItem.title}
                </h3>
                <p className="mt-1 hidden text-xs text-white/48 sm:block">
                  {activeItem.description}
                </p>
              </div>
              <button
                type="button"
                id="close-settings-btn"
                onClick={onClose}
                aria-label="Close settings"
                className="flex h-8.5 w-8.5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-white/70 transition-colors hover:border-crimson/55 hover:bg-crimson/18 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Mobile horizontal scrollable tab strip */}
            <div
              role="tablist"
              aria-label="Settings sections"
              className="ultron-no-scrollbar flex gap-1.5 overflow-x-auto border-b border-white/8 bg-[#080203]/70 px-3 py-2.5 md:hidden"
            >
              {ALL_NAV_ITEMS.map((item) => {
                const Icon = item.icon
                const isActive = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? 'border-crimson/65 bg-crimson/20 text-white'
                        : 'border-white/10 bg-white/[0.03] text-white/60 hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-3 w-3 ${isActive ? 'text-crimson-core' : 'text-white/45'}`}
                    />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>

            {/* Active Tab Body */}
            <div
              id={`settings-panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`settings-tab-${activeTab}`}
              className="ultron-scroll flex-1 overflow-y-auto px-5 py-5 md:px-8 md:py-6"
            >
              {/* CORE → API Keys */}
              {activeTab === 'api-keys' && (
                <div className="max-w-xl space-y-5">
                  <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-2 md:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="gemini-api-key"
                        className="block text-xs font-semibold text-white/90"
                      >
                        Gemini API Key
                      </label>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] ${
                          hasGeminiKey
                            ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                            : 'border-amber-400/30 bg-amber-500/10 text-amber-200/85'
                        }`}
                      >
                        {hasGeminiKey ? 'Configured' : 'Required'}
                      </span>
                    </div>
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
                    <p className="text-[11px] leading-relaxed text-white/42">
                      Primary model:{' '}
                      <span className="font-mono text-white/65">gemini-3.5-flash-lite</span> · Auto-switches to Flash fallbacks on HTTP 429/503.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-2 md:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="elevenlabs-api-key"
                        className="block text-xs font-semibold text-white/90"
                      >
                        ElevenLabs API Key
                      </label>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] ${
                          hasElevenKey
                            ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                            : 'border-white/12 bg-white/[0.04] text-white/45'
                        }`}
                      >
                        {hasElevenKey ? 'Configured' : 'Optional'}
                      </span>
                    </div>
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
                        aria-label={
                          showElevenKey ? 'Hide ElevenLabs API key' : 'Show ElevenLabs API key'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-white/45 transition-colors hover:text-white"
                      >
                        {showElevenKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="text-[11px] leading-relaxed text-white/42">
                      Powers studio multilingual speech synthesis. Falls back automatically to browser speech if unset or out of quota.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-2 md:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="groq-api-key"
                        className="block text-xs font-semibold text-white/90"
                      >
                        Groq API Key (Fast Router)
                      </label>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] ${
                          hasGroqKey
                            ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                            : 'border-white/12 bg-white/[0.04] text-white/45'
                        }`}
                      >
                        {hasGroqKey ? 'Configured' : 'Optional'}
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        id="groq-api-key"
                        type={showGroqKey ? 'text' : 'password'}
                        value={settings.groqApiKey}
                        onChange={(e) => onUpdate({ groqApiKey: e.target.value })}
                        placeholder="gsk_..."
                        autoComplete="off"
                        spellCheck={false}
                        className="w-full rounded-xl border border-white/12 bg-black/55 py-2.5 pl-3.5 pr-10 font-mono text-xs text-white placeholder:text-white/25 transition-colors focus:border-crimson/65 focus:outline-none focus:ring-1 focus:ring-crimson/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGroqKey((v) => !v)}
                        aria-label={showGroqKey ? 'Hide Groq API key' : 'Show Groq API key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-white/45 transition-colors hover:text-white"
                      >
                        {showGroqKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="text-[11px] leading-relaxed text-white/42">
                      Optional multi-engine key for ultra-fast <span className="font-mono text-white/65">GENERAL</span> routing and automatic failover if Gemini hits a rate limit.
                    </p>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-xl border border-white/8 bg-black/30 px-4 py-3 text-[11px] leading-relaxed text-white/48">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-crimson-core/85" />
                    <span>
                      Zero hardcoded keys. All credentials remain locally in your browser&apos;s{' '}
                      <span className="font-mono text-white/70">localStorage</span> and are sent directly to Gemini, ElevenLabs, and Google APIs.
                    </span>
                  </div>
                </div>
              )}

              {/* CORE → Voice & Speech */}
              {activeTab === 'voice-speech' && (
                <div className="max-w-xl space-y-5">
                  <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-3 md:p-5">
                    <label
                      htmlFor="elevenlabs-voice-id"
                      className="flex items-center gap-1.5 text-xs font-semibold text-white/90"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-crimson-core/85" />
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
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <p className="text-[11px] text-white/42">
                        Model: <span className="font-mono text-white/65">eleven_multilingual_v2</span>
                      </p>
                      <button
                        type="button"
                        id="test-voice-btn"
                        onClick={onTestVoice}
                        aria-pressed={testingVoice}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-all ${
                          testingVoice
                            ? 'border-crimson-bright bg-crimson/28 text-white shadow-[0_0_16px_rgba(255,26,53,0.4)]'
                            : 'border-white/15 bg-white/[0.05] text-white/90 hover:border-crimson/55 hover:bg-crimson/18 hover:text-white'
                        }`}
                      >
                        {testingVoice ? (
                          <>
                            <Square className="h-3 w-3 fill-current" />
                            <span>Stop Voice Test</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5 text-crimson-core" />
                            <span>Test Voice</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="block text-xs font-semibold text-white/90">
                          Reply Language
                        </span>
                        <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/40">
                          {LANGUAGE_LABELS[settings.languageMode].speechLang}
                        </span>
                      </div>
                      <div
                        id="language-mode-toggle"
                        role="radiogroup"
                        aria-label="Reply Language"
                        className="grid grid-cols-3 gap-2"
                      >
                        {(['english', 'hinglish', 'hindi'] as LanguageMode[]).map((mode) => {
                          const active = settings.languageMode === mode
                          return (
                            <button
                              key={mode}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              id={`lang-toggle-${mode}`}
                              onClick={() => onUpdate({ languageMode: mode })}
                              className={`cursor-pointer rounded-xl border px-2.5 py-2 text-center transition-all ${
                                active
                                  ? 'border-crimson/70 bg-crimson/20 text-white shadow-[0_0_14px_rgba(255,26,53,0.22)]'
                                  : 'border-white/10 bg-white/[0.03] text-white/65 hover:border-white/25 hover:text-white'
                              }`}
                            >
                              <div className="text-[11px] font-semibold leading-tight">
                                {LANGUAGE_LABELS[mode].title}
                              </div>
                              <div className="mt-0.5 text-[9px] opacity-65">
                                {mode === 'english'
                                  ? 'Smoothest TTS'
                                  : mode === 'hinglish'
                                    ? 'Devanagari mix'
                                    : 'Pure Hindi'}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                      <p className="text-[10.5px] leading-relaxed text-white/42">
                        Switch to <span className="font-medium text-white/70">English</span> for crisp, stutter-free ElevenLabs playback. Hinglish auto-normalizes common Hindi words for cleaner pronunciation.
                      </p>
                    </div>

                    <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-2.5">
                      <span className="block text-xs font-semibold text-white/90">Tone Preset</span>
                      <div className="grid grid-cols-2 gap-2">
                        {TONE_OPTIONS.map((option) => {
                          const active = settings.tonePreset === option.id
                          return (
                            <button
                              key={option.id}
                              type="button"
                              onClick={() => onUpdate({ tonePreset: option.id })}
                              aria-pressed={active}
                              className={`cursor-pointer rounded-xl border px-2.5 py-2 text-left transition-all ${
                                active
                                  ? 'border-crimson/70 bg-crimson/20 text-white shadow-[0_0_14px_rgba(255,26,53,0.22)]'
                                  : 'border-white/10 bg-white/[0.03] text-white/65 hover:border-white/25 hover:text-white'
                              }`}
                            >
                              <div className="text-[11px] font-medium leading-tight">
                                {option.label}
                              </div>
                              <div className="mt-0.5 text-[9px] opacity-65">{option.desc}</div>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-white/[0.025] px-4 py-3.5">
                      <div className="pr-3">
                        <div className="text-xs font-semibold text-white/90">
                          Wake Word (“Jaago”)
                        </div>
                        <div className="mt-0.5 text-[11px] text-white/45">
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

                    <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-white/[0.025] px-4 py-3.5">
                      <div className="pr-3">
                        <div className="text-xs font-semibold text-white/90">
                          Sound Effects (SFX)
                        </div>
                        <div className="mt-0.5 text-[11px] text-white/45">
                          Subtle Web Audio chimes for wake &amp; actions
                        </div>
                      </div>
                      <button
                        type="button"
                        id="sfx-toggle"
                        role="switch"
                        aria-checked={settings.soundEffectsEnabled}
                        onClick={() =>
                          onUpdate({ soundEffectsEnabled: !settings.soundEffectsEnabled })
                        }
                        className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ${
                          settings.soundEffectsEnabled
                            ? 'border-crimson-bright bg-crimson/80 shadow-[0_0_12px_rgba(255,26,53,0.5)]'
                            : 'border-white/20 bg-white/10'
                        }`}
                      >
                        <span
                          className={`block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform duration-200 ${
                            settings.soundEffectsEnabled ? 'translate-x-5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* INTEGRATIONS → Google Workspace */}
              {activeTab === 'google-workspace' && (
                <div className="max-w-xl space-y-5">
                  <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-3 md:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="google-client-id"
                        className="block text-xs font-semibold text-white/90"
                      >
                        Google OAuth Client ID
                      </label>
                      {googleSession && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-emerald-300">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          Connected
                        </span>
                      )}
                    </div>
                    <input
                      id="google-client-id"
                      type="text"
                      value={settings.googleClientId}
                      onChange={(e) => onUpdate({ googleClientId: e.target.value })}
                      placeholder="123456789-abc.apps.googleusercontent.com"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded-xl border border-white/12 bg-black/55 px-3.5 py-2.5 font-mono text-[11px] text-white placeholder:text-white/25 transition-colors focus:border-crimson/65 focus:outline-none focus:ring-1 focus:ring-crimson/40"
                    />
                    <p className="text-[11px] leading-relaxed text-white/42">
                      Uses a same-tab OAuth redirect (no pop-ups). Add{' '}
                      <span className="font-mono text-white/65">
                        {typeof window !== 'undefined'
                          ? window.location.origin
                          : 'https://your-app.vercel.app'}
                      </span>{' '}
                      to <span className="text-white/70">Authorized redirect URIs</span> and enable Calendar, YouTube Data API v3, &amp; Gmail API in Google Cloud Console.
                    </p>
                  </div>

                  {googleSession ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/25 bg-emerald-950/20 px-4 py-3.5">
                      <div className="flex min-w-0 items-center gap-3">
                        {googleSession.picture ? (
                          <img
                            src={googleSession.picture}
                            alt={googleSession.name || googleSession.email || 'Google account'}
                            className="h-9 w-9 shrink-0 rounded-full border border-white/15 object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-emerald-400/35 bg-emerald-500/20 text-xs font-semibold text-emerald-200">
                            {(googleSession.name || googleSession.email || 'G')[0].toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-white">
                            {googleSession.name || 'Google Account'}
                          </div>
                          {googleSession.email && (
                            <div className="truncate text-[11px] text-white/55">
                              {googleSession.email}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        id="google-signout-btn"
                        onClick={onDisconnectGoogle}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white/85 transition-colors hover:border-crimson/55 hover:bg-crimson/20 hover:text-white"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign out
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      id="google-signin-btn"
                      onClick={onConnectGoogle}
                      disabled={googleAuthLoading}
                      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-crimson/50 bg-crimson/18 px-4 py-3 text-xs font-semibold text-white transition-all hover:border-crimson-bright hover:bg-crimson/28 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {googleAuthLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <LogIn className="h-4 w-4" />
                      )}
                      <span>{googleAuthLoading ? 'Signing in...' : 'Sign in with Google'}</span>
                    </button>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2.5 text-[11px] text-white/70">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-crimson-core/90" />
                      <span>Calendar (read/create)</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2.5 text-[11px] text-white/70">
                      <PlaySquare className="h-3.5 w-3.5 shrink-0 text-crimson-core/90" />
                      <span>YouTube v3 (stats/search)</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2.5 text-[11px] text-white/70">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-crimson-core/90" />
                      <span>Gmail (read-only)</span>
                    </div>
                  </div>

                  {googleAuthError && (
                    <p className="rounded-xl border border-crimson/40 bg-crimson/12 px-4 py-3 text-xs leading-relaxed text-rose-100">
                      {googleAuthError}
                    </p>
                  )}
                </div>
              )}

              {/* INTEGRATIONS → Local Bridge */}
              {activeTab === 'local-bridge' && (
                <LocalBridgePanel settings={settings} onUpdate={onUpdate} />
              )}

              {/* SECURITY → Voiceprint Lock */}
              {activeTab === 'voiceprint-lock' && (
                <div className="max-w-xl space-y-5">
                  <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-3.5 md:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white/90">
                        Local Biometric Server Status
                      </span>
                      <button
                        type="button"
                        id="refresh-voice-lock-btn"
                        onClick={onRefreshVoiceLock}
                        disabled={voiceLockChecking || voiceLockEnrolling}
                        title="Refresh local voice-lock server status"
                        aria-label="Refresh voice-lock server status"
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-white/70 transition-colors hover:border-crimson/45 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${voiceLockChecking ? 'animate-spin' : ''}`}
                        />
                        <span>Ping Server</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${
                          voiceLockStatus.online
                            ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                            : 'border-white/15 bg-white/[0.04] text-white/50'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            voiceLockStatus.online ? 'bg-emerald-400' : 'bg-white/35'
                          }`}
                        />
                        {voiceLockStatus.online ? 'Online' : 'Offline'}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${
                          voiceLockStatus.online && voiceLockStatus.enrolled
                            ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                            : 'border-amber-400/25 bg-amber-500/10 text-amber-200/85'
                        }`}
                      >
                        {voiceLockStatus.online && voiceLockStatus.enrolled
                          ? 'Enrolled'
                          : 'Not Enrolled'}
                      </span>

                      {voiceLockLastMatch && (
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-1 font-mono text-[10px] ${
                            voiceLockLastMatch.matched
                              ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-crimson/45 bg-crimson/15 text-rose-200'
                          }`}
                        >
                          Last match: {Math.round(voiceLockLastMatch.score)}%
                        </span>
                      )}
                    </div>

                    {!voiceLockStatus.online && (
                      <p className="text-[11px] leading-relaxed text-white/45">
                        Local server offline (
                        <span className="font-mono text-white/65">http://localhost:8765</span>). Run{' '}
                        <span className="font-mono text-white/65">voice-lock\start.bat</span> on Windows to enable biometric lock — wake word works normally while offline.
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-white/[0.025] px-4 py-4 md:px-5">
                    <div className="pr-4">
                      <div className="text-xs font-semibold text-white/90">Voiceprint Lock</div>
                      <div className="mt-0.5 text-[11px] text-white/45">
                        Verify owner voiceprint (<span className="font-mono text-white/60">owner.npy</span>) when the “Jaago” wake word triggers
                      </div>
                    </div>
                    <button
                      type="button"
                      id="voiceprint-lock-toggle"
                      role="switch"
                      aria-checked={settings.voiceLockEnabled}
                      onClick={() => onUpdate({ voiceLockEnabled: !settings.voiceLockEnabled })}
                      className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ${
                        settings.voiceLockEnabled
                          ? 'border-crimson-bright bg-crimson/80 shadow-[0_0_12px_rgba(255,26,53,0.5)]'
                          : 'border-white/20 bg-white/10'
                      }`}
                    >
                      <span
                        className={`block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform duration-200 ${
                          settings.voiceLockEnabled ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <button
                      type="button"
                      id="enroll-voice-btn"
                      onClick={onEnrollVoice}
                      disabled={!voiceLockStatus.online || voiceLockEnrolling}
                      className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-crimson/45 bg-crimson/18 px-4 py-3 text-xs font-semibold text-white transition-all hover:border-crimson-bright hover:bg-crimson/28 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {voiceLockEnrolling ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Mic className="h-4 w-4 text-crimson-core" />
                      )}
                      <span>
                        {voiceLockEnrollProgress
                          ? voiceLockEnrollProgress.phase === 'uploading'
                            ? 'Saving voiceprint...'
                            : `Recording ${voiceLockEnrollProgress.current}/${voiceLockEnrollProgress.total}...`
                          : 'Enroll Voice (3 Samples)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      id="reset-voice-btn"
                      onClick={onResetVoice}
                      disabled={
                        !voiceLockStatus.online || !voiceLockStatus.enrolled || voiceLockEnrolling
                      }
                      title="Reset saved owner.npy voiceprint"
                      className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 text-xs font-medium text-white/80 transition-colors hover:border-crimson/55 hover:bg-crimson/18 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Reset Owner Voice</span>
                    </button>
                  </div>
                </div>
              )}

              {/* INTELLIGENCE → Agent Brains (BYOK Vault & 12-Agent Router) */}
              {activeTab === 'agent-brains' && (
                <AgentBrainsSettings settings={settings} onUpdate={onUpdate} />
              )}

              {/* INTELLIGENCE → Agent Skills Library */}
              {activeTab === 'agent-skills' && (
                <AgentSkillsPanel settings={settings} onUpdate={onUpdate} />
              )}

              {/* INTELLIGENCE → System Prompt */}
              {activeTab === 'system-prompt' && (
                <div className="flex h-full max-w-2xl flex-col space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="system-prompt-textarea"
                      className="text-xs font-semibold text-white/90"
                    >
                      Persona &amp; Action Instructions
                    </label>
                    <button
                      type="button"
                      onClick={onResetPrompt}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-crimson-core transition-colors hover:border-crimson/50 hover:bg-crimson/14 hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Default
                    </button>
                  </div>
                  <textarea
                    id="system-prompt-textarea"
                    rows={14}
                    value={settings.systemPrompt}
                    onChange={(e) => onUpdate({ systemPrompt: e.target.value })}
                    className="ultron-scroll min-h-[280px] w-full flex-1 resize-y rounded-2xl border border-white/12 bg-black/55 px-4 py-3.5 font-mono text-[11.5px] leading-relaxed text-white/90 placeholder:text-white/25 transition-colors focus:border-crimson/65 focus:outline-none focus:ring-1 focus:ring-crimson/40"
                  />
                  <p className="text-[11px] text-white/40">
                    Changes auto-save to <span className="font-mono text-white/60">localStorage</span> and apply on the very next turn.
                  </p>
                </div>
              )}

              {/* INTELLIGENCE → Memory */}
              {activeTab === 'memory' && (
                <div className="max-w-xl space-y-5">
                  <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-5 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-white/90">
                        <Database className="h-4 w-4 text-crimson-core/90" />
                        <span>Stored Messages</span>
                      </div>
                      <span className="rounded-full border border-crimson/35 bg-crimson/14 px-3 py-0.5 font-mono text-xs font-semibold text-white">
                        {messageCount}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-white/48">
                      ULTRON stores recent turns in your browser&apos;s{' '}
                      <span className="font-mono text-white/68">localStorage</span> and sends the latest 12 messages to Gemini for conversational continuity.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-crimson/22 bg-crimson/[0.06] p-5 space-y-3">
                    <div>
                      <h4 className="text-xs font-semibold text-white">Clear Conversation History</h4>
                      <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                        Permanently removes all saved chat turns from this browser. Your API keys, Smart Notes, and voice preferences are not affected.
                      </p>
                    </div>
                    <button
                      type="button"
                      id="settings-clear-memory-btn"
                      onClick={handleClearClick}
                      className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold transition-all ${
                        confirmClear
                          ? 'border-crimson-bright bg-crimson/35 text-white shadow-[0_0_24px_rgba(255,26,53,0.4)]'
                          : 'border-crimson/40 bg-crimson/15 text-crimson-core hover:border-crimson-bright hover:bg-crimson/25 hover:text-white'
                      }`}
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>
                        {confirmClear
                          ? 'Click again to confirm clearing memory'
                          : `Clear Memory (${messageCount} messages)`}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </>
  )
}

import React, { useState } from 'react'
import {
  Calendar,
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
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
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
                Primary: <span className="font-mono text-white/55">gemini-3.5-flash-lite</span> · Fast-switches to Flash fallbacks on HTTP 429/503.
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
              <button
                type="button"
                id="test-voice-btn"
                onClick={onTestVoice}
                aria-pressed={testingVoice}
                className={`mt-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition-all ${
                  testingVoice
                    ? 'border-crimson-bright bg-crimson/28 text-white shadow-[0_0_14px_rgba(255,26,53,0.4)]'
                    : 'border-white/15 bg-white/[0.04] text-white/85 hover:border-crimson/55 hover:bg-crimson/18 hover:text-white'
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
          </section>

          <hr className="border-white/8" />

          {/* Google OAuth (Calendar & YouTube) */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11px] font-medium tracking-[0.2em] text-crimson-core/90 uppercase">
                <Calendar className="h-3.5 w-3.5" />
                <span>Google Workspace</span>
              </div>
              {googleSession && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Connected
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="google-client-id"
                className="block text-xs font-medium text-white/80"
              >
                Google OAuth Client ID
              </label>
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
              <p className="text-[10px] leading-relaxed text-white/38">
                Uses a same-tab redirect (no pop-ups). Add{' '}
                <span className="font-mono text-white/55">
                  {typeof window !== 'undefined' ? window.location.origin : 'https://your-app.vercel.app'}
                </span>{' '}
                to <span className="text-white/60">Authorized redirect URIs</span> (and Authorized JavaScript origins) in Google Cloud Console, and enable Calendar API, YouTube Data API v3, &amp; Gmail API.
              </p>
            </div>

            {googleSession ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-950/20 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {googleSession.picture ? (
                    <img
                      src={googleSession.picture}
                      alt={googleSession.name || googleSession.email || 'Google account'}
                      className="h-8 w-8 shrink-0 rounded-full border border-white/15 object-cover"
                    />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-emerald-400/35 bg-emerald-500/20 text-xs font-semibold text-emerald-200">
                      {(googleSession.name || googleSession.email || 'G')[0].toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-white">
                      {googleSession.name || 'Google Account'}
                    </div>
                    {googleSession.email && (
                      <div className="truncate text-[10px] text-white/55">{googleSession.email}</div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  id="google-signout-btn"
                  onClick={onDisconnectGoogle}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-white/80 transition-colors hover:border-crimson/55 hover:bg-crimson/20 hover:text-white"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                id="google-signin-btn"
                onClick={onConnectGoogle}
                disabled={googleAuthLoading}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-crimson/45 bg-crimson/15 px-4 py-2.5 text-xs font-medium text-white transition-all hover:border-crimson-bright hover:bg-crimson/28 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {googleAuthLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogIn className="h-3.5 w-3.5" />
                )}
                <span>{googleAuthLoading ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
            )}

            <div className="flex flex-wrap items-center gap-2 text-[10px] text-white/45">
              <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5">
                <Calendar className="h-3 w-3 text-crimson-core/80" />
                Calendar (read/create)
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5">
                <PlaySquare className="h-3 w-3 text-crimson-core/80" />
                YouTube v3 (stats/search)
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5">
                <Mail className="h-3 w-3 text-crimson-core/80" />
                Gmail (read-only)
              </span>
            </div>

            {googleAuthError && (
              <p className="rounded-lg border border-crimson/40 bg-crimson/12 px-3 py-2 text-[11px] leading-relaxed text-rose-100">
                {googleAuthError}
              </p>
            )}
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
                  Wake Word (“Ultron”)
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

            {/* Sound Effects Toggle */}
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
              <div className="pr-3">
                <div className="text-xs font-medium text-white/90">
                  Sound Effects (SFX)
                </div>
                <div className="mt-0.5 text-[10px] text-white/45">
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
          </section>

          <hr className="border-white/8" />

          {/* Biometric Voiceprint Lock */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-medium tracking-[0.2em] text-crimson-core/90 uppercase">
                <Fingerprint className="h-3.5 w-3.5" />
                <span>Voiceprint Lock</span>
              </div>
              <button
                type="button"
                id="refresh-voice-lock-btn"
                onClick={onRefreshVoiceLock}
                disabled={voiceLockChecking || voiceLockEnrolling}
                title="Refresh local voice-lock server status"
                aria-label="Refresh voice-lock server status"
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] text-white/60 transition-colors hover:border-crimson/45 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${voiceLockChecking ? 'animate-spin' : ''}`} />
                <span>Ping</span>
              </button>
            </div>

            {/* Live server & enrollment status badges */}
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] ${
                  voiceLockStatus.online
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/15 bg-white/[0.04] text-white/45'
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
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] ${
                  voiceLockStatus.online && voiceLockStatus.enrolled
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-400/25 bg-amber-500/10 text-amber-200/80'
                }`}
              >
                {voiceLockStatus.online && voiceLockStatus.enrolled ? 'Enrolled' : 'Not Enrolled'}
              </span>

              {voiceLockLastMatch && (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                    voiceLockLastMatch.matched
                      ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-crimson/45 bg-crimson/15 text-rose-200'
                  }`}
                >
                  Last: {Math.round(voiceLockLastMatch.score)}%
                </span>
              )}
            </div>

            {!voiceLockStatus.online && (
              <p className="text-[10px] leading-relaxed text-white/42">
                Local server offline (<span className="font-mono text-white/55">http://localhost:8765</span>). Run{' '}
                <span className="font-mono text-white/55">voice-lock\start.bat</span> on Windows to enable biometric lock — wake word works normally while offline.
              </p>
            )}

            {/* Voiceprint Lock ON/OFF toggle */}
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
              <div className="pr-3">
                <div className="text-xs font-medium text-white/90">Voiceprint Lock</div>
                <div className="mt-0.5 text-[10px] text-white/45">
                  Verify owner voiceprint on “Ultron” wake word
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

            {/* Enroll & Reset actions */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                id="enroll-voice-btn"
                onClick={onEnrollVoice}
                disabled={!voiceLockStatus.online || voiceLockEnrolling}
                className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-crimson/45 bg-crimson/16 px-3 py-2.5 text-xs font-medium text-white transition-all hover:border-crimson-bright hover:bg-crimson/28 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {voiceLockEnrolling ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Mic className="h-3.5 w-3.5 text-crimson-core" />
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
                disabled={!voiceLockStatus.online || !voiceLockStatus.enrolled || voiceLockEnrolling}
                title="Reset saved owner.npy voiceprint"
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2.5 text-[11px] font-medium text-white/75 transition-colors hover:border-crimson/55 hover:bg-crimson/18 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Reset</span>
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
              <span className="font-mono text-white/65">localStorage</span> and are sent directly to Gemini, ElevenLabs, and Google APIs.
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

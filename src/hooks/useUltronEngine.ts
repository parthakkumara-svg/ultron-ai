import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DEFAULT_SYSTEM_PROMPT,
  FOLLOW_UP_ECHO_GUARD_MS,
  FOLLOW_UP_WINDOW_MS,
  GEMINI_MODELS,
  LANGUAGE_LABELS,
  MAX_STORED_MESSAGES,
} from '../constants/defaults'
import { parseGeminiResponse, stripSurroundingQuotes } from '../services/actionParser'
import {
  buildCreatorSpokenSummary,
  formatCreatorDraftForNote,
  getCreatorDraftNoteHeader,
  parseCreatorDraft,
} from '../services/creatorStudio'
import { GeminiError } from '../services/gemini'
import {
  formatEmailsForGemini,
  listGmailMessages,
  matchLocalGmailIntent,
} from '../services/gmail'
import {
  classifyAgentRole,
  evaluateGuardianSafety,
  generateOrchestratedReply,
  matchGuardianConfirmation,
} from '../services/orchestrator'
import {
  consumeGoogleOAuthRedirect,
  GoogleApiError,
  hasGoogleScope,
  isSessionValid,
  signOutFromGoogle,
  startGoogleRedirectSignIn,
} from '../services/googleAuth'
import { createCalendarEvent, listUpcomingCalendarEvents } from '../services/googleCalendar'
import { sfxEngine } from '../services/sfx'
import {
  hasExplicitOpenSiteCommand,
  matchLocalSiteIntent,
  type LocalSiteIntent,
} from '../services/siteOpener'
import {
  getSpeechRecognitionCtor,
  isDesktopOrbEnv,
  isSpeechRecognitionSupported,
  mapSpeechError,
  matchStopInterrupt,
  matchWakeWord,
  type SpeechRecognitionInstance,
} from '../services/speech'
import {
  clearMessages,
  compareMessagesChronologically,
  loadGoogleSession,
  loadMessages,
  loadNotes,
  loadSettings,
  saveGoogleSession,
  saveMessages,
  saveNotes,
  saveSettings,
} from '../services/storage'
import {
  clearRemoteMemory,
  fetchRemoteMessages,
  isSupabaseConfigured,
  pushMessagesToSupabase,
  subscribeToMemoryChanges,
} from '../services/supabaseMemory'
import { ttsEngine } from '../services/tts'
import {
  enrollOwnerVoice,
  fetchVoiceLockStatus,
  recordWavClip,
  resetOwnerVoice,
  verifySpeakerVoice,
  VOICE_LOCK_ENROLL_CLIP_MS,
  VOICE_LOCK_ENROLL_SAMPLES,
  VOICE_LOCK_VERIFY_CLIP_MS,
  type VoiceLockLastMatch,
  type VoiceLockStatus,
} from '../services/voiceLock'
import {
  buildFallbackHeadlineSummary,
  buildGroundedSearchContext,
  buildGroundedUserMessage,
  buildSearchUnavailableReply,
  fetchLiveWebSearch,
  isPlaceholderSearchReply,
  shouldTriggerLiveWebSearch,
  stripUrlsForSpeech,
} from '../services/webSearch'
import {
  buildMarketerSpokenSummary,
  buildSalesSpokenSummary,
  buildTraderSpokenSummary,
  formatTraderBriefForNote,
  getTraderNoteHeader,
  parseMarketerCampaign,
  parseSalesOutreach,
  parseTraderBrief,
} from '../services/businessAgents'
import {
  buildArchitectSpokenSummary,
  buildBuilderSpokenSummary,
  buildCriticSpokenSummary,
  buildEvolverSpokenSummary,
  formatArchitectPlanForNote,
  getArchitectNoteHeader,
  parseArchitectPlan,
  parseBuilderSolution,
  parseCriticReview,
  parseEvolverUpgrade,
} from '../services/specialistAgents'
import { formatGameBuilderSummaryText } from '../services/gameBuilder'
import { getYouTubeChannelStats, searchYouTubeVideos } from '../services/youtube'
import type {
  ActionResultData,
  ArchitectPlan,
  CreatorDraft,
  GameBuilderBundle,
  TraderBrief,
  WebSearchSource,
  ActiveTimer,
  AgentRole,
  AssistantState,
  ChatMessage,
  GoogleAuthSession,
  ToastItem,
  UltronAction,
  UltronNote,
  UltronSettings,
} from '../types/ultron'

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

type OpenTabStatus = 'window_open' | 'anchor_fallback' | 'blocked'

/**
 * Opens a URL in a new tab using window.open(url, '_blank') directly inside the caller's
 * synchronous stack (omitting 'noopener,noreferrer' in windowFeatures so modern browsers
 * return a real Window handle instead of null). Severs win.opener manually for security.
 * If window.open returns null or throws, falls back to clicking a temporary <a> element.
 */
function openUrlInNewTab(url: string): OpenTabStatus {
  try {
    const win = window.open(url, '_blank')
    if (win) {
      try {
        win.opener = null
      } catch {
        // Ignore cross-origin opener restriction
      }
      console.info('[ULTRON Open] Opened via window.open:', url)
      return 'window_open'
    }
  } catch (err) {
    console.warn('[ULTRON Open] window.open threw, trying anchor fallback:', err)
  }

  try {
    const link = document.createElement('a')
    link.href = url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    link.remove()
    console.info('[ULTRON Open] Dispatched temporary anchor click fallback:', url)
    return 'anchor_fallback'
  } catch (err) {
    console.warn('[ULTRON Open] Anchor fallback failed:', err)
    return 'blocked'
  }
}

export type WakeStatus = 'off' | 'armed' | 'paused' | 'unavailable'

export interface UltronBridgeResult {
  status: 'pending' | 'done' | 'error'
  reply: string
  speechText?: string
  modelUsed?: string
  error?: string
  actionUrl?: string
  actionLabel?: string
  targetBrowser?: 'chrome' | 'edge' | 'firefox' | 'brave'
  agentRole?: AgentRole
  guardianPending?: boolean
  hasGeminiKey: boolean
  updatedAt: number
}

export interface UltronBridgeState {
  assistantState: AssistantState
  messageCount: number
  hasGeminiKey: boolean
  hasGoogleSession: boolean
  lastTtsProvider?: 'elevenlabs' | 'browser' | 'none' | ''
  lastTtsError?: string
}

declare global {
  interface Window {
    __ultronBridge?: {
      ready: true
      submitCommand: (
        requestId: string,
        text: string,
        options?: { skipTts?: boolean; externalUrlOpen?: boolean },
      ) => boolean
      pollResult: (requestId: string) => UltronBridgeResult | null
      getState: () => UltronBridgeState
      stop: () => void
    }
  }
}

const WAKE_RESTART_DELAY_MS = 300

export function useUltronEngine() {
  const [settings, setSettings] = useState<UltronSettings>(() => loadSettings())
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages())
  const [notes, setNotes] = useState<UltronNote[]>(() => loadNotes())
  const [replayingMessageId, setReplayingMessageId] = useState<string | null>(null)
  const [testingVoice, setTestingVoice] = useState(false)
  const [voiceLockStatus, setVoiceLockStatus] = useState<VoiceLockStatus>({
    online: false,
    enrolled: false,
  })
  const [voiceLockChecking, setVoiceLockChecking] = useState(false)
  const [voiceLockEnrolling, setVoiceLockEnrolling] = useState(false)
  const [voiceLockEnrollProgress, setVoiceLockEnrollProgress] = useState<{
    current: number
    total: number
    phase: 'recording' | 'uploading'
  } | null>(null)
  const [voiceLockLastMatch, setVoiceLockLastMatch] = useState<VoiceLockLastMatch | null>(null)
  const voiceLockBadgeTimerRef = useRef<number | null>(null)
  const voiceLockVerifyingRef = useRef(false)
  const voiceLockAbortRef = useRef<AbortController | null>(null)
  const [googleSession, setGoogleSession] = useState<GoogleAuthSession | null>(() =>
    loadGoogleSession(),
  )
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false)
  const [googleAuthError, setGoogleAuthError] = useState<string | null>(null)
  const [assistantState, setAssistantState] = useState<AssistantState>('IDLE')
  const [liveTranscript, setLiveTranscript] = useState('')
  const [retryStatus, setRetryStatus] = useState<string | null>(null)
  const [inlineError, setInlineError] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [timers, setTimers] = useState<ActiveTimer[]>([])
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>('off')
  const [followUpActive, setFollowUpActive] = useState(false)
  const [activeAgent, setActiveAgent] = useState<AgentRole | null>(null)
  const [speechSupported] = useState<boolean>(() => isSpeechRecognitionSupported())

  const isMountedRef = useRef(true)
  const stateRef = useRef<AssistantState>('IDLE')
  const followUpActiveRef = useRef(false)
  const pendingGuardianPromptRef = useRef<string | null>(null)
  const settingsRef = useRef<UltronSettings>(settings)
  const messagesRef = useRef<ChatMessage[]>(messages)
  const notesRef = useRef<UltronNote[]>(notes)
  const googleSessionRef = useRef<GoogleAuthSession | null>(googleSession)
  const commandRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const commandSessionIdRef = useRef(0)
  const wakeRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const wakeSessionIdRef = useRef(0)
  const bargeInRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const bargeInSessionIdRef = useRef(0)
  const wakeRestartTimerRef = useRef<number | null>(null)
  const wakeHandoffTimerRef = useRef<number | null>(null)
  const wakePausedForTimerSpeechRef = useRef(false)
  const followUpTimerRef = useRef<number | null>(null)
  const followUpEchoTimerRef = useRef<number | null>(null)
  const requestAbortRef = useRef<AbortController | null>(null)
  const turnIdRef = useRef(0)
  const pendingTranscriptRef = useRef('')
  const silenceSubmitTimerRef = useRef<number | null>(null)
  const launchWakeRef = useRef<() => void>(() => {})
  const startFollowUpRef = useRef<(deadlineMs?: number) => void>(() => {})

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    stateRef.current = assistantState
  }, [assistantState])

  useEffect(() => {
    settingsRef.current = settings
    saveSettings(settings)
  }, [settings])

  useEffect(() => {
    notesRef.current = notes
    saveNotes(notes)
  }, [notes])

  useEffect(() => {
    messagesRef.current = messages
    saveMessages(messages)
  }, [messages])

  const localSessionMsgIdsRef = useRef<Set<string>>(new Set())
  const memoryEpochRef = useRef(0)

  const appendMessages = useCallback((items: ChatMessage[]) => {
    if (items.length === 0) return
    for (const item of items) {
      localSessionMsgIdsRef.current.add(item.id)
    }
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id))
      const fresh = items.filter((m) => !seen.has(m.id))
      if (fresh.length === 0) return prev
      return [...prev, ...fresh]
        .sort(compareMessagesChronologically)
        .slice(-MAX_STORED_MESSAGES)
    })
    void pushMessagesToSupabase(items)
  }, [])

  // Real-time Memory sync via Supabase (localStorage remains instant cache & offline fallback)
  useEffect(() => {
    if (!isSupabaseConfigured) return

    let active = true
    const fetchEpoch = memoryEpochRef.current

    void fetchRemoteMessages(MAX_STORED_MESSAGES).then((res) => {
      if (!active || !res.ok || fetchEpoch !== memoryEpochRef.current) return
      setMessages((prev) => {
        const localById = new Map(prev.map((m) => [m.id, m]))
        const mergedById = new Map<string, ChatMessage>()

        for (const remote of res.messages) {
          const cached = localById.get(remote.id)
          // Preserve rich local action/resultData cards when IDs match
          mergedById.set(
            remote.id,
            cached
              ? {
                  ...remote,
                  action: cached.action ?? remote.action,
                  resultData: cached.resultData ?? remote.resultData,
                  modelUsed: remote.modelUsed ?? cached.modelUsed,
                }
              : remote,
          )
        }

        // Keep any messages created locally during the initial fetch
        for (const localMsg of prev) {
          if (localSessionMsgIdsRef.current.has(localMsg.id) && !mergedById.has(localMsg.id)) {
            mergedById.set(localMsg.id, localMsg)
          }
        }

        return Array.from(mergedById.values())
          .sort(compareMessagesChronologically)
          .slice(-MAX_STORED_MESSAGES)
      })
    })

    const unsubscribe = subscribeToMemoryChanges({
      onInsert: (incoming) => {
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev
          return [...prev, incoming]
            .sort(compareMessagesChronologically)
            .slice(-MAX_STORED_MESSAGES)
        })
      },
      onDelete: (deletedId) => {
        localSessionMsgIdsRef.current.delete(deletedId)
        setMessages((prev) => {
          if (!prev.some((m) => m.id === deletedId)) return prev
          return prev.filter((m) => m.id !== deletedId)
        })
      },
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    googleSessionRef.current = googleSession
    saveGoogleSession(googleSession)
  }, [googleSession])

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = makeId('toast')
      const entry: ToastItem = { ...toast, id }
      setToasts((prev) => [...prev.slice(-3), entry])
      const duration = toast.durationMs ?? (toast.kind === 'action' ? 14000 : 5200)
      if (duration > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id))
        }, duration)
      }
      return id
    },
    [],
  )

  const handledOAuthRedirectRef = useRef(false)
  useEffect(() => {
    if (handledOAuthRedirectRef.current) return
    handledOAuthRedirectRef.current = true

    setGoogleAuthLoading(false)

    void consumeGoogleOAuthRedirect().then((result) => {
      if (!isMountedRef.current || result.status === 'none') return

      if (result.status === 'success') {
        setGoogleAuthError(null)
        setGoogleSession(result.session)
        pushToast({
          kind: 'success',
          title: 'Google Connected',
          message: result.session.email
            ? `Signed in as ${result.session.email} (Calendar, YouTube & Gmail ready).`
            : 'Google Calendar, YouTube & Gmail APIs are now connected.',
          durationMs: 5500,
        })
        return
      }

      setGoogleAuthError(result.message)
      pushToast({
        kind: 'error',
        title: 'Google Sign-In Failed',
        message: result.message,
        durationMs: 6500,
      })
    })
  }, [pushToast])

  const recordVoiceLockMatch = useCallback((matched: boolean, score: number) => {
    setVoiceLockLastMatch({ matched, score, timestamp: Date.now() })
    if (voiceLockBadgeTimerRef.current !== null) {
      window.clearTimeout(voiceLockBadgeTimerRef.current)
    }
    voiceLockBadgeTimerRef.current = window.setTimeout(() => {
      voiceLockBadgeTimerRef.current = null
      if (isMountedRef.current) {
        setVoiceLockLastMatch(null)
      }
    }, 10000)
  }, [])

  const refreshVoiceLockStatus = useCallback(async () => {
    setVoiceLockChecking(true)
    try {
      const status = await fetchVoiceLockStatus(1800)
      if (isMountedRef.current) {
        setVoiceLockStatus(status)
      }
      return status
    } finally {
      if (isMountedRef.current) {
        setVoiceLockChecking(false)
      }
    }
  }, [])

  useEffect(() => {
    void refreshVoiceLockStatus()
    return () => {
      if (voiceLockBadgeTimerRef.current !== null) {
        window.clearTimeout(voiceLockBadgeTimerRef.current)
        voiceLockBadgeTimerRef.current = null
      }
      voiceLockAbortRef.current?.abort()
    }
  }, [refreshVoiceLockStatus])

  const clearInlineError = useCallback(() => {
    setInlineError(null)
  }, [])

  const clearWakeRestartTimer = useCallback(() => {
    if (wakeRestartTimerRef.current !== null) {
      window.clearTimeout(wakeRestartTimerRef.current)
      wakeRestartTimerRef.current = null
    }
    if (wakeHandoffTimerRef.current !== null) {
      window.clearTimeout(wakeHandoffTimerRef.current)
      wakeHandoffTimerRef.current = null
    }
  }, [])

  const stopWakeListener = useCallback(() => {
    wakeSessionIdRef.current += 1
    clearWakeRestartTimer()
    const rec = wakeRecRef.current
    if (rec) {
      wakeRecRef.current = null
      rec.onstart = null
      rec.onresult = null
      rec.onerror = null
      rec.onend = null
      try {
        rec.abort()
      } catch {
        try {
          rec.stop()
        } catch {
          // Already stopped
        }
      }
    }
  }, [clearWakeRestartTimer])

  const scheduleWakeRestart = useCallback(
    (delayMs = WAKE_RESTART_DELAY_MS) => {
      clearWakeRestartTimer()
      if (
        !isMountedRef.current ||
        !settingsRef.current.wakeWordEnabled ||
        !speechSupported ||
        stateRef.current !== 'IDLE' ||
        followUpActiveRef.current ||
        followUpEchoTimerRef.current !== null ||
        wakePausedForTimerSpeechRef.current
      ) {
        return
      }
      wakeRestartTimerRef.current = window.setTimeout(() => {
        wakeRestartTimerRef.current = null
        launchWakeRef.current()
      }, delayMs)
    },
    [clearWakeRestartTimer, speechSupported],
  )

  const clearFollowUpTimers = useCallback(() => {
    if (followUpTimerRef.current !== null) {
      window.clearTimeout(followUpTimerRef.current)
      followUpTimerRef.current = null
    }
    if (followUpEchoTimerRef.current !== null) {
      window.clearTimeout(followUpEchoTimerRef.current)
      followUpEchoTimerRef.current = null
    }
  }, [])

  const stopCommandListener = useCallback(() => {
    commandSessionIdRef.current += 1
    clearFollowUpTimers()
    if (followUpActiveRef.current) {
      followUpActiveRef.current = false
      setFollowUpActive(false)
    }
    if (silenceSubmitTimerRef.current !== null) {
      window.clearTimeout(silenceSubmitTimerRef.current)
      silenceSubmitTimerRef.current = null
    }
    const rec = commandRecRef.current
    if (rec) {
      commandRecRef.current = null
      rec.onstart = null
      rec.onresult = null
      rec.onerror = null
      rec.onend = null
      try {
        rec.abort()
      } catch {
        try {
          rec.stop()
        } catch {
          // Already stopped
        }
      }
    }
  }, [clearFollowUpTimers])

  const stopBargeInListener = useCallback(() => {
    bargeInSessionIdRef.current += 1
    const rec = bargeInRecRef.current
    if (rec) {
      bargeInRecRef.current = null
      rec.onstart = null
      rec.onresult = null
      rec.onerror = null
      rec.onend = null
      try {
        rec.abort()
      } catch {
        try {
          rec.stop()
        } catch {
          // Already stopped
        }
      }
    }
  }, [])

  const playWakeChimeIfEnabled = useCallback(() => {
    if (settingsRef.current.soundEffectsEnabled) {
      sfxEngine.playWakeChime()
    }
  }, [])

  const playConfirmChimeIfEnabled = useCallback(() => {
    if (settingsRef.current.soundEffectsEnabled) {
      sfxEngine.playConfirmChime()
    }
  }, [])

  const startTimer = useCallback(
    (minutes: number, label: string) => {
      const totalSeconds = Math.max(10, Math.round(minutes * 60))
      const newTimer: ActiveTimer = {
        id: makeId('timer'),
        label,
        totalSeconds,
        remainingSeconds: totalSeconds,
        paused: false,
        completed: false,
        startedAt: Date.now(),
      }
      setTimers((prev) => [...prev.slice(-2), newTimer])
      playConfirmChimeIfEnabled()
      pushToast({
        kind: 'success',
        title: `${label} Started`,
        message: `Countdown set for ${minutes >= 1 ? `${Number(minutes.toFixed(1))} min` : `${totalSeconds}s`}.`,
        durationMs: 3800,
      })
    },
    [playConfirmChimeIfEnabled, pushToast],
  )

  const executeAction = useCallback(
    (
      action: UltronAction,
      options?: {
        openStatus?: OpenTabStatus
        isUserGesture?: boolean
        externalUrlOpen?: boolean
      },
    ) => {
      if (action.type === 'start_timer') {
        startTimer(action.minutes, action.label)
        return
      }

      if (action.type === 'open_url') {
        if (options?.externalUrlOpen) {
          playConfirmChimeIfEnabled()
          pushToast({
            kind: 'info',
            title: `Opening ${action.label}`,
            message: action.url,
            actionLabel: `Open ${action.label}`,
            actionUrl: action.url,
            durationMs: 6500,
          })
          return
        }

        const status = options?.openStatus ?? openUrlInNewTab(action.url)
        playConfirmChimeIfEnabled()

        if (status === 'window_open') {
          pushToast({
            kind: 'info',
            title: `Opened ${action.label}`,
            message: action.url,
            actionLabel: `Open ${action.label} again`,
            actionUrl: action.url,
            durationMs: 6500,
          })
          return
        }

        if (status === 'anchor_fallback' && options?.isUserGesture) {
          pushToast({
            kind: 'info',
            title: `Opening ${action.label}`,
            message: `If the tab did not open automatically, click below.`,
            actionLabel: `Open ${action.label}`,
            actionUrl: action.url,
            durationMs: 12000,
          })
          return
        }

        pushToast({
          kind: 'action',
          title: 'Pop-up Blocked',
          message: `Your browser blocked opening ${action.label} automatically. Tap the button below to open it.`,
          actionLabel: `Open ${action.label}`,
          actionUrl: action.url,
          durationMs: 0,
        })
      }
    },
    [playConfirmChimeIfEnabled, pushToast, startTimer],
  )

  const runNoteAction = useCallback(
    (
      action: Extract<
        UltronAction,
        { type: 'note_add' | 'note_list' | 'note_complete' | 'note_delete' | 'note_clear' }
      >,
    ): { spokenText: string; resultData?: ActionResultData } => {
      const current = notesRef.current

      if (action.type === 'note_add') {
        const newNote: UltronNote = {
          id: makeId('note'),
          text: action.text.trim(),
          completed: false,
          createdAt: Date.now(),
        }
        const updated = [newNote, ...current].slice(0, 120)
        notesRef.current = updated
        setNotes(updated)
        playConfirmChimeIfEnabled()
        pushToast({
          kind: 'success',
          title: 'Note Saved',
          message: newNote.text,
          durationMs: 3600,
        })
        return {
          spokenText: `Done! Note save kar diya hai: ${newNote.text}.`,
          resultData: { kind: 'notes', notes: [newNote] },
        }
      }

      if (action.type === 'note_list') {
        const filtered = current.filter((n) =>
          action.filter === 'pending'
            ? !n.completed
            : action.filter === 'completed'
              ? n.completed
              : true,
        )
        if (filtered.length === 0) {
          const msg =
            action.filter === 'pending'
              ? 'Aapke koi pending notes nahi hain. All clear!'
              : action.filter === 'completed'
                ? 'Abhi koi completed notes nahi hain.'
                : 'Aapki notes list abhi khaali hai.'
          return { spokenText: msg, resultData: { kind: 'notes', notes: [] } }
        }
        const spokenList = filtered
          .slice(0, 4)
          .map((n, i) => `${i + 1}: ${n.text}`)
          .join('. ')
        const more = filtered.length > 4 ? `. Plus ${filtered.length - 4} more in Notes.` : '.'
        const heading =
          action.filter === 'pending'
            ? `Aapke ${filtered.length} pending note${filtered.length === 1 ? '' : 's'} hain.`
            : action.filter === 'completed'
              ? `Aapke ${filtered.length} completed note${filtered.length === 1 ? '' : 's'} hain.`
              : `Aapke total ${filtered.length} note${filtered.length === 1 ? '' : 's'} hain.`
        return {
          spokenText: `${heading} ${spokenList}${more}`,
          resultData: { kind: 'notes', notes: filtered },
        }
      }

      if (action.type === 'note_complete' || action.type === 'note_delete') {
        const pendingFirst = current.filter((n) => !n.completed)
        let target: UltronNote | undefined
        if (action.index !== undefined) {
          const pool = action.type === 'note_complete' && pendingFirst.length > 0 ? pendingFirst : current
          target = pool[action.index - 1]
        }
        if (!target && action.query) {
          const q = action.query.toLowerCase()
          target = current.find((n) => n.text.toLowerCase().includes(q))
        }
        if (!target) {
          return { spokenText: 'Mujhe matching note nahi mila. Notes tab check kar lijiye.' }
        }

        if (action.type === 'note_complete') {
          const updated = current.map((n) =>
            n.id === target!.id ? { ...n, completed: true } : n,
          )
          notesRef.current = updated
          setNotes(updated)
          playConfirmChimeIfEnabled()
          pushToast({
            kind: 'success',
            title: 'Note Completed',
            message: target.text,
            durationMs: 3600,
          })
          return {
            spokenText: `Done! Marked as complete: ${target.text}.`,
            resultData: { kind: 'notes', notes: [{ ...target, completed: true }] },
          }
        }

        const updated = current.filter((n) => n.id !== target!.id)
        notesRef.current = updated
        setNotes(updated)
        playConfirmChimeIfEnabled()
        pushToast({
          kind: 'info',
          title: 'Note Deleted',
          message: target.text,
          durationMs: 3200,
        })
        return {
          spokenText: `Note delete kar diya hai: ${target.text}.`,
        }
      }

      // note_clear
      if (action.filter === 'completed') {
        const removed = current.filter((n) => n.completed).length
        const updated = current.filter((n) => !n.completed)
        notesRef.current = updated
        setNotes(updated)
        playConfirmChimeIfEnabled()
        return {
          spokenText:
            removed > 0
              ? `Cleared ${removed} completed note${removed === 1 ? '' : 's'}.`
              : 'Koi completed notes clear karne ke liye nahi the.',
        }
      }

      const removedAll = current.length
      notesRef.current = []
      setNotes([])
      playConfirmChimeIfEnabled()
      pushToast({
        kind: 'success',
        title: 'Notes Cleared',
        message: `Removed ${removedAll} note${removedAll === 1 ? '' : 's'}.`,
        durationMs: 3200,
      })
      return {
        spokenText:
          removedAll > 0
            ? `Saare ${removedAll} notes clear kar diye hain.`
            : 'Notes list pehle se hi khaali hai.',
      }
    },
    [playConfirmChimeIfEnabled, pushToast],
  )

  const runGoogleAction = useCallback(
    async (
      action: Extract<
        UltronAction,
        {
          type:
            | 'calendar_list'
            | 'calendar_create'
            | 'youtube_channel_stats'
            | 'youtube_search'
            | 'gmail_list'
        }
      >,
      userPrompt?: string,
      signal?: AbortSignal,
    ): Promise<{ spokenText: string; resultData?: ActionResultData; modelUsed?: string }> => {
      const session = googleSessionRef.current
      const lang = settingsRef.current.languageMode
      if (!isSessionValid(session)) {
        if (session) {
          setGoogleSession(null)
        }
        const hasClientId = Boolean(settingsRef.current.googleClientId.trim())
        const message =
          lang === 'hinglish'
            ? hasClientId
              ? 'Google Workspace session expired ya disconnected hai boss. Settings → Integrations → Google Workspace mein jaake dobara Sign in with Google karo.'
              : 'Google Workspace abhi connected nahi hai boss. Settings → Integrations → Google Workspace mein Client ID daal kar Sign in with Google karo.'
            : lang === 'hindi'
              ? hasClientId
                ? 'आपका Google Workspace सेशन समाप्त या डिस्कनेक्ट हो गया है। Settings → Integrations → Google Workspace में फिर से साइन इन करें।'
                : 'Google Workspace अभी कनेक्ट नहीं है। Settings → Integrations → Google Workspace में Client ID डालकर साइन इन करें।'
              : hasClientId
                ? 'Your Google Workspace session is disconnected or expired. Open Settings → Integrations → Google Workspace and click Sign in with Google again.'
                : 'Google Workspace is not connected yet. Open Settings → Integrations → Google Workspace, enter your Client ID, and click Sign in with Google.'
        pushToast({
          kind: 'warning',
          title: 'Google Reconnect Required',
          message,
          durationMs: 7500,
        })
        return { spokenText: message }
      }

      try {
        if (action.type === 'calendar_list') {
          const { events, spokenSummary } = await listUpcomingCalendarEvents(session.accessToken, {
            days: action.days,
            todayOnly: action.todayOnly,
            query: action.query,
          })
          return {
            spokenText: spokenSummary,
            resultData: { kind: 'calendar_events', events },
          }
        }

        if (action.type === 'calendar_create') {
          const { event, spokenSummary } = await createCalendarEvent(session.accessToken, {
            summary: action.summary,
            start: action.start,
            durationMinutes: action.durationMinutes,
            description: action.description,
            location: action.location,
          })
          playConfirmChimeIfEnabled()
          pushToast({
            kind: 'success',
            title: 'Calendar Event Created',
            message: `${event.summary} · ${event.start}`,
            actionLabel: event.htmlLink ? 'View in Calendar' : undefined,
            actionUrl: event.htmlLink,
            durationMs: 8000,
          })
          return {
            spokenText: spokenSummary,
            resultData: { kind: 'calendar_created', createdEvent: event },
          }
        }

        if (action.type === 'youtube_channel_stats') {
          const { channel, spokenSummary } = await getYouTubeChannelStats(
            session.accessToken,
            action.query,
          )
          pushToast({
            kind: 'info',
            title: channel.title,
            message: `${channel.subscriberCount} subs · ${channel.viewCount} views · ${channel.videoCount} videos`,
            actionLabel: 'Open Channel',
            actionUrl: channel.channelUrl,
            durationMs: 8500,
          })
          return {
            spokenText: spokenSummary,
            resultData: { kind: 'youtube_channel', channel },
          }
        }

        if (action.type === 'gmail_list') {
          if (!hasGoogleScope(session, 'https://www.googleapis.com/auth/gmail.readonly')) {
            const reauthMsg =
              lang === 'hinglish'
                ? 'Gmail read-only permission missing hai boss. Settings → Integrations → Google Workspace mein Sign out karke dobara Sign in with Google karo.'
                : 'Gmail access is not granted on your current Google Workspace session. Open Settings → Integrations → Google Workspace, sign out, and sign in again to enable Gmail.'
            setGoogleAuthError(reauthMsg)
            pushToast({
              kind: 'warning',
              title: 'Gmail Permission Needed',
              message: reauthMsg,
              durationMs: 8000,
            })
            return { spokenText: reauthMsg }
          }

          const { emails, spokenSummary } = await listGmailMessages(session.accessToken, {
            unreadOnly: action.unreadOnly,
            maxResults: action.maxResults,
            query: action.query,
          })

          if (emails.length > 0) {
            pushToast({
              kind: 'info',
              title: action.unreadOnly
                ? `${emails.length} Unread Email${emails.length === 1 ? '' : 's'}`
                : action.query?.includes('newer_than:2d')
                  ? `${emails.length} Recent Email${emails.length === 1 ? '' : 's'}`
                  : action.maxResults === 1
                    ? 'Latest Gmail Message'
                    : `${emails.length} Gmail Message${emails.length === 1 ? '' : 's'}`,
              message: `${emails[0].from}: ${emails[0].subject}`,
              actionLabel: 'Open in Gmail',
              actionUrl: emails[0].gmailUrl,
              durationMs: 8500,
            })

            // Summarize real fetched emails naturally with Gemini in Hinglish / English / Hindi
            if (settingsRef.current.geminiApiKey.trim()) {
              try {
                const emailContext = formatEmailsForGemini(
                  emails,
                  userPrompt || 'Summarize my recent emails',
                  action.query || (action.unreadOnly ? 'unread' : 'recent'),
                )
                const summaryRes = await generateOrchestratedReply(
                  emailContext,
                  [],
                  settingsRef.current,
                  'OPERATOR',
                  signal,
                )
                const cleanSummary = parseGeminiResponse(summaryRes.rawText)
                if (cleanSummary.speechText) {
                  return {
                    spokenText: cleanSummary.speechText,
                    resultData: { kind: 'gmail_messages', emails },
                    modelUsed: summaryRes.modelUsed,
                  }
                }
              } catch (summaryErr) {
                if (signal?.aborted) {
                  throw summaryErr
                }
                console.warn(
                  '[ULTRON Gmail] Gemini summary failed, falling back to structured summary:',
                  summaryErr,
                )
              }
            }

            return {
              spokenText: spokenSummary,
              resultData: { kind: 'gmail_messages', emails },
            }
          }

          // Natural empty-result message in active language mode
          const emptyReply =
            lang === 'hinglish'
              ? action.unreadOnly
                ? 'Inbox bilkul clean hai boss — koi unread emails nahi hain.'
                : action.query?.includes('newer_than:2d')
                  ? 'Kal ya aaj ke koi emails nahi mile boss.'
                  : action.query?.includes('newer_than:1d')
                    ? 'Aaj ka koi naya email nahi mila boss.'
                    : spokenSummary
              : spokenSummary

          return {
            spokenText: emptyReply,
            resultData: { kind: 'gmail_messages', emails: [] },
          }
        }

        const { videos, spokenSummary } = await searchYouTubeVideos(
          session.accessToken,
          action.query,
          action.maxResults,
        )
        if (videos.length > 0) {
          pushToast({
            kind: 'info',
            title: `YouTube: ${action.query}`,
            message: `Top hit: ${videos[0].title}`,
            actionLabel: 'Watch Top Result',
            actionUrl: videos[0].url,
            durationMs: 8500,
          })
        }
        return {
          spokenText: spokenSummary,
          resultData: { kind: 'youtube_search', videos },
        }
      } catch (err) {
        if (err instanceof GoogleApiError) {
          if (err.needsReauth) {
            setGoogleSession(null)
            setGoogleAuthError(err.userMessage)
          }
          const reconnectText =
            err.needsReauth && lang === 'hinglish'
              ? 'Google Workspace token expire ho gaya hai boss (HTTP 401). Settings → Integrations → Google Workspace mein dobara Sign in with Google karo.'
              : err.userMessage
          pushToast({
            kind: err.needsReauth ? 'warning' : 'error',
            title: err.needsReauth ? 'Google Reconnect Required' : 'Google API Error',
            message: reconnectText,
            durationMs: 7500,
          })
          return { spokenText: reconnectText }
        }
        const fallback =
          err instanceof Error ? err.message : 'Could not complete the Google API request.'
        pushToast({
          kind: 'error',
          title: 'Google API Error',
          message: fallback,
          durationMs: 6500,
        })
        return { spokenText: fallback }
      }
    },
    [playConfirmChimeIfEnabled, pushToast],
  )

  // Countdown tick loop + completion chime & voice alert
  useEffect(() => {
    const hasRunning = timers.some((t) => !t.paused && !t.completed)
    if (!hasRunning) return

    const interval = window.setInterval(() => {
      setTimers((prev) =>
        prev.map((timer) => {
          if (timer.paused || timer.completed) return timer
          const nextRemaining = Math.max(0, timer.remainingSeconds - 1)
          if (nextRemaining === 0) {
            ttsEngine.playTimerChime()
            pushToast({
              kind: 'success',
              title: `${timer.label} Complete`,
              message: 'Your countdown has finished.',
              durationMs: 9000,
            })
            if (stateRef.current === 'IDLE') {
              const lang = settingsRef.current.languageMode
              const alertLine =
                lang === 'hindi'
                  ? `${timer.label} पूरा हो गया है।`
                  : lang === 'hinglish'
                    ? `${timer.label} complete ho gaya hai.`
                    : `${timer.label} is complete.`
              wakePausedForTimerSpeechRef.current = true
              stopWakeListener()
              if (settingsRef.current.wakeWordEnabled) {
                setWakeStatus('paused')
              }
              void ttsEngine
                .speak({
                  text: alertLine,
                  settings: settingsRef.current,
                  onFallbackNotice: (title, message) => {
                    pushToast({
                      kind: 'warning',
                      title,
                      message,
                      durationMs: 6500,
                    })
                  },
                })
                .finally(() => {
                  wakePausedForTimerSpeechRef.current = false
                  scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
                })
            }
            return { ...timer, remainingSeconds: 0, completed: true }
          }
          return { ...timer, remainingSeconds: nextRemaining }
        }),
      )
    }, 1000)

    return () => window.clearInterval(interval)
  }, [timers, pushToast, scheduleWakeRestart, stopWakeListener])

  const processUserPrompt = useCallback(
    async (
      rawInput: string,
      preMatched?: {
        intent?: LocalSiteIntent
        openStatus?: OpenTabStatus
        isUserGesture?: boolean
        skipTts?: boolean
        externalUrlOpen?: boolean
        guardianApproved?: boolean
        onTurnComplete?: (result: {
          status: 'done' | 'error'
          reply: string
          speechText?: string
          modelUsed?: string
          error?: string
          actionUrl?: string
          actionLabel?: string
          targetBrowser?: 'chrome' | 'edge' | 'firefox' | 'brave'
          agentRole?: AgentRole
          guardianPending?: boolean
        }) => void
      },
    ) => {
      const skipTts = Boolean(preMatched?.skipTts)
      const externalUrlOpen = Boolean(preMatched?.externalUrlOpen)
      const notifyComplete = (result: {
        status: 'done' | 'error'
        reply: string
        speechText?: string
        modelUsed?: string
        error?: string
        actionUrl?: string
        actionLabel?: string
        targetBrowser?: 'chrome' | 'edge' | 'firefox' | 'brave'
        agentRole?: AgentRole
        guardianPending?: boolean
      }) => {
        preMatched?.onTurnComplete?.(result)
      }

      const rawPrompt = stripSurroundingQuotes(rawInput)
      if (!rawPrompt) {
        setRetryStatus(null)
        setAssistantState('IDLE')
        setLiveTranscript('')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        notifyComplete({ status: 'done', reply: '' })
        return
      }

      if (matchStopInterrupt(rawPrompt) && stateRef.current === 'SPEAKING') {
        stopBargeInListener()
        ttsEngine.stop()
        setReplayingMessageId(null)
        setTestingVoice(false)
        setRetryStatus(null)
        setLiveTranscript('')
        setActiveAgent(null)
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        notifyComplete({ status: 'done', reply: '' })
        return
      }

      const myTurnId = turnIdRef.current + 1
      turnIdRef.current = myTurnId
      clearFollowUpTimers()
      if (followUpActiveRef.current) {
        followUpActiveRef.current = false
        setFollowUpActive(false)
      }

      let completedSpokenTurn = false
      const abortController = new AbortController()

      const finishTurnToFollowUpOrIdle = () => {
        if (myTurnId !== turnIdRef.current) return
        if (requestAbortRef.current === abortController) {
          requestAbortRef.current = null
        }
        setRetryStatus(null)
        setLiveTranscript('')
        stopBargeInListener()

        const canFollowUp =
          completedSpokenTurn &&
          !skipTts &&
          !abortController.signal.aborted &&
          !isDesktopOrbEnv() &&
          speechSupported &&
          isMountedRef.current

        if (canFollowUp) {
          clearFollowUpTimers()
          stateRef.current = 'IDLE'
          setAssistantState('IDLE')
          // Brief echo guard so the mic never opens during TTS speaker tail
          followUpEchoTimerRef.current = window.setTimeout(() => {
            followUpEchoTimerRef.current = null
            if (
              myTurnId !== turnIdRef.current ||
              !isMountedRef.current ||
              stateRef.current !== 'IDLE' ||
              commandRecRef.current
            ) {
              return
            }
            startFollowUpRef.current()
          }, FOLLOW_UP_ECHO_GUARD_MS)
          return
        }

        setActiveAgent(null)
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        // Guarantee clean 300ms wake-word restart after TTS or error ends
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
      }

      requestAbortRef.current?.abort()
      requestAbortRef.current = abortController

      stopWakeListener()
      stopBargeInListener()
      ttsEngine.stop()
      setReplayingMessageId(null)
      setTestingVoice(false)
      setInlineError(null)
      setRetryStatus(null)

      // Guardian safety check: handle pending voice confirmation or block destructive/external actions
      let prompt = rawPrompt
      let guardianBypass = Boolean(preMatched?.guardianApproved)
      if (!guardianBypass && pendingGuardianPromptRef.current) {
        const decision = matchGuardianConfirmation(rawPrompt)
        const pendingAction = pendingGuardianPromptRef.current
        pendingGuardianPromptRef.current = null

        if (decision === 'confirm') {
          prompt = pendingAction
          guardianBypass = true
          console.info(`[ULTRON Guardian] Confirmed action: "${prompt}"`)
        } else if (decision === 'cancel') {
          const cancelReply = 'Cancel कर दिया boss। कोई action execute नहीं किया।'
          const baseTs = Date.now()
          setActiveAgent('GUARDIAN')
          appendMessages([
            {
              id: makeId('msg-u'),
              role: 'user',
              text: rawPrompt,
              timestamp: baseTs,
            },
            {
              id: makeId('msg-m'),
              role: 'model',
              text: cancelReply,
              timestamp: baseTs + 1,
              modelUsed: 'guardian',
              agentRole: 'GUARDIAN',
            },
          ])
          notifyComplete({
            status: 'done',
            reply: cancelReply,
            speechText: cancelReply,
            modelUsed: 'guardian',
            agentRole: 'GUARDIAN',
          })
          try {
            if (!skipTts) {
              stateRef.current = 'SPEAKING'
              setAssistantState('SPEAKING')
              setLiveTranscript('')
              await ttsEngine.speak({
                text: cancelReply,
                settings: settingsRef.current,
                onFallbackNotice: (title, message) => {
                  pushToast({ kind: 'warning', title, message, durationMs: 6500 })
                },
              })
              completedSpokenTurn = true
            }
          } finally {
            finishTurnToFollowUpOrIdle()
          }
          return
        }
      }

      if (!guardianBypass) {
        const guardianHit = evaluateGuardianSafety(prompt)
        if (guardianHit?.requiresConfirmation) {
          pendingGuardianPromptRef.current = prompt
          const baseTs = Date.now()
          setActiveAgent('GUARDIAN')
          console.info(`[ULTRON Guardian] Confirmation required (${guardianHit.reason}): "${prompt}"`)
          appendMessages([
            {
              id: makeId('msg-u'),
              role: 'user',
              text: prompt,
              timestamp: baseTs,
            },
            {
              id: makeId('msg-m'),
              role: 'model',
              text: guardianHit.promptText,
              timestamp: baseTs + 1,
              modelUsed: 'guardian',
              agentRole: 'GUARDIAN',
            },
          ])
          notifyComplete({
            status: 'done',
            reply: guardianHit.promptText,
            speechText: guardianHit.promptText,
            modelUsed: 'guardian',
            agentRole: 'GUARDIAN',
            guardianPending: true,
          })
          try {
            if (!skipTts) {
              stateRef.current = 'SPEAKING'
              setAssistantState('SPEAKING')
              setLiveTranscript('')
              await ttsEngine.speak({
                text: guardianHit.promptText,
                settings: settingsRef.current,
                onFallbackNotice: (title, message) => {
                  pushToast({ kind: 'warning', title, message, durationMs: 6500 })
                },
              })
              completedSpokenTurn = true
            }
          } finally {
            finishTurnToFollowUpOrIdle()
          }
          return
        }
      }

      // Fast-path universal site opener & in-site search (bypasses Gemini API latency completely).
      // When submitted via form/button, openUrlInNewTab() already ran synchronously inside submitTextCommand.
      const localSite =
        preMatched?.intent ?? matchLocalSiteIntent(prompt, settingsRef.current.languageMode)
      if (localSite) {
        setActiveAgent('OPERATOR')
        executeAction(localSite.action, {
          openStatus: preMatched?.openStatus,
          isUserGesture: preMatched?.isUserGesture,
          externalUrlOpen,
        })

        const baseTs = Date.now()
        const userMessage: ChatMessage = {
          id: makeId('msg-u'),
          role: 'user',
          text: prompt,
          timestamp: baseTs,
        }
        const modelMessage: ChatMessage = {
          id: makeId('msg-m'),
          role: 'model',
          text: localSite.displayText,
          timestamp: baseTs + 1,
          action: localSite.action,
          modelUsed: 'local-site',
          agentRole: 'OPERATOR',
        }
        appendMessages([userMessage, modelMessage])

        notifyComplete({
          status: 'done',
          reply: localSite.displayText,
          speechText: localSite.spokenText,
          modelUsed: 'local-site',
          agentRole: 'OPERATOR',
          actionUrl: localSite.action.url,
          actionLabel: localSite.action.label,
          targetBrowser: localSite.action.browser,
        })

        try {
          if (!skipTts) {
            stateRef.current = 'SPEAKING'
            setAssistantState('SPEAKING')
            setLiveTranscript('')

            await ttsEngine.speak({
              text: localSite.spokenText,
              settings: settingsRef.current,
              onFallbackNotice: (title, message) => {
                pushToast({
                  kind: 'warning',
                  title,
                  message,
                  durationMs: 6500,
                })
              },
            })
            completedSpokenTurn = true
          }
        } finally {
          finishTurnToFollowUpOrIdle()
        }
        return
      }

      const routedRole = classifyAgentRole(prompt)
      setActiveAgent(routedRole)
      console.info(`[ULTRON Orchestrator] [AGENT: ${routedRole}] "${prompt}"`)

      setLiveTranscript(prompt)
      stateRef.current = 'THINKING'
      setAssistantState('THINKING')

      const priorHistory = messagesRef.current
      const userMessage: ChatMessage = {
        id: makeId('msg-u'),
        role: 'user',
        text: prompt,
        timestamp: Date.now(),
      }
      appendMessages([userMessage])

      try {
        // Deterministic Gmail tool routing for English, Hinglish, and Hindi email queries
        // (e.g., "Mera email padh kar batao cal ka", "kal ke emails dikhao", "unread emails")
        const localGmail = matchLocalGmailIntent(prompt)
        if (localGmail) {
          setActiveAgent('OPERATOR')
          const googleResult = await runGoogleAction(localGmail, prompt, abortController.signal)
          if (myTurnId !== turnIdRef.current) {
            notifyComplete({ status: 'done', reply: '' })
            return
          }

          const modelMessage: ChatMessage = {
            id: makeId('msg-m'),
            role: 'model',
            text: googleResult.spokenText,
            timestamp: Math.max(Date.now(), userMessage.timestamp + 1),
            action: localGmail,
            resultData: googleResult.resultData,
            modelUsed: googleResult.modelUsed,
            agentRole: 'OPERATOR',
          }
          appendMessages([modelMessage])

          notifyComplete({
            status: 'done',
            reply: googleResult.spokenText,
            speechText: googleResult.spokenText,
            modelUsed: googleResult.modelUsed,
            agentRole: 'OPERATOR',
          })

          if (!skipTts) {
            stateRef.current = 'SPEAKING'
            setAssistantState('SPEAKING')
            setLiveTranscript('')

            await ttsEngine.speak({
              text: googleResult.spokenText,
              settings: settingsRef.current,
              onFallbackNotice: (title, message) => {
                pushToast({
                  kind: 'warning',
                  title,
                  message,
                  durationMs: 6500,
                })
              },
            })
            completedSpokenTurn = true
          }
          return
        }

        let webSources: WebSearchSource[] = []
        let searchContext: string | undefined
        let llmPrompt = prompt
        if (shouldTriggerLiveWebSearch(prompt, routedRole)) {
          setRetryStatus('Searching live web...')
          const searchRes = await fetchLiveWebSearch(prompt, abortController.signal, 5)
          if (myTurnId !== turnIdRef.current) {
            notifyComplete({ status: 'done', reply: '' })
            return
          }
          setRetryStatus(null)
          if (searchRes.ok && searchRes.results.length > 0) {
            webSources = searchRes.results
            const resolvedQuery = searchRes.query || prompt
            searchContext = buildGroundedSearchContext(resolvedQuery, webSources)
            llmPrompt = buildGroundedUserMessage(prompt, resolvedQuery, webSources)
            console.info(
              `[ULTRON WebSearch] Grounded with ${webSources.length} source(s) via ${searchRes.source}`,
            )
          } else if (routedRole === 'RESEARCHER') {
            console.warn(
              '[ULTRON WebSearch] Live search returned empty or failed:',
              searchRes.error || 'No results',
            )
            const unavailableReply = buildSearchUnavailableReply(
              searchRes.query || prompt,
              settingsRef.current.languageMode,
            )
            appendMessages([
              {
                id: makeId('msg-m'),
                role: 'model',
                text: unavailableReply,
                timestamp: Math.max(Date.now(), userMessage.timestamp + 1),
                modelUsed: 'web-search-unavailable',
                agentRole: 'RESEARCHER',
              },
            ])
            pushToast({
              kind: 'warning',
              title: 'Live Search Unavailable',
              message: searchRes.error || 'No live results returned right now.',
              durationMs: 4500,
            })
            notifyComplete({
              status: 'done',
              reply: unavailableReply,
              speechText: unavailableReply,
              modelUsed: 'web-search-unavailable',
              agentRole: 'RESEARCHER',
            })
            if (!skipTts) {
              stateRef.current = 'SPEAKING'
              setAssistantState('SPEAKING')
              setLiveTranscript('')
              await ttsEngine.speak({
                text: unavailableReply,
                settings: settingsRef.current,
                onFallbackNotice: (title, message) => {
                  pushToast({ kind: 'warning', title, message, durationMs: 6500 })
                },
              })
              completedSpokenTurn = true
            }
            return
          }
        }

        const result = await generateOrchestratedReply(
          llmPrompt,
          priorHistory,
          settingsRef.current,
          routedRole,
          abortController.signal,
          ({ attempt, maxRetries, delayMs, reason }) => {
            if (myTurnId !== turnIdRef.current) return
            if (delayMs <= 0) {
              setRetryStatus(reason)
              return
            }
            const secs = (delayMs / 1000).toFixed(delayMs % 1000 === 0 ? 0 : 1)
            setRetryStatus(`${reason} · Retry ${attempt}/${maxRetries} in ${secs}s`)
          },
          searchContext,
        )

        if (myTurnId !== turnIdRef.current) {
          notifyComplete({ status: 'done', reply: '' })
          return
        }
        setRetryStatus(null)

        if (result.provider === 'groq' && result.fallbackFromGemini) {
          pushToast({
            kind: 'info',
            title: 'Groq Fallback Active',
            message: `${result.fallbackReason || 'Gemini busy'} — answered via ${result.modelUsed}.`,
            durationMs: 4600,
          })
        } else if (result.fallbackFromVault) {
          pushToast({
            kind: 'info',
            title: 'Default Pipeline Active',
            message: `${result.fallbackReason || 'Assigned Vault brain unavailable'} — answered via ${result.modelUsed}.`,
            durationMs: 4600,
          })
        } else if (result.provider === 'gemini' && result.modelUsed !== GEMINI_MODELS[0]) {
          pushToast({
            kind: 'info',
            title: 'Fallback Model Active',
            message: `${GEMINI_MODELS[0]} was busy — answered using ${result.modelUsed}.`,
            durationMs: 4200,
          })
        }

        const parsed = parseGeminiResponse(result.rawText, prompt)

        if (parsed.actionParseWarning) {
          pushToast({
            kind: 'warning',
            title: 'Action Skipped',
            message: parsed.actionParseWarning,
            durationMs: 4500,
          })
        }

        // Prevent spurious open_url actions from overriding RESEARCHER web summaries/search turns
        // unless the user explicitly said "open", "kholo", or "Google pe kholo".
        const effectiveAction =
          parsed.action?.type === 'open_url' &&
          (webSources.length > 0 || (routedRole === 'RESEARCHER' && !hasExplicitOpenSiteCommand(prompt)))
            ? null
            : parsed.action

        let finalDisplayText = parsed.displayText
        let finalSpeechText = parsed.speechText
        let resultData: ActionResultData | undefined
        let finalModelUsed =
          result.provider === 'groq' && result.fallbackFromGemini && !result.modelUsed.includes('fallback')
            ? `${result.modelUsed} · fallback`
            : result.modelUsed
        let finalAgentRole: AgentRole = result.agentRole

        if (effectiveAction) {
          if (
            effectiveAction.type === 'calendar_list' ||
            effectiveAction.type === 'calendar_create' ||
            effectiveAction.type === 'youtube_channel_stats' ||
            effectiveAction.type === 'youtube_search' ||
            effectiveAction.type === 'gmail_list'
          ) {
            finalAgentRole = 'OPERATOR'
            setActiveAgent('OPERATOR')
            const googleResult = await runGoogleAction(
              effectiveAction,
              prompt,
              abortController.signal,
            )
            if (myTurnId !== turnIdRef.current) {
              notifyComplete({ status: 'done', reply: '' })
              return
            }
            finalDisplayText = googleResult.spokenText
            finalSpeechText = googleResult.spokenText
            resultData = googleResult.resultData
            if (googleResult.modelUsed) {
              finalModelUsed = googleResult.modelUsed
            }
          } else if (
            effectiveAction.type === 'note_add' ||
            effectiveAction.type === 'note_list' ||
            effectiveAction.type === 'note_complete' ||
            effectiveAction.type === 'note_delete' ||
            effectiveAction.type === 'note_clear'
          ) {
            finalAgentRole = 'OPERATOR'
            setActiveAgent('OPERATOR')
            const noteResult = runNoteAction(effectiveAction)
            finalDisplayText = noteResult.spokenText
            finalSpeechText = noteResult.spokenText
            resultData = noteResult.resultData
          } else {
            finalAgentRole = 'OPERATOR'
            setActiveAgent('OPERATOR')
            executeAction(effectiveAction, { externalUrlOpen })
          }
        } else if (finalAgentRole === 'CREATOR') {
          const creatorParsed = parseCreatorDraft(result.rawText)
          if (creatorParsed.draft) {
            const header = getCreatorDraftNoteHeader(creatorParsed.draft.title)
            const currentNotes = notesRef.current
            const alreadySaved = currentNotes.some((n) => n.text.startsWith(header))
            if (!alreadySaved) {
              const draftNote: UltronNote = {
                id: makeId('note'),
                text: formatCreatorDraftForNote(creatorParsed.draft),
                completed: false,
                createdAt: Date.now(),
              }
              const updatedNotes = [draftNote, ...currentNotes].slice(0, 120)
              notesRef.current = updatedNotes
              setNotes(updatedNotes)
              playConfirmChimeIfEnabled()
            }
            finalDisplayText = creatorParsed.cleanText
            finalSpeechText = buildCreatorSpokenSummary(
              creatorParsed.draft,
              true,
              settingsRef.current.languageMode,
            )
            resultData = {
              kind: 'creator_draft',
              creatorDraft: creatorParsed.draft,
            }
            pushToast({
              kind: 'success',
              title: alreadySaved ? 'Creator Draft Ready' : 'Draft Auto-Saved to Notes',
              message: `“${creatorParsed.draft.title}”`,
              durationMs: 3600,
            })
          }
        } else if (finalAgentRole === 'ARCHITECT') {
          const archParsed = parseArchitectPlan(result.rawText)
          if (archParsed.plan) {
            finalDisplayText = archParsed.cleanText
            finalSpeechText = buildArchitectSpokenSummary(
              archParsed.plan,
              settingsRef.current.languageMode,
            )
            resultData = {
              kind: 'architect_plan',
              architectPlan: archParsed.plan,
            }
          }
        } else if (finalAgentRole === 'BUILDER') {
          const buildParsed = parseBuilderSolution(result.rawText)
          if (buildParsed.solution) {
            finalDisplayText = buildParsed.cleanText
            finalSpeechText = buildBuilderSpokenSummary(
              buildParsed.solution,
              settingsRef.current.languageMode,
            )
            resultData = {
              kind: 'builder_solution',
              builderSolution: buildParsed.solution,
            }
          }
        } else if (finalAgentRole === 'CRITIC') {
          const criticParsed = parseCriticReview(result.rawText)
          if (criticParsed.review) {
            finalDisplayText = criticParsed.cleanText
            finalSpeechText = buildCriticSpokenSummary(
              criticParsed.review,
              settingsRef.current.languageMode,
            )
            resultData = {
              kind: 'critic_review',
              criticReview: criticParsed.review,
            }
          }
        } else if (finalAgentRole === 'EVOLVER') {
          const evolverParsed = parseEvolverUpgrade(result.rawText)
          if (evolverParsed.upgrade) {
            finalDisplayText = evolverParsed.cleanText
            finalSpeechText = buildEvolverSpokenSummary(
              evolverParsed.upgrade,
              settingsRef.current.languageMode,
            )
            resultData = {
              kind: 'evolver_upgrade',
              evolverUpgrade: evolverParsed.upgrade,
            }
          }
        } else if (finalAgentRole === 'TRADER') {
          const traderParsed = parseTraderBrief(result.rawText)
          if (traderParsed.brief) {
            finalDisplayText = traderParsed.cleanText
            finalSpeechText = buildTraderSpokenSummary(
              traderParsed.brief,
              settingsRef.current.languageMode,
            )
            resultData = {
              kind: 'trader_brief',
              traderBrief: traderParsed.brief,
              ...(webSources.length > 0 ? { sources: webSources } : {}),
            }
          } else if (webSources.length > 0) {
            resultData = {
              kind: 'web_sources',
              sources: webSources,
            }
          }
        } else if (finalAgentRole === 'MARKETER') {
          const marketerParsed = parseMarketerCampaign(result.rawText)
          if (marketerParsed.campaign) {
            finalDisplayText = marketerParsed.cleanText
            finalSpeechText = buildMarketerSpokenSummary(
              marketerParsed.campaign,
              settingsRef.current.languageMode,
            )
            resultData = {
              kind: 'marketer_campaign',
              marketerCampaign: marketerParsed.campaign,
            }
          }
        } else if (finalAgentRole === 'SALES') {
          const salesParsed = parseSalesOutreach(result.rawText)
          if (salesParsed.outreach) {
            finalDisplayText = salesParsed.cleanText
            finalSpeechText = buildSalesSpokenSummary(
              salesParsed.outreach,
              settingsRef.current.languageMode,
            )
            resultData = {
              kind: 'sales_outreach',
              salesOutreach: salesParsed.outreach,
            }
          }
        } else if (webSources.length > 0) {
          finalAgentRole = 'RESEARCHER'
          if (isPlaceholderSearchReply(finalDisplayText)) {
            const synthesized = buildFallbackHeadlineSummary(
              webSources,
              settingsRef.current.languageMode,
            )
            console.warn(
              '[ULTRON WebSearch] Replaced placeholder LLM reply with headline summary.',
            )
            finalDisplayText = synthesized
            finalSpeechText = synthesized
          }
          resultData = {
            kind: 'web_sources',
            sources: webSources,
          }
        }

        if (
          finalAgentRole === 'RESEARCHER' ||
          finalAgentRole === 'ARCHITECT' ||
          finalAgentRole === 'BUILDER' ||
          finalAgentRole === 'CRITIC' ||
          finalAgentRole === 'EVOLVER' ||
          finalAgentRole === 'TRADER' ||
          finalAgentRole === 'MARKETER' ||
          finalAgentRole === 'SALES'
        ) {
          finalSpeechText = stripUrlsForSpeech(finalSpeechText)
        }

        const modelMessage: ChatMessage = {
          id: makeId('msg-m'),
          role: 'model',
          text: finalDisplayText,
          timestamp: Math.max(Date.now(), userMessage.timestamp + 1),
          action: effectiveAction ?? undefined,
          resultData,
          modelUsed: finalModelUsed,
          agentRole: finalAgentRole,
        }
        appendMessages([modelMessage])

        notifyComplete({
          status: 'done',
          reply: finalDisplayText,
          speechText: finalSpeechText,
          modelUsed: finalModelUsed,
          agentRole: finalAgentRole,
          ...(effectiveAction?.type === 'open_url'
            ? {
                actionUrl: effectiveAction.url,
                actionLabel: effectiveAction.label,
                targetBrowser: effectiveAction.browser,
              }
            : {}),
        })

        if (!skipTts) {
          stateRef.current = 'SPEAKING'
          setAssistantState('SPEAKING')
          setLiveTranscript('')

          await ttsEngine.speak({
            text: finalSpeechText,
            settings: settingsRef.current,
            onFallbackNotice: (title, message) => {
              pushToast({
                kind: 'warning',
                title,
                message,
                durationMs: 6500,
              })
            },
          })
          completedSpokenTurn = true
        }
      } catch (err) {
        if (myTurnId !== turnIdRef.current) {
          notifyComplete({ status: 'done', reply: '' })
          return
        }
        if (abortController.signal.aborted) {
          notifyComplete({ status: 'error', reply: '', error: 'Request cancelled.' })
          return
        }

        const friendlyMessage =
          err instanceof GeminiError
            ? err.userMessage
            : err instanceof Error
              ? err.message
              : 'Something went wrong processing your command.'

        const errorTitle =
          err instanceof GeminiError && typeof err.status === 'number'
            ? err.status > 0
              ? `Gemini Error (HTTP ${err.status})`
              : 'Gemini Network Error'
            : 'ULTRON Error'

        setInlineError(friendlyMessage)
        pushToast({
          kind: 'error',
          title: errorTitle,
          message: friendlyMessage,
          durationMs: 10000,
        })
        notifyComplete({
          status: 'error',
          reply: friendlyMessage,
          error: friendlyMessage,
        })
      } finally {
        finishTurnToFollowUpOrIdle()
      }
    },
    [
      appendMessages,
      clearFollowUpTimers,
      executeAction,
      playConfirmChimeIfEnabled,
      pushToast,
      runGoogleAction,
      runNoteAction,
      scheduleWakeRestart,
      speechSupported,
      stopBargeInListener,
      stopWakeListener,
    ],
  )

  const startCommandListener = useCallback(
    (options?: { followUp?: boolean; deadlineMs?: number }) => {
      const isFollowUp = Boolean(options?.followUp)
      const Ctor = getSpeechRecognitionCtor()
      if (!Ctor) {
        if (isFollowUp) {
          return
        }
        const msg = isDesktopOrbEnv()
          ? 'Use the ULTRON desktop orb mic (click the orb or say "Jaago"). Browser speech recognition is disabled inside QtWebEngine.'
          : 'Speech recognition is not supported in this browser. Use Chrome/Edge or type inside the Conversation drawer.'
        setInlineError(msg)
        pushToast({
          kind: isDesktopOrbEnv() ? 'info' : 'warning',
          title: isDesktopOrbEnv() ? 'Use Desktop Orb Mic' : 'Voice Input Unavailable',
          message: msg,
        })
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        return
      }

      const deadlineMs = isFollowUp
        ? (options?.deadlineMs ?? Date.now() + FOLLOW_UP_WINDOW_MS)
        : 0
      const remainingMs = isFollowUp ? deadlineMs - Date.now() : 0
      if (isFollowUp && remainingMs <= 200) {
        clearFollowUpTimers()
        followUpActiveRef.current = false
        setFollowUpActive(false)
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        setLiveTranscript('')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        return
      }

      ttsEngine.unlockAudio()
      ttsEngine.stop()
      stopWakeListener()
      stopCommandListener()

      const sessionId = commandSessionIdRef.current + 1
      commandSessionIdRef.current = sessionId
      followUpActiveRef.current = isFollowUp
      setFollowUpActive(isFollowUp)

      setInlineError(null)
      setRetryStatus(null)
      setLiveTranscript('')
      pendingTranscriptRef.current = ''

      const rec = new Ctor()
      rec.lang = LANGUAGE_LABELS[settingsRef.current.languageMode].speechLang
      rec.interimResults = true
      rec.continuous = false
      rec.maxAlternatives = 1
      commandRecRef.current = rec

      const exitToIdleAndWake = () => {
        if (sessionId !== commandSessionIdRef.current) return
        stopCommandListener()
        pendingTranscriptRef.current = ''
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        setLiveTranscript('')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
      }

      if (isFollowUp) {
        followUpTimerRef.current = window.setTimeout(() => {
          followUpTimerRef.current = null
          if (sessionId !== commandSessionIdRef.current) return
          if (!pendingTranscriptRef.current.trim()) {
            exitToIdleAndWake()
          }
        }, remainingMs)
      }

      const retryFollowUpIfTimeLeft = () => {
        if (!isFollowUp || sessionId !== commandSessionIdRef.current) return false
        const left = deadlineMs - Date.now()
        if (left <= 300 || !isMountedRef.current) return false
        clearFollowUpTimers()
        followUpEchoTimerRef.current = window.setTimeout(() => {
          followUpEchoTimerRef.current = null
          if (
            sessionId !== commandSessionIdRef.current ||
            !isMountedRef.current ||
            !followUpActiveRef.current ||
            commandRecRef.current
          ) {
            return
          }
          startFollowUpRef.current(deadlineMs)
        }, 120)
        return true
      }

      const commitPending = () => {
        if (sessionId !== commandSessionIdRef.current) return
        if (silenceSubmitTimerRef.current !== null) {
          window.clearTimeout(silenceSubmitTimerRef.current)
          silenceSubmitTimerRef.current = null
        }
        const captured = pendingTranscriptRef.current.trim()
        pendingTranscriptRef.current = ''
        stopCommandListener()
        if (!captured) {
          if (isFollowUp && Date.now() < deadlineMs - 300) {
            startFollowUpRef.current(deadlineMs)
            return
          }
          stateRef.current = 'IDLE'
          setAssistantState('IDLE')
          setLiveTranscript('')
          scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
          return
        }
        if (isFollowUp && matchStopInterrupt(captured)) {
          stateRef.current = 'IDLE'
          setAssistantState('IDLE')
          setLiveTranscript('')
          scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
          return
        }
        void processUserPrompt(captured)
      }

      rec.onstart = () => {
        if (sessionId !== commandSessionIdRef.current) return
        stateRef.current = 'LISTENING'
        setAssistantState('LISTENING')
      }

      rec.onresult = (event) => {
        if (sessionId !== commandSessionIdRef.current) return
        let interim = ''
        let finalText = ''
        for (let i = 0; i < event.results.length; i += 1) {
          const res = event.results[i]
          const phrase = res[0]?.transcript ?? ''
          if (res.isFinal) {
            finalText += `${phrase} `
          } else {
            interim += phrase
          }
        }
        const combined = `${finalText}${interim}`.trim()
        pendingTranscriptRef.current = combined
        setLiveTranscript(combined)

        // Once the user starts speaking inside the 7s follow-up window, don't cut them off
        if (combined && followUpTimerRef.current !== null) {
          window.clearTimeout(followUpTimerRef.current)
          followUpTimerRef.current = null
        }

        if (silenceSubmitTimerRef.current !== null) {
          window.clearTimeout(silenceSubmitTimerRef.current)
        }
        if (finalText.trim()) {
          silenceSubmitTimerRef.current = window.setTimeout(commitPending, 380)
        } else if (interim.trim()) {
          silenceSubmitTimerRef.current = window.setTimeout(commitPending, 1800)
        }
      }

      rec.onerror = (event) => {
        if (sessionId !== commandSessionIdRef.current) return
        if (commandRecRef.current === rec) {
          commandRecRef.current = null
        }
        if (silenceSubmitTimerRef.current !== null) {
          window.clearTimeout(silenceSubmitTimerRef.current)
          silenceSubmitTimerRef.current = null
        }

        // Chrome often emits no-speech after ~4-5s; keep listening until the full 7s window ends
        if (
          isFollowUp &&
          (event.error === 'no-speech' || event.error === 'aborted') &&
          !pendingTranscriptRef.current.trim() &&
          retryFollowUpIfTimeLeft()
        ) {
          return
        }

        const msg = mapSpeechError(event.error)
        if (msg) {
          setInlineError(msg)
          pushToast({ kind: 'error', title: 'Microphone Issue', message: msg, durationMs: 5500 })
        }
        pendingTranscriptRef.current = ''
        clearFollowUpTimers()
        followUpActiveRef.current = false
        setFollowUpActive(false)
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        setLiveTranscript('')
        if (event.error !== 'not-allowed' && event.error !== 'service-not-allowed') {
          scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        }
      }

      rec.onend = () => {
        if (sessionId !== commandSessionIdRef.current) return
        if (commandRecRef.current === rec) {
          commandRecRef.current = null
        }
        const captured = pendingTranscriptRef.current.trim()
        if (captured && stateRef.current === 'LISTENING') {
          commitPending()
        } else if (stateRef.current === 'LISTENING') {
          if (isFollowUp && retryFollowUpIfTimeLeft()) {
            return
          }
          clearFollowUpTimers()
          followUpActiveRef.current = false
          setFollowUpActive(false)
          stateRef.current = 'IDLE'
          setAssistantState('IDLE')
          setLiveTranscript('')
          scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        }
      }

      try {
        stateRef.current = 'LISTENING'
        setAssistantState('LISTENING')
        rec.start()
      } catch {
        if (commandRecRef.current === rec) {
          commandRecRef.current = null
        }
        clearFollowUpTimers()
        followUpActiveRef.current = false
        setFollowUpActive(false)
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        if (!isFollowUp) {
          setInlineError('Could not activate microphone. Click the mic button again to retry.')
        }
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
      }
    },
    [
      clearFollowUpTimers,
      processUserPrompt,
      pushToast,
      scheduleWakeRestart,
      stopCommandListener,
      stopWakeListener,
    ],
  )

  useEffect(() => {
    startFollowUpRef.current = (deadlineMs?: number) => {
      startCommandListener({ followUp: true, deadlineMs })
    }
  }, [startCommandListener])

  const stopAll = useCallback(() => {
    turnIdRef.current += 1
    requestAbortRef.current?.abort()
    requestAbortRef.current = null
    voiceLockAbortRef.current?.abort()
    voiceLockAbortRef.current = null
    voiceLockVerifyingRef.current = false
    stopCommandListener()
    stopBargeInListener()
    ttsEngine.stop()
    wakePausedForTimerSpeechRef.current = false
    pendingTranscriptRef.current = ''
    setReplayingMessageId(null)
    setTestingVoice(false)
    setRetryStatus(null)
    setLiveTranscript('')
    setActiveAgent(null)
    pendingGuardianPromptRef.current = null
    stateRef.current = 'IDLE'
    setAssistantState('IDLE')
    scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
  }, [scheduleWakeRestart, stopBargeInListener, stopCommandListener])

  const toggleListening = useCallback(() => {
    ttsEngine.unlockAudio()
    sfxEngine.unlock()
    const current = stateRef.current
    if (current === 'LISTENING' || current === 'THINKING' || current === 'SPEAKING') {
      stopAll()
      return
    }
    startCommandListener()
  }, [startCommandListener, stopAll])

  // Keep launchWakeRef synced with the latest race-free wake-word starter
  useEffect(() => {
    launchWakeRef.current = () => {
      if (
        !isMountedRef.current ||
        !settingsRef.current.wakeWordEnabled ||
        stateRef.current !== 'IDLE' ||
        wakePausedForTimerSpeechRef.current
      ) {
        return
      }

      if (!speechSupported) {
        setWakeStatus('unavailable')
        return
      }

      // Never overlap with an active command recognition session
      if (commandRecRef.current) {
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        return
      }

      const Ctor = getSpeechRecognitionCtor()
      if (!Ctor) {
        setWakeStatus('unavailable')
        return
      }

      // Ensure any previous wake listener is cleanly torn down before starting a new one
      stopWakeListener()
      const sessionId = wakeSessionIdRef.current + 1
      wakeSessionIdRef.current = sessionId

      const rec = new Ctor()
      rec.continuous = true
      rec.interimResults = true
      rec.lang = LANGUAGE_LABELS[settingsRef.current.languageMode].speechLang
      rec.maxAlternatives = 2
      wakeRecRef.current = rec

      const handleWakeEnded = () => {
        if (sessionId !== wakeSessionIdRef.current) return
        if (wakeRecRef.current === rec) {
          wakeRecRef.current = null
        }
        if (
          isMountedRef.current &&
          settingsRef.current.wakeWordEnabled &&
          stateRef.current === 'IDLE' &&
          !wakePausedForTimerSpeechRef.current
        ) {
          scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        }
      }

      rec.onstart = () => {
        if (sessionId !== wakeSessionIdRef.current) return
        setWakeStatus('armed')
      }

      rec.onresult = (event) => {
        if (
          sessionId !== wakeSessionIdRef.current ||
          stateRef.current !== 'IDLE' ||
          voiceLockVerifyingRef.current
        ) {
          return
        }
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = event.results[i]?.[0]?.transcript ?? ''
          const wake = matchWakeWord(transcript)
          if (wake.matched) {
            stopWakeListener()
            setWakeStatus('paused')

            const proceedAfterWake = (verifiedScore?: number) => {
              if (!isMountedRef.current || stateRef.current !== 'IDLE') return
              playWakeChimeIfEnabled()
              if (wake.commandAfterWake.length >= 2) {
                if (verifiedScore !== undefined) {
                  pushToast({
                    kind: 'success',
                    title: 'Voice Verified',
                    message: `${Math.round(verifiedScore)}% match — executing command.`,
                    durationMs: 2600,
                  })
                }
                void processUserPrompt(wake.commandAfterWake)
              } else {
                pushToast({
                  kind: verifiedScore !== undefined ? 'success' : 'info',
                  title:
                    verifiedScore !== undefined
                      ? `Voice Verified (${Math.round(verifiedScore)}% match)`
                      : 'Wake Word Detected',
                  message: 'Listening for your command...',
                  durationMs: 2400,
                })
                // Short handoff delay ensures the wake recognition releases the mic cleanly
                wakeHandoffTimerRef.current = window.setTimeout(() => {
                  wakeHandoffTimerRef.current = null
                  if (isMountedRef.current && stateRef.current === 'IDLE') {
                    startCommandListener()
                  }
                }, 120)
              }
            }

            if (!settingsRef.current.voiceLockEnabled) {
              proceedAfterWake()
              return
            }

            voiceLockVerifyingRef.current = true
            voiceLockAbortRef.current?.abort()
            const verifyAbort = new AbortController()
            voiceLockAbortRef.current = verifyAbort
            setLiveTranscript('Verifying voiceprint...')

            void (async () => {
              try {
                const status = await fetchVoiceLockStatus(1200)
                if (!isMountedRef.current || verifyAbort.signal.aborted) return
                setVoiceLockStatus(status)

                if (!status.online || !status.enrolled) {
                  // Server offline or not enrolled: gracefully allow normal wake-word usage
                  setLiveTranscript('')
                  proceedAfterWake()
                  return
                }

                const clip = await recordWavClip(VOICE_LOCK_VERIFY_CLIP_MS, {
                  signal: verifyAbort.signal,
                })
                if (!isMountedRef.current || verifyAbort.signal.aborted) return

                const verifyRes = await verifySpeakerVoice(clip)
                if (!isMountedRef.current || verifyAbort.signal.aborted) return

                recordVoiceLockMatch(verifyRes.matched, verifyRes.score)
                setLiveTranscript('')

                if (!verifyRes.matched) {
                  pushToast({
                    kind: 'warning',
                    title: 'Voice Rejected',
                    message: `Voice rejected (${Math.round(verifyRes.score)}% match).`,
                    durationMs: 3600,
                  })
                  scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
                  return
                }

                proceedAfterWake(verifyRes.score)
              } catch (err) {
                if (!isMountedRef.current || verifyAbort.signal.aborted) return
                console.warn('[ULTRON Voice Lock] Verification bypassed due to error:', err)
                setLiveTranscript('')
                setVoiceLockStatus((prev) => ({ ...prev, online: false }))
                proceedAfterWake()
              } finally {
                if (voiceLockAbortRef.current === verifyAbort) {
                  voiceLockAbortRef.current = null
                }
                voiceLockVerifyingRef.current = false
              }
            })()
            return
          }
        }
      }

      rec.onerror = (event) => {
        if (sessionId !== wakeSessionIdRef.current) return

        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          stopWakeListener()
          setWakeStatus('unavailable')
          setSettings((prev) => ({ ...prev, wakeWordEnabled: false }))
          pushToast({
            kind: 'error',
            title: 'Wake Word Disabled',
            message: 'Microphone permission was denied for continuous listening.',
          })
          return
        }

        // Recoverable errors (no-speech, aborted, transient network/audio-capture):
        // tear down stale instance and schedule a single clean 300ms restart.
        if (
          event.error === 'no-speech' ||
          event.error === 'aborted' ||
          event.error === 'network' ||
          event.error === 'audio-capture'
        ) {
          if (wakeRecRef.current === rec) {
            wakeRecRef.current = null
          }
          rec.onstart = null
          rec.onresult = null
          rec.onerror = null
          rec.onend = null
          try {
            rec.abort()
          } catch {
            // Already stopped
          }
          scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        }
      }

      rec.onend = handleWakeEnded

      try {
        rec.start()
      } catch {
        if (wakeRecRef.current === rec) {
          wakeRecRef.current = null
        }
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
      }
    }
  }, [
    playWakeChimeIfEnabled,
    processUserPrompt,
    pushToast,
    recordVoiceLockMatch,
    scheduleWakeRestart,
    speechSupported,
    startCommandListener,
    stopWakeListener,
  ])

  // Manage wake-word enabled/language/state transitions cleanly
  useEffect(() => {
    if (!settings.wakeWordEnabled) {
      stopWakeListener()
      setWakeStatus('off')
      return
    }

    if (!speechSupported) {
      stopWakeListener()
      setWakeStatus('unavailable')
      return
    }

    if (assistantState !== 'IDLE') {
      stopWakeListener()
      setWakeStatus('paused')
      return
    }

    scheduleWakeRestart(WAKE_RESTART_DELAY_MS)

    return () => {
      stopWakeListener()
    }
  }, [
    settings.wakeWordEnabled,
    settings.languageMode,
    assistantState,
    speechSupported,
    scheduleWakeRestart,
    stopWakeListener,
  ])

  // Voice "Stop" / "Chup" / "Quiet" interrupt listener while ULTRON is speaking
  useEffect(() => {
    if (assistantState !== 'SPEAKING' || !settings.wakeWordEnabled || !speechSupported) {
      stopBargeInListener()
      return
    }

    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) return

    let active = true
    const startTimerId = window.setTimeout(() => {
      if (!active || stateRef.current !== 'SPEAKING' || commandRecRef.current || wakeRecRef.current) {
        return
      }

      stopBargeInListener()
      const sessionId = bargeInSessionIdRef.current + 1
      bargeInSessionIdRef.current = sessionId

      const rec = new Ctor()
      rec.continuous = true
      rec.interimResults = true
      rec.lang = LANGUAGE_LABELS[settingsRef.current.languageMode].speechLang
      rec.maxAlternatives = 2
      bargeInRecRef.current = rec

      rec.onresult = (event) => {
        if (sessionId !== bargeInSessionIdRef.current || stateRef.current !== 'SPEAKING') return
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const phrase = event.results[i]?.[0]?.transcript ?? ''
          if (matchStopInterrupt(phrase)) {
            stopAll()
            return
          }
        }
      }

      rec.onerror = () => {
        if (bargeInRecRef.current === rec) {
          bargeInRecRef.current = null
        }
      }

      rec.onend = () => {
        if (bargeInRecRef.current === rec) {
          bargeInRecRef.current = null
        }
      }

      try {
        rec.start()
      } catch {
        if (bargeInRecRef.current === rec) {
          bargeInRecRef.current = null
        }
      }
    }, 260)

    return () => {
      active = false
      window.clearTimeout(startTimerId)
      stopBargeInListener()
    }
  }, [
    assistantState,
    settings.wakeWordEnabled,
    settings.languageMode,
    speechSupported,
    stopAll,
    stopBargeInListener,
  ])

  // Clean up everything on unmount
  useEffect(() => {
    return () => {
      stopWakeListener()
      stopCommandListener()
      stopBargeInListener()
      requestAbortRef.current?.abort()
      ttsEngine.stop()
    }
  }, [stopBargeInListener, stopCommandListener, stopWakeListener])

  const updateSettings = useCallback((patch: Partial<UltronSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }))
  }, [])

  const resetSystemPrompt = useCallback(() => {
    setSettings((prev) => ({ ...prev, systemPrompt: DEFAULT_SYSTEM_PROMPT }))
    pushToast({
      kind: 'info',
      title: 'Persona Reset',
      message: 'Restored default ULTRON system prompt.',
      durationMs: 3000,
    })
  }, [pushToast])

  const handleClearMemory = useCallback(() => {
    memoryEpochRef.current += 1
    localSessionMsgIdsRef.current.clear()
    clearMessages()
    setMessages([])
    if (isSupabaseConfigured) {
      void clearRemoteMemory()
    }
    pushToast({
      kind: 'success',
      title: 'Memory Cleared',
      message: isSupabaseConfigured
        ? 'Conversation history cleared locally and synced via Supabase.'
        : 'Conversation history removed from localStorage.',
      durationMs: 3200,
    })
  }, [pushToast])

  const submitTextCommand = useCallback(
    (text: string) => {
      const cleanedText = stripSurroundingQuotes(text)
      if (!cleanedText) return

      if (stateRef.current === 'SPEAKING' && matchStopInterrupt(cleanedText)) {
        stopAll()
        return
      }

      // Match standalone site names/domains/searches and open synchronously inside the
      // form submit / button click call stack BEFORE any state update, unlock, await, or API call.
      const localSite = matchLocalSiteIntent(cleanedText, settingsRef.current.languageMode)
      const openStatus: OpenTabStatus = localSite
        ? openUrlInNewTab(localSite.action.url)
        : 'blocked'

      ttsEngine.unlockAudio()
      sfxEngine.unlock()
      stopCommandListener()
      void processUserPrompt(
        cleanedText,
        localSite ? { intent: localSite, openStatus, isUserGesture: true } : undefined,
      )
    },
    [processUserPrompt, stopAll, stopCommandListener],
  )

  const replayMessage = useCallback(
    async (messageId: string, text: string) => {
      ttsEngine.unlockAudio()
      sfxEngine.unlock()

      // Clicking replay on the actively playing message stops it immediately
      if (replayingMessageId === messageId && stateRef.current === 'SPEAKING') {
        stopAll()
        return
      }

      const myTurnId = turnIdRef.current + 1
      turnIdRef.current = myTurnId
      requestAbortRef.current?.abort()
      requestAbortRef.current = null
      stopCommandListener()
      stopWakeListener()
      ttsEngine.stop()

      setTestingVoice(false)
      setReplayingMessageId(messageId)
      stateRef.current = 'SPEAKING'
      setAssistantState('SPEAKING')
      setLiveTranscript('')

      try {
        await ttsEngine.speak({
          text,
          settings: settingsRef.current,
          onFallbackNotice: (title, message) => {
            pushToast({
              kind: 'warning',
              title,
              message,
              durationMs: 6500,
            })
          },
        })
      } finally {
        if (myTurnId === turnIdRef.current) {
          setReplayingMessageId(null)
          stateRef.current = 'IDLE'
          setAssistantState('IDLE')
          scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        }
      }
    },
    [
      pushToast,
      replayingMessageId,
      scheduleWakeRestart,
      stopAll,
      stopCommandListener,
      stopWakeListener,
    ],
  )

  const testVoice = useCallback(async () => {
    ttsEngine.unlockAudio()
    sfxEngine.unlock()

    if (testingVoice && stateRef.current === 'SPEAKING') {
      stopAll()
      return
    }

    const myTurnId = turnIdRef.current + 1
    turnIdRef.current = myTurnId
    requestAbortRef.current?.abort()
    requestAbortRef.current = null
    stopCommandListener()
    stopWakeListener()
    stopBargeInListener()
    ttsEngine.stop()

    setReplayingMessageId(null)
    setTestingVoice(true)
    setRetryStatus(null)
    setLiveTranscript('')
    stateRef.current = 'SPEAKING'
    setAssistantState('SPEAKING')

    const lang = settingsRef.current.languageMode
    const sampleLine =
      lang === 'hindi'
        ? 'नमस्ते! मैं अल्ट्रॉन हूँ। वॉइस सिस्टम ऑनलाइन है।'
        : lang === 'hinglish'
          ? 'Hello! Main Ultron hoon. Voice system online aur clear hai.'
          : 'Hello! I am Ultron. Voice output is online and crystal clear.'

    let fallbackNotified = false
    try {
      const result = await ttsEngine.speak({
        text: sampleLine,
        settings: settingsRef.current,
        onFallbackNotice: (title, message) => {
          fallbackNotified = true
          pushToast({
            kind: 'warning',
            title,
            message,
            durationMs: 6500,
          })
        },
      })

      if (myTurnId === turnIdRef.current) {
        if (result.provider === 'elevenlabs') {
          pushToast({
            kind: 'success',
            title: 'ElevenLabs Voice Verified',
            message: `Played cleanly using Voice ID ${result.voiceName || settingsRef.current.elevenLabsVoiceId.trim()}.`,
            durationMs: 4200,
          })
        } else if (result.provider === 'browser' && !fallbackNotified) {
          pushToast({
            kind: 'info',
            title: 'Browser Voice Verified',
            message: result.voiceName
              ? `Played using ${result.voiceName}.`
              : 'Played using default browser voice.',
            durationMs: 4200,
          })
        }
      }
    } finally {
      if (myTurnId === turnIdRef.current) {
        setTestingVoice(false)
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        setLiveTranscript('')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
      }
    }
  }, [
    pushToast,
    scheduleWakeRestart,
    stopAll,
    stopBargeInListener,
    stopCommandListener,
    stopWakeListener,
    testingVoice,
  ])

  const addNote = useCallback(
    (rawText: string) => {
      const text = rawText.trim().slice(0, 220)
      if (!text) return
      sfxEngine.unlock()
      const newNote: UltronNote = {
        id: makeId('note'),
        text,
        completed: false,
        createdAt: Date.now(),
      }
      setNotes((prev) => [newNote, ...prev].slice(0, 120))
      playConfirmChimeIfEnabled()
    },
    [playConfirmChimeIfEnabled],
  )

  const saveCreatorDraftNote = useCallback(
    (draft: CreatorDraft, options?: { silent?: boolean }): boolean => {
      const header = getCreatorDraftNoteHeader(draft.title)
      const current = notesRef.current
      if (current.some((n) => n.text.startsWith(header))) {
        if (!options?.silent) {
          pushToast({
            kind: 'info',
            title: 'Already in Notes',
            message: `“${draft.title}” is already saved in the Notes tab.`,
            durationMs: 2800,
          })
        }
        return false
      }
      const noteText = formatCreatorDraftForNote(draft)
      const newNote: UltronNote = {
        id: makeId('note'),
        text: noteText,
        completed: false,
        createdAt: Date.now(),
      }
      const updated = [newNote, ...current].slice(0, 120)
      notesRef.current = updated
      setNotes(updated)
      playConfirmChimeIfEnabled()
      if (!options?.silent) {
        pushToast({
          kind: 'success',
          title: 'Saved to Notes',
          message: `YouTube draft “${draft.title}” added to Notes.`,
          durationMs: 3200,
        })
      }
      return true
    },
    [playConfirmChimeIfEnabled, pushToast],
  )

  const saveArchitectPlanNote = useCallback(
    (plan: ArchitectPlan, options?: { silent?: boolean }): boolean => {
      const header = getArchitectNoteHeader(plan.goalSummary)
      const current = notesRef.current
      if (current.some((n) => n.text.startsWith(header))) {
        if (!options?.silent) {
          pushToast({
            kind: 'info',
            title: 'Already in Notes',
            message: `“${plan.goalSummary.slice(0, 60)}” is already saved in the Notes tab.`,
            durationMs: 2800,
          })
        }
        return false
      }
      const noteText = formatArchitectPlanForNote(plan)
      const newNote: UltronNote = {
        id: makeId('note'),
        text: noteText,
        completed: false,
        createdAt: Date.now(),
      }
      const updated = [newNote, ...current].slice(0, 120)
      notesRef.current = updated
      setNotes(updated)
      playConfirmChimeIfEnabled()
      if (!options?.silent) {
        pushToast({
          kind: 'success',
          title: 'Plan Saved to Notes',
          message: `Blueprint plan “${plan.goalSummary.slice(0, 60)}” added to Notes.`,
          durationMs: 3200,
        })
      }
      return true
    },
    [playConfirmChimeIfEnabled, pushToast],
  )

  const recordGameBuilderResult = useCallback(
    (bundle: GameBuilderBundle) => {
      const now = Date.now()
      const userMessage: ChatMessage = {
        id: makeId('msg-u'),
        role: 'user',
        text: bundle.prompt,
        timestamp: now,
      }
      const modelMessage: ChatMessage = {
        id: makeId('msg-m'),
        role: 'model',
        text: formatGameBuilderSummaryText(bundle),
        timestamp: now + 1,
        agentRole: 'BUILDER',
        modelUsed: bundle.modelsUsed.builder || 'game-builder',
        resultData: {
          kind: 'game_builder',
          gameBuilder: bundle,
        },
      }
      appendMessages([userMessage, modelMessage])
      playConfirmChimeIfEnabled()
      pushToast({
        kind: 'success',
        title: `Game Ready: ${bundle.storeMetadata.title}`,
        message: 'Saved to Memory with Play Game & Download index.html actions.',
        durationMs: 3600,
      })
    },
    [appendMessages, playConfirmChimeIfEnabled, pushToast],
  )

  const saveTraderBriefNote = useCallback(
    (brief: TraderBrief, options?: { silent?: boolean }): boolean => {
      const header = getTraderNoteHeader(brief.marketSummary)
      const current = notesRef.current
      if (current.some((n) => n.text.startsWith(header))) {
        if (!options?.silent) {
          pushToast({
            kind: 'info',
            title: 'Already in Notes',
            message: `Market brief (${brief.bias}) is already saved in the Notes tab.`,
            durationMs: 2800,
          })
        }
        return false
      }
      const noteText = formatTraderBriefForNote(brief)
      const newNote: UltronNote = {
        id: makeId('note'),
        text: noteText,
        completed: false,
        createdAt: Date.now(),
      }
      const updated = [newNote, ...current].slice(0, 120)
      notesRef.current = updated
      setNotes(updated)
      playConfirmChimeIfEnabled()
      if (!options?.silent) {
        pushToast({
          kind: 'success',
          title: 'Brief Saved to Notes',
          message: `Market brief (${brief.bias}) added to Notes.`,
          durationMs: 3200,
        })
      }
      return true
    },
    [playConfirmChimeIfEnabled, pushToast],
  )

  const toggleNote = useCallback(
    (id: string) => {
      sfxEngine.unlock()
      setNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, completed: !n.completed } : n)),
      )
      playConfirmChimeIfEnabled()
    },
    [playConfirmChimeIfEnabled],
  )

  const deleteNote = useCallback((id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id))
  }, [])

  const clearNotes = useCallback(
    (filter: 'all' | 'completed' = 'all') => {
      setNotes((prev) => (filter === 'completed' ? prev.filter((n) => !n.completed) : []))
      playConfirmChimeIfEnabled()
      pushToast({
        kind: 'success',
        title: filter === 'completed' ? 'Completed Notes Cleared' : 'All Notes Cleared',
        durationMs: 2800,
      })
    },
    [playConfirmChimeIfEnabled, pushToast],
  )

  const quickOpenYouTube = useCallback(() => {
    executeAction(
      {
        type: 'open_url',
        url: 'https://www.youtube.com',
        label: 'YouTube',
      },
      { isUserGesture: true },
    )
    sfxEngine.unlock()
  }, [executeAction])

  const quickStartPomodoro = useCallback(() => {
    sfxEngine.unlock()
    startTimer(25, 'Pomodoro Timer')
  }, [startTimer])

  const quickCheckUnreadEmails = useCallback(async () => {
    ttsEngine.unlockAudio()
    sfxEngine.unlock()
    const myTurnId = turnIdRef.current + 1
    turnIdRef.current = myTurnId
    stopWakeListener()
    stopCommandListener()
    ttsEngine.stop()
    setReplayingMessageId(null)
    setTestingVoice(false)
    setInlineError(null)
    setLiveTranscript('Checking unread emails...')
    stateRef.current = 'THINKING'
    setAssistantState('THINKING')

    try {
      const googleResult = await runGoogleAction(
        {
          type: 'gmail_list',
          unreadOnly: true,
          maxResults: 5,
        },
        'Check my unread emails',
      )
      if (myTurnId !== turnIdRef.current) return

      const modelMessage: ChatMessage = {
        id: makeId('msg-m'),
        role: 'model',
        text: googleResult.spokenText,
        timestamp: Date.now(),
        action: { type: 'gmail_list', unreadOnly: true, maxResults: 5 },
        resultData: googleResult.resultData,
        modelUsed: googleResult.modelUsed,
      }
      appendMessages([modelMessage])

      stateRef.current = 'SPEAKING'
      setAssistantState('SPEAKING')
      setLiveTranscript('')

      await ttsEngine.speak({
        text: googleResult.spokenText,
        settings: settingsRef.current,
        onFallbackNotice: (title, message) => {
          pushToast({ kind: 'warning', title, message, durationMs: 6500 })
        },
      })
    } finally {
      if (myTurnId === turnIdRef.current) {
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        setLiveTranscript('')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
      }
    }
  }, [appendMessages, pushToast, runGoogleAction, scheduleWakeRestart, stopCommandListener, stopWakeListener])

  const toggleTimerPause = useCallback((id: string) => {
    setTimers((prev) =>
      prev.map((t) => (t.id === id && !t.completed ? { ...t, paused: !t.paused } : t)),
    )
  }, [])

  const resetTimer = useCallback((id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id
          ? { ...t, remainingSeconds: t.totalSeconds, paused: false, completed: false }
          : t,
      ),
    )
  }, [])

  const dismissTimer = useCallback((id: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const connectGoogle = useCallback(() => {
    setGoogleAuthError(null)
    setGoogleAuthLoading(true)
    try {
      startGoogleRedirectSignIn(settingsRef.current.googleClientId)
    } catch (err) {
      setGoogleAuthLoading(false)
      const message =
        err instanceof GoogleApiError
          ? err.userMessage
          : err instanceof Error
            ? err.message
            : 'Google Sign-In failed.'
      setGoogleAuthError(message)
      pushToast({
        kind: 'error',
        title: 'Google Sign-In Failed',
        message,
        durationMs: 6500,
      })
    }
  }, [pushToast])

  const disconnectGoogle = useCallback(async () => {
    const current = googleSessionRef.current
    setGoogleSession(null)
    setGoogleAuthError(null)
    await signOutFromGoogle(current)
    pushToast({
      kind: 'info',
      title: 'Google Disconnected',
      message: 'Signed out and cleared local Google access token.',
      durationMs: 3600,
    })
  }, [pushToast])

  const enrollVoiceprint = useCallback(async () => {
    if (voiceLockEnrolling) return

    const status = await refreshVoiceLockStatus()
    if (!status.online) {
      pushToast({
        kind: 'warning',
        title: 'Local Server Offline',
        message: 'Start voice-lock\\start.bat on http://localhost:8765 before enrolling.',
        durationMs: 5500,
      })
      return
    }

    stopWakeListener()
    stopCommandListener()
    stopBargeInListener()
    ttsEngine.stop()

    voiceLockAbortRef.current?.abort()
    const abortController = new AbortController()
    voiceLockAbortRef.current = abortController

    setVoiceLockEnrolling(true)
    setLiveTranscript('Speak "Jaago" clearly for each sample...')

    try {
      const clips: Blob[] = []
      for (let i = 1; i <= VOICE_LOCK_ENROLL_SAMPLES; i += 1) {
        if (abortController.signal.aborted) return
        setVoiceLockEnrollProgress({
          current: i,
          total: VOICE_LOCK_ENROLL_SAMPLES,
          phase: 'recording',
        })
        pushToast({
          kind: 'info',
          title: `Sample ${i}/${VOICE_LOCK_ENROLL_SAMPLES}`,
          message: 'Say "Jaago" clearly now (2.5 seconds)...',
          durationMs: VOICE_LOCK_ENROLL_CLIP_MS,
        })
        const clip = await recordWavClip(VOICE_LOCK_ENROLL_CLIP_MS, {
          signal: abortController.signal,
        })
        clips.push(clip)

        if (i < VOICE_LOCK_ENROLL_SAMPLES && !abortController.signal.aborted) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, 450)
          })
        }
      }

      if (abortController.signal.aborted) return
      setVoiceLockEnrollProgress({
        current: VOICE_LOCK_ENROLL_SAMPLES,
        total: VOICE_LOCK_ENROLL_SAMPLES,
        phase: 'uploading',
      })
      await enrollOwnerVoice(clips)

      if (!isMountedRef.current) return
      setVoiceLockStatus({ online: true, enrolled: true })
      setSettings((prev) => ({ ...prev, voiceLockEnabled: true }))
      playConfirmChimeIfEnabled()
      pushToast({
        kind: 'success',
        title: 'Voiceprint Enrolled',
        message: 'Saved 3-sample owner voiceprint locally (owner.npy) and enabled Voiceprint Lock.',
        durationMs: 5200,
      })
    } catch (err) {
      if (abortController.signal.aborted) return
      const msg =
        err instanceof Error ? err.message : 'Could not complete voiceprint enrollment.'
      pushToast({
        kind: 'error',
        title: 'Enrollment Failed',
        message: msg,
        durationMs: 6500,
      })
    } finally {
      if (voiceLockAbortRef.current === abortController) {
        voiceLockAbortRef.current = null
      }
      if (isMountedRef.current) {
        setVoiceLockEnrolling(false)
        setVoiceLockEnrollProgress(null)
        setLiveTranscript('')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
      }
    }
  }, [
    playConfirmChimeIfEnabled,
    pushToast,
    refreshVoiceLockStatus,
    scheduleWakeRestart,
    stopBargeInListener,
    stopCommandListener,
    stopWakeListener,
    voiceLockEnrolling,
  ])

  const resetVoiceprint = useCallback(async () => {
    try {
      await resetOwnerVoice()
      setVoiceLockStatus((prev) => ({ ...prev, online: true, enrolled: false }))
      setVoiceLockLastMatch(null)
      playConfirmChimeIfEnabled()
      pushToast({
        kind: 'info',
        title: 'Voiceprint Reset',
        message: 'Deleted saved owner.npy voiceprint. Re-enroll anytime.',
        durationMs: 4000,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not reset owner voiceprint.'
      pushToast({
        kind: 'error',
        title: 'Reset Failed',
        message: msg,
        durationMs: 5000,
      })
    }
  }, [playConfirmChimeIfEnabled, pushToast])

  // Expose a lightweight JS bridge for the desktop PyQt6 orb (voice-lock/overlay.py)
  // so spoken desktop queries run through the live web Ultron brain and sync into Memory.
  useEffect(() => {
    const results = new Map<string, UltronBridgeResult>()

    const pruneOldResults = () => {
      const cutoff = Date.now() - 60000
      for (const [id, entry] of results.entries()) {
        if (entry.updatedAt < cutoff) {
          results.delete(id)
        }
      }
    }

    window.__ultronBridge = {
      ready: true,
      submitCommand: (
        requestId: string,
        text: string,
        options?: { skipTts?: boolean; externalUrlOpen?: boolean },
      ) => {
        const cleanId = String(requestId || '').trim()
        const cleanText = String(text || '').trim()
        if (!cleanId || !cleanText) return false

        pruneOldResults()
        const hasGeminiKey = settingsRef.current.geminiApiKey.trim().length > 0
        results.set(cleanId, {
          status: 'pending',
          reply: '',
          hasGeminiKey,
          updatedAt: Date.now(),
        })

        void processUserPrompt(cleanText, {
          skipTts: options?.skipTts ?? true,
          externalUrlOpen: options?.externalUrlOpen ?? false,
          onTurnComplete: (res) => {
            results.set(cleanId, {
              status: res.status,
              reply: res.reply,
              speechText: res.speechText,
              modelUsed: res.modelUsed,
              error: res.error,
              actionUrl: res.actionUrl,
              actionLabel: res.actionLabel,
              targetBrowser: res.targetBrowser,
              agentRole: res.agentRole,
              guardianPending: res.guardianPending,
              hasGeminiKey: settingsRef.current.geminiApiKey.trim().length > 0,
              updatedAt: Date.now(),
            })
          },
        })
        return true
      },
      pollResult: (requestId: string) => {
        const entry = results.get(requestId) ?? null
        if (entry && entry.status !== 'pending') {
          results.delete(requestId)
        }
        return entry
      },
      getState: () => ({
        assistantState: stateRef.current,
        messageCount: messagesRef.current.length,
        hasGeminiKey: settingsRef.current.geminiApiKey.trim().length > 0,
        hasGoogleSession: isSessionValid(googleSessionRef.current),
        lastTtsProvider: ttsEngine.lastProvider,
        lastTtsError: ttsEngine.lastError,
      }),
      stop: () => {
        stopAll()
      },
    }

    return () => {
      delete window.__ultronBridge
    }
  }, [processUserPrompt, stopAll])

  return {
    settings,
    messages,
    notes,
    replayingMessageId,
    testingVoice,
    voiceLockStatus,
    voiceLockChecking,
    voiceLockEnrolling,
    voiceLockEnrollProgress,
    voiceLockLastMatch,
    googleSession: isSessionValid(googleSession) ? googleSession : null,
    googleAuthLoading,
    googleAuthError,
    assistantState,
    liveTranscript,
    retryStatus,
    inlineError,
    toasts,
    timers,
    wakeStatus,
    followUpActive,
    activeAgent,
    speechSupported,
    toggleListening,
    stopAll,
    submitTextCommand,
    replayMessage,
    testVoice,
    refreshVoiceLockStatus,
    enrollVoiceprint,
    resetVoiceprint,
    addNote,
    saveCreatorDraftNote,
    saveArchitectPlanNote,
    saveTraderBriefNote,
    recordGameBuilderResult,
    toggleNote,
    deleteNote,
    clearNotes,
    quickOpenYouTube,
    quickStartPomodoro,
    quickCheckUnreadEmails,
    updateSettings,
    resetSystemPrompt,
    handleClearMemory,
    connectGoogle,
    disconnectGoogle,
    pushToast,
    dismissToast,
    clearInlineError,
    toggleTimerPause,
    resetTimer,
    dismissTimer,
  }
}

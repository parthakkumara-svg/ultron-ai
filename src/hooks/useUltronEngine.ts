import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DEFAULT_SYSTEM_PROMPT,
  GEMINI_MODELS,
  LANGUAGE_LABELS,
  MAX_STORED_MESSAGES,
} from '../constants/defaults'
import { parseGeminiResponse } from '../services/actionParser'
import { GeminiError, generateUltronReply } from '../services/gemini'
import { listGmailMessages } from '../services/gmail'
import {
  consumeGoogleOAuthRedirect,
  GoogleApiError,
  hasGoogleScope,
  isSessionValid,
  signOutFromGoogle,
  startGoogleRedirectSignIn,
} from '../services/googleAuth'
import { createCalendarEvent, listUpcomingCalendarEvents } from '../services/googleCalendar'
import {
  getSpeechRecognitionCtor,
  isSpeechRecognitionSupported,
  mapSpeechError,
  matchWakeWord,
  type SpeechRecognitionInstance,
} from '../services/speech'
import {
  clearMessages,
  loadGoogleSession,
  loadMessages,
  loadSettings,
  saveGoogleSession,
  saveMessages,
  saveSettings,
} from '../services/storage'
import { ttsEngine } from '../services/tts'
import { getYouTubeChannelStats, searchYouTubeVideos } from '../services/youtube'
import type {
  ActionResultData,
  ActiveTimer,
  AssistantState,
  ChatMessage,
  GoogleAuthSession,
  ToastItem,
  UltronAction,
  UltronSettings,
} from '../types/ultron'

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

export type WakeStatus = 'off' | 'armed' | 'paused' | 'unavailable'

const WAKE_RESTART_DELAY_MS = 300

export function useUltronEngine() {
  const [settings, setSettings] = useState<UltronSettings>(() => loadSettings())
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages())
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
  const [speechSupported] = useState<boolean>(() => isSpeechRecognitionSupported())

  const isMountedRef = useRef(true)
  const stateRef = useRef<AssistantState>('IDLE')
  const settingsRef = useRef<UltronSettings>(settings)
  const messagesRef = useRef<ChatMessage[]>(messages)
  const googleSessionRef = useRef<GoogleAuthSession | null>(googleSession)
  const commandRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const commandSessionIdRef = useRef(0)
  const wakeRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const wakeSessionIdRef = useRef(0)
  const wakeRestartTimerRef = useRef<number | null>(null)
  const wakeHandoffTimerRef = useRef<number | null>(null)
  const wakePausedForTimerSpeechRef = useRef(false)
  const requestAbortRef = useRef<AbortController | null>(null)
  const turnIdRef = useRef(0)
  const pendingTranscriptRef = useRef('')
  const silenceSubmitTimerRef = useRef<number | null>(null)
  const launchWakeRef = useRef<() => void>(() => {})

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
    messagesRef.current = messages
    saveMessages(messages)
  }, [messages])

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

  const stopCommandListener = useCallback(() => {
    commandSessionIdRef.current += 1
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
      pushToast({
        kind: 'success',
        title: `${label} Started`,
        message: `Countdown set for ${minutes >= 1 ? `${Number(minutes.toFixed(1))} min` : `${totalSeconds}s`}.`,
        durationMs: 3800,
      })
    },
    [pushToast],
  )

  const executeAction = useCallback(
    (action: UltronAction) => {
      if (action.type === 'start_timer') {
        startTimer(action.minutes, action.label)
        return
      }

      if (action.type === 'open_url') {
        let popupBlocked = false
        try {
          // Do not pass 'noopener' in windowFeatures because spec makes window.open return null
          // even when the tab actually opened. Sever opener manually instead.
          const opened = window.open(action.url, '_blank')
          if (opened && !opened.closed) {
            try {
              opened.opener = null
            } catch {
              // Ignore cross-origin opener restriction
            }
          } else {
            popupBlocked = true
          }
        } catch {
          popupBlocked = true
        }

        if (popupBlocked) {
          pushToast({
            kind: 'action',
            title: 'Pop-up Blocked',
            message: `Your browser blocked opening ${action.label} automatically. Tap the button below to open it.`,
            actionLabel: `Open ${action.label}`,
            actionUrl: action.url,
            durationMs: 0,
          })
        } else {
          pushToast({
            kind: 'info',
            title: `Opened ${action.label}`,
            message: action.url,
            actionLabel: `Open ${action.label} again`,
            actionUrl: action.url,
            durationMs: 6500,
          })
        }
      }
    },
    [pushToast, startTimer],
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
    ): Promise<{ spokenText: string; resultData?: ActionResultData }> => {
      const session = googleSessionRef.current
      if (!isSessionValid(session)) {
        if (session) {
          setGoogleSession(null)
        }
        const message = settingsRef.current.googleClientId.trim()
          ? 'Your Google session is disconnected or expired. Open Settings and click Sign in with Google.'
          : 'Google is not connected yet. Open Settings, enter your Google Client ID, and click Sign in with Google.'
        pushToast({
          kind: 'warning',
          title: 'Google Sign-In Required',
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
              'Gmail access is not granted on your current Google session. Open Settings, sign out, and sign in again to enable Gmail.'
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
                : 'Latest Gmail Message',
              message: `${emails[0].from}: ${emails[0].subject}`,
              actionLabel: 'Open in Gmail',
              actionUrl: emails[0].gmailUrl,
              durationMs: 8500,
            })
          }
          return {
            spokenText: spokenSummary,
            resultData: { kind: 'gmail_messages', emails },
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
          pushToast({
            kind: 'error',
            title: 'Google API Error',
            message: err.userMessage,
            durationMs: 7500,
          })
          return { spokenText: err.userMessage }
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
    [pushToast],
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
                  onFallbackNotice: () => {},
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
    async (rawInput: string) => {
      const prompt = rawInput.trim()
      if (!prompt) {
        setRetryStatus(null)
        setAssistantState('IDLE')
        setLiveTranscript('')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        return
      }

      const myTurnId = turnIdRef.current + 1
      turnIdRef.current = myTurnId

      requestAbortRef.current?.abort()
      const abortController = new AbortController()
      requestAbortRef.current = abortController

      stopWakeListener()
      ttsEngine.stop()
      setInlineError(null)
      setRetryStatus(null)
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
      setMessages((prev) => [...prev, userMessage].slice(-MAX_STORED_MESSAGES))

      try {
        const result = await generateUltronReply(
          prompt,
          priorHistory,
          settingsRef.current,
          abortController.signal,
          ({ attempt, maxRetries, delayMs, reason }) => {
            if (myTurnId !== turnIdRef.current) return
            const secs = (delayMs / 1000).toFixed(delayMs % 1000 === 0 ? 0 : 1)
            setRetryStatus(`${reason} · Retry ${attempt}/${maxRetries} in ${secs}s`)
          },
        )

        if (myTurnId !== turnIdRef.current) return
        setRetryStatus(null)

        if (result.modelUsed !== GEMINI_MODELS[0]) {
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

        let finalDisplayText = parsed.displayText
        let finalSpeechText = parsed.speechText
        let resultData: ActionResultData | undefined

        if (parsed.action) {
          if (
            parsed.action.type === 'calendar_list' ||
            parsed.action.type === 'calendar_create' ||
            parsed.action.type === 'youtube_channel_stats' ||
            parsed.action.type === 'youtube_search' ||
            parsed.action.type === 'gmail_list'
          ) {
            const googleResult = await runGoogleAction(parsed.action)
            if (myTurnId !== turnIdRef.current) return
            finalDisplayText = googleResult.spokenText
            finalSpeechText = googleResult.spokenText
            resultData = googleResult.resultData
          } else {
            executeAction(parsed.action)
          }
        }

        const modelMessage: ChatMessage = {
          id: makeId('msg-m'),
          role: 'model',
          text: finalDisplayText,
          timestamp: Date.now(),
          action: parsed.action ?? undefined,
          resultData,
          modelUsed: result.modelUsed,
        }
        setMessages((prev) => [...prev, modelMessage].slice(-MAX_STORED_MESSAGES))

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
              durationMs: 5200,
            })
          },
        })
      } catch (err) {
        if (myTurnId !== turnIdRef.current) return
        if (abortController.signal.aborted) return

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
      } finally {
        if (myTurnId === turnIdRef.current) {
          if (requestAbortRef.current === abortController) {
            requestAbortRef.current = null
          }
          setRetryStatus(null)
          stateRef.current = 'IDLE'
          setAssistantState('IDLE')
          setLiveTranscript('')
          // Guarantee clean 300ms wake-word restart after TTS or error ends
          scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
        }
      }
    },
    [executeAction, pushToast, runGoogleAction, scheduleWakeRestart, stopWakeListener],
  )

  const startCommandListener = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      const msg =
        'Speech recognition is not supported in this browser. Use Chrome/Edge or type inside the Conversation drawer.'
      setInlineError(msg)
      pushToast({ kind: 'warning', title: 'Voice Input Unavailable', message: msg })
      stateRef.current = 'IDLE'
      setAssistantState('IDLE')
      return
    }

    ttsEngine.unlockAudio()
    ttsEngine.stop()
    stopWakeListener()
    stopCommandListener()

    const sessionId = commandSessionIdRef.current + 1
    commandSessionIdRef.current = sessionId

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

    const commitPending = () => {
      if (sessionId !== commandSessionIdRef.current) return
      if (silenceSubmitTimerRef.current !== null) {
        window.clearTimeout(silenceSubmitTimerRef.current)
        silenceSubmitTimerRef.current = null
      }
      const captured = pendingTranscriptRef.current.trim()
      pendingTranscriptRef.current = ''
      stopCommandListener()
      if (captured) {
        void processUserPrompt(captured)
      } else {
        stateRef.current = 'IDLE'
        setAssistantState('IDLE')
        setLiveTranscript('')
        scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
      }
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
      const msg = mapSpeechError(event.error)
      if (msg) {
        setInlineError(msg)
        pushToast({ kind: 'error', title: 'Microphone Issue', message: msg, durationMs: 5500 })
      }
      pendingTranscriptRef.current = ''
      if (commandRecRef.current === rec) {
        commandRecRef.current = null
      }
      if (silenceSubmitTimerRef.current !== null) {
        window.clearTimeout(silenceSubmitTimerRef.current)
        silenceSubmitTimerRef.current = null
      }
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
      stateRef.current = 'IDLE'
      setAssistantState('IDLE')
      setInlineError('Could not activate microphone. Click the mic button again to retry.')
      scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
    }
  }, [processUserPrompt, pushToast, scheduleWakeRestart, stopCommandListener, stopWakeListener])

  const stopAll = useCallback(() => {
    turnIdRef.current += 1
    requestAbortRef.current?.abort()
    requestAbortRef.current = null
    stopCommandListener()
    ttsEngine.stop()
    wakePausedForTimerSpeechRef.current = false
    pendingTranscriptRef.current = ''
    setRetryStatus(null)
    setLiveTranscript('')
    stateRef.current = 'IDLE'
    setAssistantState('IDLE')
    scheduleWakeRestart(WAKE_RESTART_DELAY_MS)
  }, [scheduleWakeRestart, stopCommandListener])

  const toggleListening = useCallback(() => {
    ttsEngine.unlockAudio()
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
        if (sessionId !== wakeSessionIdRef.current || stateRef.current !== 'IDLE') return
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = event.results[i]?.[0]?.transcript ?? ''
          const wake = matchWakeWord(transcript)
          if (wake.matched) {
            stopWakeListener()
            setWakeStatus('paused')
            if (wake.commandAfterWake.length >= 2) {
              void processUserPrompt(wake.commandAfterWake)
            } else {
              pushToast({
                kind: 'info',
                title: 'Wake Word Detected',
                message: 'Listening for your command...',
                durationMs: 2200,
              })
              // Short handoff delay ensures the wake recognition releases the mic cleanly
              wakeHandoffTimerRef.current = window.setTimeout(() => {
                wakeHandoffTimerRef.current = null
                if (isMountedRef.current && stateRef.current === 'IDLE') {
                  startCommandListener()
                }
              }, 120)
            }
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
    processUserPrompt,
    pushToast,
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

  // Clean up everything on unmount
  useEffect(() => {
    return () => {
      stopWakeListener()
      stopCommandListener()
      requestAbortRef.current?.abort()
      ttsEngine.stop()
    }
  }, [stopCommandListener, stopWakeListener])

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
    clearMessages()
    setMessages([])
    pushToast({
      kind: 'success',
      title: 'Memory Cleared',
      message: 'Conversation history removed from localStorage.',
      durationMs: 3200,
    })
  }, [pushToast])

  const submitTextCommand = useCallback(
    (text: string) => {
      ttsEngine.unlockAudio()
      stopCommandListener()
      void processUserPrompt(text)
    },
    [processUserPrompt, stopCommandListener],
  )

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

  return {
    settings,
    messages,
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
    speechSupported,
    toggleListening,
    stopAll,
    submitTextCommand,
    updateSettings,
    resetSystemPrompt,
    handleClearMemory,
    connectGoogle,
    disconnectGoogle,
    dismissToast,
    clearInlineError,
    toggleTimerPause,
    resetTimer,
    dismissTimer,
  }
}

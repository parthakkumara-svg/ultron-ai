import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_SYSTEM_PROMPT, LANGUAGE_LABELS, MAX_STORED_MESSAGES } from '../constants/defaults'
import { parseGeminiResponse } from '../services/actionParser'
import { GeminiError, generateUltronReply } from '../services/gemini'
import {
  getSpeechRecognitionCtor,
  isSpeechRecognitionSupported,
  mapSpeechError,
  matchWakeWord,
  type SpeechRecognitionInstance,
} from '../services/speech'
import {
  clearMessages,
  loadMessages,
  loadSettings,
  saveMessages,
  saveSettings,
} from '../services/storage'
import { ttsEngine } from '../services/tts'
import type {
  ActiveTimer,
  AssistantState,
  ChatMessage,
  ToastItem,
  UltronAction,
  UltronSettings,
} from '../types/ultron'

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

export type WakeStatus = 'off' | 'armed' | 'paused' | 'unavailable'

export function useUltronEngine() {
  const [settings, setSettings] = useState<UltronSettings>(() => loadSettings())
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages())
  const [assistantState, setAssistantState] = useState<AssistantState>('IDLE')
  const [liveTranscript, setLiveTranscript] = useState('')
  const [inlineError, setInlineError] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [timers, setTimers] = useState<ActiveTimer[]>([])
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>('off')
  const [speechSupported] = useState<boolean>(() => isSpeechRecognitionSupported())

  const stateRef = useRef<AssistantState>('IDLE')
  const settingsRef = useRef<UltronSettings>(settings)
  const messagesRef = useRef<ChatMessage[]>(messages)
  const commandRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const wakeRecRef = useRef<SpeechRecognitionInstance | null>(null)
  const wakeRestartTimerRef = useRef<number | null>(null)
  const requestAbortRef = useRef<AbortController | null>(null)
  const turnIdRef = useRef(0)
  const pendingTranscriptRef = useRef('')
  const silenceSubmitTimerRef = useRef<number | null>(null)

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

  const clearInlineError = useCallback(() => {
    setInlineError(null)
  }, [])

  const stopWakeListener = useCallback(() => {
    if (wakeRestartTimerRef.current !== null) {
      window.clearTimeout(wakeRestartTimerRef.current)
      wakeRestartTimerRef.current = null
    }
    const rec = wakeRecRef.current
    if (rec) {
      wakeRecRef.current = null
      try {
        rec.onresult = null
        rec.onerror = null
        rec.onend = null
        rec.stop()
      } catch {
        // Ignore already stopped
      }
    }
  }, [])

  const stopCommandListener = useCallback(() => {
    if (silenceSubmitTimerRef.current !== null) {
      window.clearTimeout(silenceSubmitTimerRef.current)
      silenceSubmitTimerRef.current = null
    }
    const rec = commandRecRef.current
    if (rec) {
      commandRecRef.current = null
      try {
        rec.onresult = null
        rec.onerror = null
        rec.onend = null
        rec.stop()
      } catch {
        // Ignore already stopped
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
          const opened = window.open(action.url, '_blank', 'noopener,noreferrer')
          if (!opened || opened.closed || typeof opened.closed === 'undefined') {
            popupBlocked = true
          }
        } catch {
          popupBlocked = true
        }

        if (popupBlocked) {
          pushToast({
            kind: 'action',
            title: 'Popup Blocked',
            message: 'Browser blocked the new tab.',
            actionLabel: `Click to open ${action.label}`,
            actionUrl: action.url,
            durationMs: 20000,
          })
        } else {
          pushToast({
            kind: 'info',
            title: `Opened ${action.label}`,
            message: action.url,
            durationMs: 4200,
          })
        }
      }
    },
    [pushToast, startTimer],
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
              void ttsEngine.speak({
                text: alertLine,
                settings: settingsRef.current,
                onFallbackNotice: () => {},
              })
            }
            return { ...timer, remainingSeconds: 0, completed: true }
          }
          return { ...timer, remainingSeconds: nextRemaining }
        }),
      )
    }, 1000)

    return () => window.clearInterval(interval)
  }, [timers, pushToast])

  const processUserPrompt = useCallback(
    async (rawInput: string) => {
      const prompt = rawInput.trim()
      if (!prompt) {
        setAssistantState('IDLE')
        setLiveTranscript('')
        return
      }

      const myTurnId = turnIdRef.current + 1
      turnIdRef.current = myTurnId

      requestAbortRef.current?.abort()
      const abortController = new AbortController()
      requestAbortRef.current = abortController

      ttsEngine.stop()
      setInlineError(null)
      setLiveTranscript(prompt)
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
        )

        if (myTurnId !== turnIdRef.current) return

        const parsed = parseGeminiResponse(result.rawText, prompt)

        const modelMessage: ChatMessage = {
          id: makeId('msg-m'),
          role: 'model',
          text: parsed.displayText,
          timestamp: Date.now(),
          action: parsed.action ?? undefined,
          modelUsed: result.modelUsed,
        }
        setMessages((prev) => [...prev, modelMessage].slice(-MAX_STORED_MESSAGES))

        if (parsed.actionParseWarning) {
          pushToast({
            kind: 'warning',
            title: 'Action Skipped',
            message: parsed.actionParseWarning,
            durationMs: 4500,
          })
        }

        if (parsed.action) {
          executeAction(parsed.action)
        }

        setAssistantState('SPEAKING')
        setLiveTranscript('')

        await ttsEngine.speak({
          text: parsed.speechText,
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

        setInlineError(friendlyMessage)
        pushToast({
          kind: 'error',
          title: 'ULTRON Error',
          message: friendlyMessage,
          durationMs: 6500,
        })
      } finally {
        if (myTurnId === turnIdRef.current) {
          if (requestAbortRef.current === abortController) {
            requestAbortRef.current = null
          }
          setAssistantState('IDLE')
          setLiveTranscript('')
        }
      }
    },
    [executeAction, pushToast],
  )

  const startCommandListener = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      const msg =
        'Speech recognition is not supported in this browser. Use Chrome/Edge or type inside the Conversation drawer.'
      setInlineError(msg)
      pushToast({ kind: 'warning', title: 'Voice Input Unavailable', message: msg })
      setAssistantState('IDLE')
      return
    }

    ttsEngine.unlockAudio()
    ttsEngine.stop()
    stopWakeListener()
    stopCommandListener()

    setInlineError(null)
    setLiveTranscript('')
    pendingTranscriptRef.current = ''

    const rec = new Ctor()
    rec.lang = LANGUAGE_LABELS[settingsRef.current.languageMode].speechLang
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1
    commandRecRef.current = rec

    const commitPending = () => {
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
        setAssistantState('IDLE')
        setLiveTranscript('')
      }
    }

    rec.onstart = () => {
      setAssistantState('LISTENING')
    }

    rec.onresult = (event) => {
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
      const msg = mapSpeechError(event.error)
      if (msg) {
        setInlineError(msg)
        pushToast({ kind: 'error', title: 'Microphone Issue', message: msg, durationMs: 5500 })
      }
      pendingTranscriptRef.current = ''
      commandRecRef.current = null
      setAssistantState('IDLE')
      setLiveTranscript('')
    }

    rec.onend = () => {
      if (commandRecRef.current === rec) {
        commandRecRef.current = null
      }
      const captured = pendingTranscriptRef.current.trim()
      if (captured && stateRef.current === 'LISTENING') {
        commitPending()
      } else if (stateRef.current === 'LISTENING') {
        setAssistantState('IDLE')
        setLiveTranscript('')
      }
    }

    try {
      setAssistantState('LISTENING')
      rec.start()
    } catch {
      commandRecRef.current = null
      setAssistantState('IDLE')
      setInlineError('Could not activate microphone. Click the mic button again to retry.')
    }
  }, [processUserPrompt, pushToast, stopCommandListener, stopWakeListener])

  const stopAll = useCallback(() => {
    turnIdRef.current += 1
    requestAbortRef.current?.abort()
    requestAbortRef.current = null
    stopCommandListener()
    ttsEngine.stop()
    pendingTranscriptRef.current = ''
    setLiveTranscript('')
    setAssistantState('IDLE')
  }, [stopCommandListener])

  const toggleListening = useCallback(() => {
    ttsEngine.unlockAudio()
    const current = stateRef.current
    if (current === 'LISTENING' || current === 'THINKING' || current === 'SPEAKING') {
      stopAll()
      return
    }
    startCommandListener()
  }, [startCommandListener, stopAll])

  // Optional continuous wake-word listener ("Hey Ultron")
  useEffect(() => {
    if (!settings.wakeWordEnabled) {
      stopWakeListener()
      setWakeStatus('off')
      return
    }

    if (!speechSupported) {
      setWakeStatus('unavailable')
      return
    }

    if (assistantState !== 'IDLE') {
      stopWakeListener()
      setWakeStatus('paused')
      return
    }

    let cancelled = false

    const launchWakeListener = () => {
      if (cancelled || !settingsRef.current.wakeWordEnabled || stateRef.current !== 'IDLE') {
        return
      }
      const Ctor = getSpeechRecognitionCtor()
      if (!Ctor) {
        setWakeStatus('unavailable')
        return
      }

      stopWakeListener()
      const rec = new Ctor()
      rec.continuous = true
      rec.interimResults = true
      rec.lang = LANGUAGE_LABELS[settingsRef.current.languageMode].speechLang
      rec.maxAlternatives = 2
      wakeRecRef.current = rec

      rec.onstart = () => {
        if (!cancelled) setWakeStatus('armed')
      }

      rec.onresult = (event) => {
        if (cancelled || stateRef.current !== 'IDLE') return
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
              startCommandListener()
            }
            return
          }
        }
      }

      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          cancelled = true
          stopWakeListener()
          setWakeStatus('unavailable')
          setSettings((prev) => ({ ...prev, wakeWordEnabled: false }))
          pushToast({
            kind: 'error',
            title: 'Wake Word Disabled',
            message: 'Microphone permission was denied for continuous listening.',
          })
        }
      }

      rec.onend = () => {
        if (wakeRecRef.current === rec) {
          wakeRecRef.current = null
        }
        if (!cancelled && settingsRef.current.wakeWordEnabled && stateRef.current === 'IDLE') {
          wakeRestartTimerRef.current = window.setTimeout(launchWakeListener, 650)
        }
      }

      try {
        rec.start()
      } catch {
        wakeRestartTimerRef.current = window.setTimeout(launchWakeListener, 1200)
      }
    }

    const initialTimer = window.setTimeout(launchWakeListener, 280)

    return () => {
      cancelled = true
      window.clearTimeout(initialTimer)
      stopWakeListener()
    }
  }, [
    settings.wakeWordEnabled,
    settings.languageMode,
    assistantState,
    speechSupported,
    processUserPrompt,
    pushToast,
    startCommandListener,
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

  return {
    settings,
    messages,
    assistantState,
    liveTranscript,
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
    dismissToast,
    clearInlineError,
    toggleTimerPause,
    resetTimer,
    dismissTimer,
  }
}

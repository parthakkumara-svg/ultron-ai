import type { UltronAction } from '../types/ultron'

export interface ParsedGeminiReply {
  displayText: string
  speechText: string
  action: UltronAction | null
  actionParseWarning?: string
}

const ACTION_BLOCK_REGEX = /<<ACTION>>([\s\S]*?)<<END>>/gi
const STRAY_ACTION_TAIL_REGEX = /<<ACTION>>[\s\S]*$/i
const STRAY_MARKERS_REGEX = /<<\s*(?:ACTION|END)\s*>>/gi

function isSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  try {
    // Explicitly block non-http(s) URI schemes such as javascript:, data:, vbscript:
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
      return null
    }
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

function validateActionPayload(raw: unknown): UltronAction | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const actionType = record.type

  if (actionType === 'open_url') {
    if (typeof record.url !== 'string') return null
    const safeUrl = isSafeHttpUrl(record.url)
    if (!safeUrl) return null

    let label = typeof record.label === 'string' && record.label.trim() ? record.label.trim() : ''
    if (!label) {
      try {
        label = new URL(safeUrl).hostname.replace(/^www\./, '')
      } catch {
        label = 'Link'
      }
    }
    const rawBrowser =
      typeof record.browser === 'string' ? record.browser.trim().toLowerCase() : ''
    const browser =
      rawBrowser === 'chrome' ||
      rawBrowser === 'edge' ||
      rawBrowser === 'firefox' ||
      rawBrowser === 'brave'
        ? rawBrowser
        : undefined

    return {
      type: 'open_url',
      url: safeUrl,
      label: label.slice(0, 60),
      ...(browser ? { browser } : {}),
    }
  }

  if (actionType === 'start_timer') {
    const rawMinutes =
      typeof record.minutes === 'number'
        ? record.minutes
        : typeof record.minutes === 'string'
          ? Number.parseFloat(record.minutes)
          : Number.NaN

    if (!Number.isFinite(rawMinutes) || rawMinutes <= 0) return null
    const minutes = Math.min(Math.max(rawMinutes, 0.1), 240)
    const label =
      typeof record.label === 'string' && record.label.trim()
        ? record.label.trim().slice(0, 48)
        : 'Ultron Timer'

    return {
      type: 'start_timer',
      minutes,
      label,
    }
  }

  if (actionType === 'calendar_list') {
    const rawDays =
      typeof record.days === 'number'
        ? record.days
        : typeof record.days === 'string'
          ? Number.parseInt(record.days, 10)
          : 7
    const days = Number.isFinite(rawDays) ? Math.min(Math.max(rawDays, 1), 30) : 7
    const todayOnly = Boolean(record.todayOnly)
    const query =
      typeof record.query === 'string' && record.query.trim()
        ? record.query.trim().slice(0, 80)
        : undefined
    return {
      type: 'calendar_list',
      days,
      todayOnly,
      query,
    }
  }

  if (actionType === 'calendar_create') {
    if (typeof record.summary !== 'string' || !record.summary.trim()) return null
    if (typeof record.start !== 'string' || !record.start.trim()) return null

    const parsedStart = new Date(record.start.trim())
    if (Number.isNaN(parsedStart.getTime())) return null

    const rawDuration =
      typeof record.durationMinutes === 'number'
        ? record.durationMinutes
        : typeof record.durationMinutes === 'string'
          ? Number.parseInt(record.durationMinutes, 10)
          : 60
    const durationMinutes = Number.isFinite(rawDuration)
      ? Math.min(Math.max(rawDuration, 5), 480)
      : 60

    return {
      type: 'calendar_create',
      summary: record.summary.trim().slice(0, 120),
      start: record.start.trim(),
      durationMinutes,
      description:
        typeof record.description === 'string' && record.description.trim()
          ? record.description.trim().slice(0, 300)
          : undefined,
      location:
        typeof record.location === 'string' && record.location.trim()
          ? record.location.trim().slice(0, 120)
          : undefined,
    }
  }

  if (actionType === 'youtube_channel_stats') {
    const query =
      typeof record.query === 'string' && record.query.trim()
        ? record.query.trim().slice(0, 80)
        : undefined
    return {
      type: 'youtube_channel_stats',
      query,
    }
  }

  if (actionType === 'youtube_search') {
    if (typeof record.query !== 'string' || !record.query.trim()) return null
    const rawMax =
      typeof record.maxResults === 'number'
        ? record.maxResults
        : typeof record.maxResults === 'string'
          ? Number.parseInt(record.maxResults, 10)
          : 5
    const maxResults = Number.isFinite(rawMax) ? Math.min(Math.max(rawMax, 1), 8) : 5
    return {
      type: 'youtube_search',
      query: record.query.trim().slice(0, 100),
      maxResults,
    }
  }

  if (actionType === 'gmail_list') {
    const unreadOnly = typeof record.unreadOnly === 'boolean' ? record.unreadOnly : true
    const rawMax =
      typeof record.maxResults === 'number'
        ? record.maxResults
        : typeof record.maxResults === 'string'
          ? Number.parseInt(record.maxResults, 10)
          : 5
    const maxResults = Number.isFinite(rawMax) ? Math.min(Math.max(rawMax, 1), 8) : 5
    const query =
      typeof record.query === 'string' && record.query.trim()
        ? record.query.trim().slice(0, 100)
        : undefined
    return {
      type: 'gmail_list',
      unreadOnly,
      maxResults,
      query,
    }
  }

  if (actionType === 'note_add') {
    if (typeof record.text !== 'string' || !record.text.trim()) return null
    return {
      type: 'note_add',
      text: record.text.trim().slice(0, 220),
    }
  }

  if (actionType === 'note_list') {
    const rawFilter = typeof record.filter === 'string' ? record.filter.toLowerCase().trim() : 'pending'
    const filter =
      rawFilter === 'completed' || rawFilter === 'all' ? rawFilter : 'pending'
    return {
      type: 'note_list',
      filter,
    }
  }

  if (actionType === 'note_complete' || actionType === 'note_delete') {
    const rawIdx =
      typeof record.index === 'number'
        ? record.index
        : typeof record.index === 'string'
          ? Number.parseInt(record.index, 10)
          : Number.NaN
    const index = Number.isFinite(rawIdx) && rawIdx >= 1 ? Math.floor(rawIdx) : undefined
    const query =
      typeof record.query === 'string' && record.query.trim()
        ? record.query.trim().slice(0, 100)
        : undefined
    if (index === undefined && !query) return null
    return {
      type: actionType,
      index,
      query,
    }
  }

  if (actionType === 'note_clear') {
    const rawFilter = typeof record.filter === 'string' ? record.filter.toLowerCase().trim() : 'all'
    return {
      type: 'note_clear',
      filter: rawFilter === 'completed' ? 'completed' : 'all',
    }
  }

  return null
}

/**
 * Normalizes known bare URLs when the user's original transcript specifically requested a search/play.
 */
function refineActionWithUserIntent(action: UltronAction, userPrompt: string): UltronAction {
  if (action.type !== 'open_url') return action

  const cleanPrompt = userPrompt.trim()
  const lower = cleanPrompt.toLowerCase()

  try {
    const urlObj = new URL(action.url)
    const isBareYoutube =
      (urlObj.hostname === 'youtube.com' ||
        urlObj.hostname === 'www.youtube.com' ||
        urlObj.hostname === 'm.youtube.com') &&
      (urlObj.pathname === '/' || urlObj.pathname === '') &&
      !urlObj.searchParams.has('v') &&
      !urlObj.searchParams.has('search_query')

    if (isBareYoutube) {
      const ytMatch =
        cleanPrompt.match(/youtube\s+(?:pe|par|on|me)?\s*(.+?)\s*(?:chalao|play|search|lagao|dikhao|chala\s*do)?$/i) ||
        cleanPrompt.match(/(?:play|search)\s+(.+?)\s+(?:on|in)\s+youtube/i)
      const query = ytMatch?.[1]?.trim()
      if (query && !/^(open|kholo|khol\s*do)$/i.test(query)) {
        return {
          type: 'open_url',
          url: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
          label: `YouTube: ${query.slice(0, 32)}`,
        }
      }
    }

    const isBareGoogle =
      (urlObj.hostname === 'google.com' || urlObj.hostname === 'www.google.com') &&
      (urlObj.pathname === '/' || urlObj.pathname === '') &&
      !urlObj.searchParams.has('q')

    if (isBareGoogle) {
      const gMatch =
        cleanPrompt.match(/google\s+(?:pe|par|on)?\s*(.+?)\s*(?:search\s*karo|search|dhoondo|find|kholo)?$/i) ||
        cleanPrompt.match(/(?:search|google)\s+(.+?)$/i)
      const query = gMatch?.[1]?.replace(/\s*(?:on|pe|par)\s*google$/i, '').trim()
      if (query && !/^(open|kholo|khol\s*do)$/i.test(query)) {
        return {
          type: 'open_url',
          url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
          label: `Google: ${query.slice(0, 32)}`,
        }
      }
    }

    if (lower.includes('chatgpt') && urlObj.hostname.includes('openai.com')) {
      return {
        type: 'open_url',
        url: 'https://chatgpt.com',
        label: 'ChatGPT',
      }
    }
  } catch {
    return action
  }

  return action
}

/**
 * Removes markdown syntax, action tags, emojis, and excess whitespace so TTS sounds natural.
 */
export function sanitizeForSpeech(input: string): string {
  if (!input) return ''

  let text = input
    .replace(ACTION_BLOCK_REGEX, ' ')
    .replace(STRAY_ACTION_TAIL_REGEX, ' ')
    .replace(STRAY_MARKERS_REGEX, ' ')
    // Remove fenced code blocks
    .replace(/```[\s\S]*?```/g, ' ')
    // Replace markdown links [label](url) with label
    .replace(/\[([^\]]+)\]\((?:https?:\/\/[^)]+)\)/g, '$1')
    // Remove inline code backticks while preserving inner text
    .replace(/`([^`]*)`/g, '$1')
    // Remove headings, blockquotes, list markers
    .replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+\.)[ \t]+/gm, '')
    // Remove emphasis/strikethrough/tilde/backslash symbols
    .replace(/\*{1,3}|_{1,3}|~~|`/g, '')
    // Strip emojis & pictographic symbols safely
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D]/gu, '')
    // Remove raw standalone URLs from speech
    .replace(/https?:\/\/\S+/g, '')
    // Collapse whitespace
    .replace(/\s+/g, ' ')
    .trim()

  // Remove orphaned lone hash symbols
  text = text.replace(/#/g, '').replace(/\s+/g, ' ').trim()
  return text
}

export function cleanDisplayText(input: string): string {
  if (!input) return ''
  return input
    .replace(ACTION_BLOCK_REGEX, '')
    .replace(STRAY_ACTION_TAIL_REGEX, '')
    .replace(STRAY_MARKERS_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Defensive parser for Gemini responses with optional <<ACTION>>{...}<<END>> tags.
 * Never throws, even on malformed JSON, truncated tags, or empty responses.
 */
export function parseGeminiResponse(rawText: string, userPrompt = ''): ParsedGeminiReply {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return {
      displayText: 'Sorry, I received an empty response. Please try again.',
      speechText: 'Sorry, I received an empty response. Please try again.',
      action: null,
    }
  }

  let extractedAction: UltronAction | null = null
  let actionParseWarning: string | undefined

  try {
    const matches = Array.from(rawText.matchAll(ACTION_BLOCK_REGEX))
    if (matches.length > 0) {
      const candidateRaw = matches[matches.length - 1]?.[1]?.trim() ?? ''
      if (candidateRaw) {
        // Strip accidental markdown code fence inside action tag if Gemini slipped one in
        const unwrapped = candidateRaw
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim()

        try {
          const parsedJson = JSON.parse(unwrapped)
          const validated = validateActionPayload(parsedJson)
          if (validated) {
            extractedAction = refineActionWithUserIntent(validated, userPrompt)
          } else {
            actionParseWarning = 'Ignored an invalid browser action from AI response.'
          }
        } catch {
          actionParseWarning = 'Could not parse action JSON; continuing with voice reply.'
        }
      }
    }
  } catch {
    actionParseWarning = 'Action parser recovered from an unexpected format.'
  }

  const display = cleanDisplayText(rawText)
  const speech = sanitizeForSpeech(display)

  let fallbackText = 'Done.'
  if (extractedAction) {
    switch (extractedAction.type) {
      case 'open_url':
        fallbackText = `Opening ${extractedAction.label}.`
        break
      case 'start_timer':
        fallbackText = `Starting ${extractedAction.label} for ${extractedAction.minutes} minutes.`
        break
      case 'calendar_list':
        fallbackText = 'Checking your Google Calendar.'
        break
      case 'calendar_create':
        fallbackText = `Scheduling ${extractedAction.summary}.`
        break
      case 'youtube_channel_stats':
        fallbackText = extractedAction.query
          ? `Fetching YouTube stats for ${extractedAction.query}.`
          : 'Fetching your YouTube channel stats.'
        break
      case 'youtube_search':
        fallbackText = `Searching YouTube for ${extractedAction.query}.`
        break
      case 'gmail_list':
        fallbackText = extractedAction.unreadOnly
          ? 'Checking your unread Gmail messages.'
          : 'Checking your latest Gmail message.'
        break
      case 'note_add':
        fallbackText = `Saved note: ${extractedAction.text}.`
        break
      case 'note_list':
        fallbackText = 'Checking your notes.'
        break
      case 'note_complete':
        fallbackText = 'Updating your note.'
        break
      case 'note_delete':
        fallbackText = 'Deleting note.'
        break
      case 'note_clear':
        fallbackText = 'Clearing notes.'
        break
    }
  }

  return {
    displayText: display || fallbackText,
    speechText: speech || fallbackText,
    action: extractedAction,
    actionParseWarning,
  }
}

export function formatTimerDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  const pad = (n: number) => n.toString().padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

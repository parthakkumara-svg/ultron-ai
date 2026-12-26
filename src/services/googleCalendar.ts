import type { GoogleCalendarEventItem } from '../types/ultron'
import { GoogleApiError, mapGoogleHttpError } from './googleAuth'

const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'

interface GoogleCalendarApiEvent {
  id?: string
  summary?: string
  location?: string
  htmlLink?: string
  start?: {
    dateTime?: string
    date?: string
  }
  end?: {
    dateTime?: string
    date?: string
  }
}

function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
  } catch {
    return 'Asia/Kolkata'
  }
}

function formatEventTime(isoOrDate: string): string {
  if (!isoOrDate) return 'Scheduled'
  // All-day YYYY-MM-DD date string
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    const parsed = new Date(`${isoOrDate}T00:00:00`)
    if (!Number.isNaN(parsed.getTime())) {
      return `${parsed.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} (All day)`
    }
    return isoOrDate
  }
  const parsed = new Date(isoOrDate)
  if (Number.isNaN(parsed.getTime())) return isoOrDate
  return parsed.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export interface ListEventsOptions {
  days?: number
  todayOnly?: boolean
  query?: string
  maxResults?: number
}

export async function listUpcomingCalendarEvents(
  accessToken: string,
  options: ListEventsOptions = {},
): Promise<{ events: GoogleCalendarEventItem[]; spokenSummary: string }> {
  const now = new Date()
  const timeMin = options.todayOnly
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)
    : now

  const timeMax = options.todayOnly
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)
    : new Date(now.getTime() + Math.min(Math.max(options.days ?? 7, 1), 30) * 86400000)

  const params = new URLSearchParams({
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(Math.min(Math.max(options.maxResults ?? 6, 1), 15)),
  })
  if (options.query?.trim()) {
    params.set('q', options.query.trim())
  }

  let response: Response
  try {
    response = await fetch(`${CALENDAR_BASE}?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  } catch {
    throw new GoogleApiError('Network error reaching Google Calendar API.')
  }

  const data = (await response.json().catch(() => ({}))) as {
    items?: GoogleCalendarApiEvent[]
    error?: { message?: string }
  }

  if (!response.ok) {
    throw mapGoogleHttpError(
      response.status,
      data.error?.message || `HTTP ${response.status}`,
      'Google Calendar API',
    )
  }

  const events: GoogleCalendarEventItem[] = (data.items ?? []).map((item, idx) => ({
    id: item.id || `evt-${idx}`,
    summary: item.summary?.trim() || 'Untitled Event',
    start: formatEventTime(item.start?.dateTime || item.start?.date || ''),
    end: item.end?.dateTime || item.end?.date,
    location: item.location,
    htmlLink: item.htmlLink,
  }))

  if (events.length === 0) {
    const scopeText = options.todayOnly
      ? 'today'
      : `the next ${Math.min(Math.max(options.days ?? 7, 1), 30)} days`
    return {
      events: [],
      spokenSummary: options.query
        ? `I found no calendar events matching ${options.query} for ${scopeText}.`
        : `Your calendar is clear for ${scopeText}. No upcoming events found.`,
    }
  }

  const topPreview = events
    .slice(0, 3)
    .map((e) => `${e.summary} at ${e.start}`)
    .join('; ')
  const moreNote = events.length > 3 ? `, plus ${events.length - 3} more in Memory.` : '.'
  return {
    events,
    spokenSummary: `You have ${events.length} upcoming event${events.length === 1 ? '' : 's'}: ${topPreview}${moreNote}`,
  }
}

export interface CreateEventInput {
  summary: string
  start: string
  durationMinutes?: number
  description?: string
  location?: string
}

export async function createCalendarEvent(
  accessToken: string,
  input: CreateEventInput,
): Promise<{ event: GoogleCalendarEventItem; spokenSummary: string }> {
  const startDate = new Date(input.start)
  if (Number.isNaN(startDate.getTime())) {
    throw new GoogleApiError(
      `Could not schedule "${input.summary}" because the start date/time was invalid. Please include a clear time like "tomorrow at 4 PM".`,
    )
  }

  const durationMinutes = Math.min(Math.max(input.durationMinutes ?? 60, 5), 480)
  const endDate = new Date(startDate.getTime() + durationMinutes * 60000)
  const timeZone = getLocalTimeZone()

  const payload = {
    summary: input.summary.trim() || 'ULTRON Event',
    description: input.description?.trim() || undefined,
    location: input.location?.trim() || undefined,
    start: {
      dateTime: startDate.toISOString(),
      timeZone,
    },
    end: {
      dateTime: endDate.toISOString(),
      timeZone,
    },
  }

  let response: Response
  try {
    response = await fetch(CALENDAR_BASE, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch {
    throw new GoogleApiError('Network error reaching Google Calendar API.')
  }

  const data = (await response.json().catch(() => ({}))) as GoogleCalendarApiEvent & {
    error?: { message?: string }
  }

  if (!response.ok) {
    throw mapGoogleHttpError(
      response.status,
      data.error?.message || `HTTP ${response.status}`,
      'Google Calendar API',
    )
  }

  const created: GoogleCalendarEventItem = {
    id: data.id || `evt-${Date.now()}`,
    summary: data.summary?.trim() || payload.summary,
    start: formatEventTime(data.start?.dateTime || startDate.toISOString()),
    end: data.end?.dateTime || endDate.toISOString(),
    location: data.location || payload.location,
    htmlLink: data.htmlLink,
  }

  return {
    event: created,
    spokenSummary: `Done! Created calendar event ${created.summary} for ${created.start}.`,
  }
}

import type { GmailMessageItem } from '../types/ultron'
import { GoogleApiError, mapGoogleHttpError } from './googleAuth'

const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me/messages'

interface GmailListResponse {
  messages?: Array<{ id?: string; threadId?: string }>
  error?: { message?: string }
}

interface GmailMessageHeader {
  name?: string
  value?: string
}

interface GmailMessageResponse {
  id?: string
  threadId?: string
  snippet?: string
  labelIds?: string[]
  payload?: {
    headers?: GmailMessageHeader[]
  }
  error?: { message?: string }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatSenderName(rawFrom: string): string {
  const cleaned = rawFrom.trim()
  if (!cleaned) return 'Unknown sender'
  // "Display Name <email@domain.com>" -> "Display Name"
  const angleIdx = cleaned.indexOf('<')
  if (angleIdx > 0) {
    const display = cleaned.slice(0, angleIdx).trim().replace(/^["']|["']$/g, '')
    if (display) return display
  }
  return cleaned.replace(/[<>]/g, '').trim()
}

function formatEmailDate(rawDate: string): string {
  if (!rawDate) return ''
  const parsed = new Date(rawDate)
  if (Number.isNaN(parsed.getTime())) return rawDate
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function getHeader(headers: GmailMessageHeader[] | undefined, name: string): string {
  if (!headers) return ''
  const lower = name.toLowerCase()
  const match = headers.find((h) => h.name?.toLowerCase() === lower)
  return match?.value?.trim() || ''
}

export interface ListGmailOptions {
  unreadOnly?: boolean
  maxResults?: number
  query?: string
}

export async function listGmailMessages(
  accessToken: string,
  options: ListGmailOptions = {},
): Promise<{ emails: GmailMessageItem[]; spokenSummary: string }> {
  const unreadOnly = options.unreadOnly !== false
  const maxResults = Math.min(Math.max(options.maxResults ?? 5, 1), 8)

  const queryParts: string[] = []
  if (unreadOnly) queryParts.push('is:unread')
  if (options.query?.trim()) queryParts.push(options.query.trim())

  const params = new URLSearchParams({
    maxResults: String(maxResults),
  })
  if (queryParts.length > 0) {
    params.set('q', queryParts.join(' '))
  }

  let listRes: Response
  try {
    listRes = await fetch(`${GMAIL_BASE}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  } catch {
    throw new GoogleApiError('Network error reaching Gmail API.')
  }

  const listData = (await listRes.json().catch(() => ({}))) as GmailListResponse
  if (!listRes.ok) {
    throw mapGoogleHttpError(
      listRes.status,
      listData.error?.message || `HTTP ${listRes.status}`,
      'Gmail API',
    )
  }

  const ids = (listData.messages ?? [])
    .map((m) => m.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)

  if (ids.length === 0) {
    const emptyMsg = unreadOnly
      ? options.query
        ? `No unread emails found matching ${options.query}.`
        : 'Your inbox is clean — no unread emails right now.'
      : options.query
        ? `No emails found matching ${options.query}.`
        : 'No emails found in your Gmail inbox.'
    return { emails: [], spokenSummary: emptyMsg }
  }

  const detailParams = new URLSearchParams({
    format: 'metadata',
  })
  detailParams.append('metadataHeaders', 'From')
  detailParams.append('metadataHeaders', 'Subject')
  detailParams.append('metadataHeaders', 'Date')

  const detailResults = await Promise.all(
    ids.map(async (id): Promise<GmailMessageItem | null> => {
      try {
        const res = await fetch(`${GMAIL_BASE}/${encodeURIComponent(id)}?${detailParams.toString()}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        if (res.status === 401) {
          throw mapGoogleHttpError(401, 'Invalid credentials', 'Gmail API')
        }
        if (!res.ok) return null
        const data = (await res.json().catch(() => ({}))) as GmailMessageResponse
        const headers = data.payload?.headers
        const from = formatSenderName(getHeader(headers, 'From'))
        const subject = decodeHtmlEntities(getHeader(headers, 'Subject') || '(No subject)')
        const snippet = decodeHtmlEntities(data.snippet || '')
        const date = formatEmailDate(getHeader(headers, 'Date'))
        const isUnread = Array.isArray(data.labelIds) ? data.labelIds.includes('UNREAD') : unreadOnly
        return {
          id: data.id || id,
          threadId: data.threadId,
          from,
          subject,
          snippet: snippet.slice(0, 180),
          date,
          gmailUrl: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(data.threadId || id)}`,
          isUnread,
        }
      } catch (err) {
        if (err instanceof GoogleApiError && err.needsReauth) {
          throw err
        }
        return null
      }
    }),
  )

  const emails = detailResults.filter((item): item is GmailMessageItem => item !== null)
  if (emails.length === 0) {
    return {
      emails: [],
      spokenSummary: 'Found matching emails, but could not load their details right now.',
    }
  }

  if (emails.length === 1) {
    const e = emails[0]
    const snippetPart = e.snippet ? ` Snippet: ${e.snippet.slice(0, 100)}.` : ''
    const label = unreadOnly ? '1 unread email' : 'Your latest email'
    return {
      emails,
      spokenSummary: `${label} is from ${e.from}, subject: ${e.subject}.${snippetPart}`,
    }
  }

  const spokenPreview = emails
    .slice(0, 3)
    .map((e, idx) => {
      const shortSnippet = e.snippet ? ` — ${e.snippet.slice(0, 65)}` : ''
      return `${idx + 1}: from ${e.from}, ${e.subject}${shortSnippet}`
    })
    .join('. ')
  const extra = emails.length > 3 ? `. Plus ${emails.length - 3} more in Memory.` : '.'
  const heading = unreadOnly ? `You have ${emails.length} unread emails.` : `Here are your latest ${emails.length} emails.`

  return {
    emails,
    spokenSummary: `${heading} ${spokenPreview}${extra}`,
  }
}

const GMAIL_NOUN_REGEX = /\b(?:emails?|mails?|inbox|gmail)\b|(?:ईमेल|मेल|इनबॉक्स)/iu
const GMAIL_ACTION_REGEX =
  /\b(?:padh\w*|parh\w*|read|batao|bata|check|dikhao|dikha|show|list|fetch|get|summari[sz]e|summary|kisne|kya\s+aaya|aaye|aaya|who\s+sent|what\s+emails?|any\s+emails?|unread|latest|recent|last|yesterday|today|kal\s*ka|kal\s*ke|kal\s*ki|cal\s*ka|cal\s*ke|cal\s*ki|aaj\s*ka|aaj\s*ke|aaj\s*ki|abhi|naya|naye)\b|(?:पढ़\w*|बताओ|बता|दिखाओ|चेक|कल|आज|नए|नया|किसने)/iu
const GMAIL_NON_READ_GUARD_REGEX =
  /\b(?:note\s+likho|add\s+(?:a\s+)?note|reminder|timer|pomodoro|countdown|alarm|calendar\s+event|schedule\s+(?:a\s+)?meeting|youtube\s+pe|google\s+pe|search\s+.*\s+on\s+(?:youtube|google|amazon|flipkart|wikipedia))\b/i
const GMAIL_BARE_OPEN_REGEX =
  /^(?:hey\s+|ok\s+|jaago\s+|jago\s+|ultron\s+)?(?:open\s+|launch\s+|go\s+to\s+|visit\s+)?(?:gmail|mail|inbox)(?:\s+(?:kholo|khol\s+do|open\s+karo|open|app|website|site))?[.!?।]*$/i

export type GmailListAction = Extract<
  import('../types/ultron').UltronAction,
  { type: 'gmail_list' }
>

/**
 * Deterministically routes English, Hinglish, and Hindi email reading requests
 * (e.g., "Mera email padh kar batao cal ka", "kal ke emails dikhao", "check unread emails")
 * straight to the Gmail API instead of letting Gemini hallucinate lack of inbox access.
 */
export function matchLocalGmailIntent(rawInput: string): GmailListAction | null {
  const prompt = rawInput.trim().replace(/\s+/g, ' ')
  if (!prompt || prompt.length > 180) return null
  if (GMAIL_NON_READ_GUARD_REGEX.test(prompt)) return null
  if (GMAIL_BARE_OPEN_REGEX.test(prompt)) return null
  if (!GMAIL_NOUN_REGEX.test(prompt)) return null
  if (!GMAIL_ACTION_REGEX.test(prompt)) return null

  const lower = prompt.toLowerCase()
  const isYesterday = /\b(?:kal|cal|yesterday)\b|कल/iu.test(lower)
  const isToday = /\b(?:aaj|today)\b|आज/iu.test(lower)
  const wantsUnread = /\b(?:unread|bin\s*padh\w*|unopened)\b/i.test(lower)
  const wantsSingleLatest =
    /\b(?:latest|last)\s+(?:email|mail)\b|\bkisne\s+bheja\b|\bwho\s+sent\b/i.test(lower) &&
    !/\b(?:emails|mails)\b/i.test(lower)

  const queryParts: string[] = []
  if (isYesterday) {
    // Covers yesterday + today cleanly across timezone offsets
    queryParts.push('newer_than:2d')
  } else if (isToday) {
    queryParts.push('newer_than:1d')
  }

  // Optional sender filter: "from amazon" / "emails from github"
  const fromMatch = prompt.match(/\bfrom\s+([a-z0-9@._-]{2,40})\b/i)
  if (fromMatch?.[1]) {
    queryParts.push(`from:${fromMatch[1].trim()}`)
  }

  return {
    type: 'gmail_list',
    unreadOnly: wantsUnread,
    maxResults: wantsSingleLatest ? 1 : isYesterday || isToday ? 6 : 5,
    query: queryParts.length > 0 ? queryParts.join(' ') : undefined,
  }
}

/**
 * Formats fetched Gmail metadata so Gemini can deliver a natural spoken summary
 * strictly grounded in real inbox data.
 */
export function formatEmailsForGemini(
  emails: GmailMessageItem[],
  userPrompt: string,
  filterLabel?: string,
): string {
  const rows = emails
    .map((e, i) => {
      const status = e.isUnread ? 'Unread' : 'Read'
      const dateStr = e.date ? ` | Date: ${e.date}` : ''
      const snippetStr = e.snippet ? ` | Snippet: ${e.snippet}` : ''
      return `${i + 1}. [${status}] From: ${e.from} | Subject: ${e.subject}${dateStr}${snippetStr}`
    })
    .join('\n')

  return [
    `The user asked: "${userPrompt}"`,
    `Here are the REAL emails just fetched from the user's connected Gmail inbox${filterLabel ? ` (filter: ${filterLabel})` : ''}:`,
    rows,
    'Summarize these real emails concisely in 2-4 crisp natural spoken sentences matching the active language mode (Hinglish / English / Hindi). For Hinglish/Hindi replies, write Hindi words in Devanagari script while keeping natural English words (like "boss", "office", "email", "meeting", sender/brand names) in English script for clear eleven_multilingual_v2 pronunciation. Mention who sent them and what they are about. Do NOT emit any <<ACTION>> tag, do NOT use markdown or emojis, and do NOT invent details not listed above.',
  ].join('\n\n')
}

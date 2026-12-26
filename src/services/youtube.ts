import type { YouTubeChannelStats, YouTubeVideoResult } from '../types/ultron'
import { GoogleApiError, mapGoogleHttpError } from './googleAuth'

const YOUTUBE_BASE = 'https://www.googleapis.com/youtube/v3'

interface YouTubeChannelApiItem {
  id?: string
  snippet?: {
    title?: string
    customUrl?: string
    thumbnails?: {
      default?: { url?: string }
    }
  }
  statistics?: {
    subscriberCount?: string
    viewCount?: string
    videoCount?: string
    hiddenSubscriberCount?: boolean
  }
}

interface YouTubeSearchApiItem {
  id?: {
    videoId?: string
    channelId?: string
  }
  snippet?: {
    title?: string
    channelTitle?: string
    publishedAt?: string
    thumbnails?: {
      medium?: { url?: string }
      default?: { url?: string }
    }
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

export function formatCompactCount(raw: string | number | undefined): string {
  if (raw === undefined || raw === null || raw === '') return '0'
  const num = typeof raw === 'number' ? raw : Number.parseInt(raw, 10)
  if (!Number.isFinite(num)) return String(raw)
  try {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(num)
  } catch {
    return num.toLocaleString()
  }
}

export async function getYouTubeChannelStats(
  accessToken: string,
  channelQuery?: string,
): Promise<{ channel: YouTubeChannelStats; spokenSummary: string }> {
  const query = channelQuery?.trim() ?? ''
  let targetChannelId: string | null = null

  if (query) {
    const searchParams = new URLSearchParams({
      part: 'snippet',
      type: 'channel',
      q: query,
      maxResults: '1',
    })
    let searchRes: Response
    try {
      searchRes = await fetch(`${YOUTUBE_BASE}/search?${searchParams.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    } catch {
      throw new GoogleApiError('Network error reaching YouTube Data API.')
    }
    const searchData = (await searchRes.json().catch(() => ({}))) as {
      items?: YouTubeSearchApiItem[]
      error?: { message?: string }
    }
    if (!searchRes.ok) {
      throw mapGoogleHttpError(
        searchRes.status,
        searchData.error?.message || `HTTP ${searchRes.status}`,
        'YouTube Data API v3',
      )
    }
    targetChannelId = searchData.items?.[0]?.id?.channelId ?? null
    if (!targetChannelId) {
      throw new GoogleApiError(`No YouTube channel found for "${query}".`)
    }
  }

  const params = new URLSearchParams({
    part: 'snippet,statistics',
  })
  if (targetChannelId) {
    params.set('id', targetChannelId)
  } else {
    params.set('mine', 'true')
  }

  let response: Response
  try {
    response = await fetch(`${YOUTUBE_BASE}/channels?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  } catch {
    throw new GoogleApiError('Network error reaching YouTube Data API.')
  }

  const data = (await response.json().catch(() => ({}))) as {
    items?: YouTubeChannelApiItem[]
    error?: { message?: string }
  }

  if (!response.ok) {
    throw mapGoogleHttpError(
      response.status,
      data.error?.message || `HTTP ${response.status}`,
      'YouTube Data API v3',
    )
  }

  const item = data.items?.[0]
  if (!item || !item.id) {
    throw new GoogleApiError(
      query
        ? `Could not load stats for "${query}".`
        : 'No YouTube channel is linked to your signed-in Google account.',
    )
  }

  const title = item.snippet?.title?.trim() || 'YouTube Channel'
  const subs = item.statistics?.hiddenSubscriberCount
    ? 'Hidden'
    : formatCompactCount(item.statistics?.subscriberCount)
  const views = formatCompactCount(item.statistics?.viewCount)
  const videos = formatCompactCount(item.statistics?.videoCount)
  const customUrl = item.snippet?.customUrl
  const channelUrl = customUrl
    ? `https://www.youtube.com/${customUrl.startsWith('@') ? customUrl : `@${customUrl}`}`
    : `https://www.youtube.com/channel/${item.id}`

  const channel: YouTubeChannelStats = {
    id: item.id,
    title,
    subscriberCount: subs,
    viewCount: views,
    videoCount: videos,
    customUrl,
    channelUrl,
    thumbnailUrl: item.snippet?.thumbnails?.default?.url,
  }

  const spokenSummary = item.statistics?.hiddenSubscriberCount
    ? `${title} has ${views} total views across ${videos} videos. Subscriber count is hidden.`
    : `${title} has ${subs} subscribers, ${views} total views, and ${videos} videos.`

  return { channel, spokenSummary }
}

export async function searchYouTubeVideos(
  accessToken: string,
  query: string,
  maxResults = 5,
): Promise<{ videos: YouTubeVideoResult[]; spokenSummary: string }> {
  const cleanQuery = query.trim()
  if (!cleanQuery) {
    throw new GoogleApiError('Please provide a YouTube search query.')
  }

  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    q: cleanQuery,
    maxResults: String(Math.min(Math.max(maxResults, 1), 8)),
  })

  let response: Response
  try {
    response = await fetch(`${YOUTUBE_BASE}/search?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  } catch {
    throw new GoogleApiError('Network error reaching YouTube Data API.')
  }

  const data = (await response.json().catch(() => ({}))) as {
    items?: YouTubeSearchApiItem[]
    error?: { message?: string }
  }

  if (!response.ok) {
    throw mapGoogleHttpError(
      response.status,
      data.error?.message || `HTTP ${response.status}`,
      'YouTube Data API v3',
    )
  }

  const videos: YouTubeVideoResult[] = (data.items ?? [])
    .filter((item) => Boolean(item.id?.videoId))
    .map((item) => {
      const videoId = item.id!.videoId!
      return {
        videoId,
        title: decodeHtmlEntities(item.snippet?.title || 'Untitled Video'),
        channelTitle: decodeHtmlEntities(item.snippet?.channelTitle || 'YouTube'),
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
        publishedAt: item.snippet?.publishedAt || '',
        thumbnailUrl:
          item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url,
      }
    })

  if (videos.length === 0) {
    return {
      videos: [],
      spokenSummary: `I didn't find any YouTube videos for ${cleanQuery}.`,
    }
  }

  const top = videos[0]
  return {
    videos,
    spokenSummary: `Found ${videos.length} YouTube results for ${cleanQuery}. Top result is ${top.title} by ${top.channelTitle}. Check Memory for clickable links.`,
  }
}

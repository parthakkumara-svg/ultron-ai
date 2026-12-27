import type { CreatorDraft, LanguageMode } from '../types/ultron'

export const CREATOR_DRAFT_START = '<<CREATOR_DRAFT>>'
export const CREATOR_DRAFT_END = '<<END_DRAFT>>'
export const CREATOR_NOTE_PREFIX = '🎬 YouTube Draft: '

export const CREATOR_STUDIO_DIRECTIVE = `Active agent role: CREATOR — YouTube Creator Studio strategist.
When the user asks for a YouTube video/short idea, script, title, description, tags, hook, or thumbnail prompt, return a complete structured Creator Draft wrapped inside EXACTLY ONE block:

${CREATOR_DRAFT_START}
{
  "title": "Catchy high-CTR title (under 70 chars)",
  "hook": "Punchy first 3 seconds opening line",
  "script": "Short engaging Hinglish/Hindi dialogue or voiceover (use Devanagari for Hindi words, English script for natural English/tech terms)",
  "description": "SEO-friendly description with 3-5 relevant hashtags at the end",
  "tags": "tag1, tag2, tag3, tag4, tag5, tag6",
  "thumbnailPrompt": "Detailed ready-to-use image generation prompt for a high-CTR thumbnail",
  "veoPrompts": [
    "Scene 1 brief cinematic video prompt",
    "Scene 2 brief cinematic video prompt",
    "Scene 3 brief cinematic video prompt"
  ],
  "spokenSummary": "Short 1-sentence natural spoken confirmation with ONLY the catchy title (NO hashtags, NO tags list, NO commas spam, NO markdown)"
}
${CREATOR_DRAFT_END}

Rules:
- Emit VALID double-quoted JSON inside ${CREATOR_DRAFT_START}...${CREATOR_DRAFT_END} (no markdown code fences inside).
- Put ALL draft content inside that JSON block (keep any text outside it to at most 1 brief sentence).
- For Hinglish/Hindi script and spokenSummary, write Hindi words in Devanagari script and keep natural English words in English script so ElevenLabs pronounces them cleanly.
- CRITICAL: Do NOT emit <<ACTION>> open_url or youtube_search tags unless the user explicitly asked to open or play YouTube.`

const DRAFT_BLOCK_REGEX = /<<CREATOR_DRAFT>>([\s\S]*?)<<END_DRAFT>>/i
const FENCED_JSON_REGEX = /```(?:json)?\s*([\s\S]*?)```/i
const STRAY_DRAFT_MARKERS_REGEX = /<<\s*(?:CREATOR_DRAFT|END_DRAFT)\s*>>/gi

function cleanString(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\r\n/g, '\n').trim()
}

function normalizeTags(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim().replace(/^#+/, '') : ''))
      .filter(Boolean)
      .join(', ')
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .join(', ')
  }
  return ''
}

function normalizeVeoPrompts(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .slice(0, 4)
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split('\n')
      .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*•]|Scene\s*\d+:?)\s*/i, '').trim())
      .filter(Boolean)
      .slice(0, 4)
  }
  return []
}

function stripJsonFences(raw: string): string {
  const fenced = raw.match(FENCED_JSON_REGEX)
  if (fenced?.[1]) return fenced[1].trim()
  return raw.trim()
}

function tryParseDraftObject(rawJson: string): CreatorDraft | null {
  try {
    const cleaned = stripJsonFences(rawJson)
    const firstBrace = cleaned.indexOf('{')
    const lastBrace = cleaned.lastIndexOf('}')
    if (firstBrace === -1 || lastBrace <= firstBrace) return null
    const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return null

    const title = cleanString(parsed.title ?? parsed.Title)
    const hook = cleanString(parsed.hook ?? parsed.Hook)
    const script = cleanString(parsed.script ?? parsed.Script)
    const description = cleanString(parsed.description ?? parsed.Description)
    const tags = normalizeTags(parsed.tags ?? parsed.Tags)
    const thumbnailPrompt = cleanString(
      parsed.thumbnailPrompt ?? parsed.thumbnail_prompt ?? parsed.thumbnail ?? parsed['Thumbnail Prompt'],
    )
    const veoPrompts = normalizeVeoPrompts(
      parsed.veoPrompts ??
        parsed.veo_prompts ??
        parsed.videoPrompts ??
        parsed.video_prompts ??
        parsed.scenes ??
        parsed['Video / Veo Prompts'],
    )
    const spokenSummary = cleanString(parsed.spokenSummary ?? parsed.spoken_summary ?? parsed.summary)

    // Require a title and at least one substantive field so random JSON isn't mistaken for a draft
    if (!title || (!hook && !script && !description)) return null

    return {
      title,
      hook,
      script,
      description,
      tags,
      thumbnailPrompt,
      veoPrompts,
      ...(spokenSummary ? { spokenSummary } : {}),
    }
  } catch {
    return null
  }
}

const SECTION_HEADER_REGEX =
  /^\s*(?:#{1,4}\s*)?(?:\*\*|__)?(Title|Hook(?:\s*\([^)]*\))?|Script|Description|Tags|Thumbnail\s*Prompt|Thumbnail|Video\s*\/\s*Veo\s*Prompts|Veo\s*Prompts|Video\s*Prompts)(?:\*\*|__)?\s*[:\-–—]\s*(.*)$/i

function mapHeaderToKey(
  rawHeader: string,
): 'title' | 'hook' | 'script' | 'description' | 'tags' | 'thumbnailPrompt' | 'veoPrompts' | null {
  const h = rawHeader.toLowerCase().trim()
  if (h === 'title') return 'title'
  if (h.startsWith('hook')) return 'hook'
  if (h === 'script') return 'script'
  if (h === 'description') return 'description'
  if (h === 'tags') return 'tags'
  if (h.startsWith('thumbnail')) return 'thumbnailPrompt'
  if (h.includes('veo') || h.includes('video prompt')) return 'veoPrompts'
  return null
}

/**
 * Reconstructs a CreatorDraft from structured labeled markdown/plain text.
 * Used both as a defensive LLM fallback and to rehydrate saved messages after page reload or Supabase sync.
 */
export function parseCreatorDraftFromText(text: string): CreatorDraft | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  const normalized = trimmed.startsWith(CREATOR_NOTE_PREFIX)
    ? `Title: ${trimmed.slice(CREATOR_NOTE_PREFIX.length)}`
    : trimmed

  const lines = normalized.split('\n')
  const buckets: Partial<Record<
    'title' | 'hook' | 'script' | 'description' | 'tags' | 'thumbnailPrompt' | 'veoPrompts',
    string[]
  >> = {}
  let currentKey: keyof typeof buckets | null = null
  let matchedKeys = 0

  for (const line of lines) {
    const match = line.match(SECTION_HEADER_REGEX)
    if (match) {
      const key = mapHeaderToKey(match[1])
      if (key) {
        currentKey = key
        if (!buckets[key]) {
          buckets[key] = []
          matchedKeys += 1
        }
        const inline = match[2].trim().replace(/^\*\*|\*\*$/g, '').trim()
        if (inline) buckets[key]!.push(inline)
        continue
      }
    }
    if (currentKey) {
      buckets[currentKey]!.push(line)
    }
  }

  const title = (buckets.title ?? []).join(' ').trim()
  if (!title || matchedKeys < 3) return null

  const hook = (buckets.hook ?? []).join('\n').trim()
  const script = (buckets.script ?? []).join('\n').trim()
  const description = (buckets.description ?? []).join('\n').trim()
  const tags = normalizeTags((buckets.tags ?? []).join(' ').trim())
  const thumbnailPrompt = (buckets.thumbnailPrompt ?? []).join('\n').trim()
  const veoPrompts = normalizeVeoPrompts((buckets.veoPrompts ?? []).join('\n').trim())

  if (!hook && !script && !description) return null

  return {
    title,
    hook,
    script,
    description,
    tags,
    thumbnailPrompt,
    veoPrompts,
  }
}

export function parseCreatorDraft(rawText: string): {
  draft: CreatorDraft | null
  cleanText: string
} {
  const input = rawText.trim()
  if (!input) return { draft: null, cleanText: '' }

  // 1. Primary path: strict <<CREATOR_DRAFT>>...<<END_DRAFT>> JSON block
  const blockMatch = input.match(DRAFT_BLOCK_REGEX)
  if (blockMatch?.[1]) {
    const draft = tryParseDraftObject(blockMatch[1])
    if (draft) {
      return {
        draft,
        cleanText: formatCreatorDraftText(draft),
      }
    }
  }

  // 2. Fallback: raw or fenced JSON containing creator draft keys
  if (input.includes('"title"') && (input.includes('"script"') || input.includes('"hook"'))) {
    const jsonDraft = tryParseDraftObject(input)
    if (jsonDraft) {
      return {
        draft: jsonDraft,
        cleanText: formatCreatorDraftText(jsonDraft),
      }
    }
  }

  // 3. Fallback: labeled markdown / plain text sections
  const sanitized = input.replace(STRAY_DRAFT_MARKERS_REGEX, '').trim()
  const textDraft = parseCreatorDraftFromText(sanitized)
  if (textDraft) {
    return {
      draft: textDraft,
      cleanText: formatCreatorDraftText(textDraft),
    }
  }

  return { draft: null, cleanText: sanitized }
}

/**
 * Formats a CreatorDraft into clean, readable plain text for "Copy All",
 * localStorage persistence, and schema-free Supabase sync.
 */
export function formatCreatorDraftText(draft: CreatorDraft): string {
  const sections: string[] = [`Title: ${draft.title}`]
  if (draft.hook) sections.push(`Hook: ${draft.hook}`)
  if (draft.script) sections.push(`Script:\n${draft.script}`)
  if (draft.description) sections.push(`Description:\n${draft.description}`)
  if (draft.tags) sections.push(`Tags: ${draft.tags}`)
  if (draft.thumbnailPrompt) sections.push(`Thumbnail Prompt:\n${draft.thumbnailPrompt}`)
  if (draft.veoPrompts.length > 0) {
    sections.push(
      `Video / Veo Prompts:\n${draft.veoPrompts.map((p, i) => `${i + 1}. ${p}`).join('\n')}`,
    )
  }
  return sections.join('\n\n')
}

export function getCreatorDraftNoteHeader(title: string): string {
  return `${CREATOR_NOTE_PREFIX}${title.trim()}`
}

export function formatCreatorDraftForNote(draft: CreatorDraft): string {
  const lines: string[] = [getCreatorDraftNoteHeader(draft.title)]
  if (draft.hook) lines.push(`Hook: ${draft.hook}`)
  if (draft.script) lines.push(`Script: ${draft.script}`)
  if (draft.description) lines.push(`Description: ${draft.description}`)
  if (draft.tags) lines.push(`Tags: ${draft.tags}`)
  if (draft.thumbnailPrompt) lines.push(`Thumbnail Prompt: ${draft.thumbnailPrompt}`)
  if (draft.veoPrompts.length > 0) {
    lines.push(`Video / Veo Prompts:\n${draft.veoPrompts.map((p, i) => `${i + 1}. ${p}`).join('\n')}`)
  }
  return lines.join('\n\n').slice(0, 2400)
}

/**
 * Builds a concise spoken confirmation suitable for ElevenLabs TTS — never reads out
 * hashtags, comma-separated tags, or image/Veo prompt walls.
 */
export function buildCreatorSpokenSummary(
  draft: CreatorDraft,
  savedToNotes: boolean,
  languageMode: LanguageMode,
): string {
  const cleanTitle = draft.title
    .replace(/#[\w\u0900-\u097F]+/g, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (languageMode === 'english') {
    return savedToNotes
      ? `Boss, your YouTube draft is ready and saved to Notes. Title: ${cleanTitle}.`
      : `Boss, your YouTube draft is ready. Title: ${cleanTitle}.`
  }

  if (languageMode === 'hindi') {
    return savedToNotes
      ? `बॉस, यूट्यूब ड्राफ्ट तैयार है और नोट्स में सेव कर दिया है। टाइटल: ${cleanTitle}।`
      : `बॉस, यूट्यूब ड्राफ्ट तैयार है। टाइटल: ${cleanTitle}।`
  }

  return savedToNotes
    ? `Boss, YouTube draft ready है और Notes में save कर दिया है। Title: ${cleanTitle}।`
    : `Boss, YouTube draft ready है। Title: ${cleanTitle}।`
}

export type ThumbnailAspect = '16:9' | '9:16'

/**
 * Builds a free, zero-API-key Pollinations.ai image URL for a YouTube thumbnail (16:9)
 * or vertical Short cover (9:16).
 */
export function buildPollinationsThumbnailUrl(
  prompt: string,
  aspect: ThumbnailAspect = '16:9',
  seed?: number,
): string {
  const cleanPrompt = prompt.trim().slice(0, 600)
  const { width, height } =
    aspect === '9:16' ? { width: 720, height: 1280 } : { width: 1280, height: 720 }
  const resolvedSeed =
    typeof seed === 'number' && Number.isFinite(seed)
      ? Math.abs(Math.floor(seed))
      : Math.floor(Math.random() * 1_000_000_000)

  return `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${width}&height=${height}&nologo=true&seed=${resolvedSeed}`
}

export function buildThumbnailFilename(title: string, aspect: ThumbnailAspect): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  const ratio = aspect === '9:16' ? '9x16' : '16x9'
  return `ultron-thumbnail-${slug || 'draft'}-${ratio}.jpg`
}

import type { CreatorDraft, CreatorStoryboardRow, LanguageMode } from '../types/ultron'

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
  "storyboard": [
    {
      "time": "0–3s",
      "voiceover": "Hook line matching ~2.3 wps pacing",
      "onScreen": "Visual framing or pattern interrupt",
      "caption": "2–5 word caption",
      "brollPrompt": "Concrete Veo / B-roll shot prompt"
    }
  ],
  "spokenSummary": "Short 1-sentence natural spoken confirmation with ONLY the catchy title (NO hashtags, NO tags list, NO table/B-roll prompts, NO markdown)"
}
${CREATOR_DRAFT_END}

Rules:
- Emit VALID double-quoted JSON inside ${CREATOR_DRAFT_START}...${CREATOR_DRAFT_END} (no markdown code fences inside).
- Put ALL draft content inside that JSON block (keep any text outside it to at most 1 brief sentence).
- Keep storyboard rows tight and punchy: **3–5 rows for a 30s Reel/Short** (max 6 rows for longer videos), with ~2–4s cuts, 2–5 word captions, and concise 1-line onScreen & brollPrompt values so generation stays fast and never truncates.
- For Hinglish/Hindi script and spokenSummary, write Hindi words in Devanagari script and keep natural English words in English script so ElevenLabs pronounces them cleanly.
- CRITICAL: Do NOT emit <<ACTION>> open_url or youtube_search tags unless the user explicitly asked to open or play YouTube.`

const DRAFT_BLOCK_REGEX = /<<\s*CREATOR_DRAFT\s*>>([\s\S]*?)(?:<<\s*END(?:_DRAFT)?\s*>?>|$)/i
const STRAY_DRAFT_MARKERS_REGEX = /<<\s*(?:CREATOR_DRAFT|END_DRAFT|END)\s*>?>?/gi

function cleanString(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\r\n/g, '\n').trim()
}

function escapeTableCell(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/\|/g, '/').trim()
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

function splitMarkdownTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

function isSeparatorTableRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

/**
 * Parses a markdown storyboard table (`| Time | Voiceover | On screen | Caption | B-roll / prompt |`)
 * into typed CreatorStoryboardRow entries for reload/Supabase rehydration and plain-text fallbacks.
 */
export function parseStoryboardFromText(text: string): CreatorStoryboardRow[] {
  const rows: CreatorStoryboardRow[] = []
  const lines = text.split('\n')

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line.startsWith('|') || !line.includes('|')) continue
    const cells = splitMarkdownTableRow(line)
    if (cells.length < 3 || isSeparatorTableRow(cells)) continue
    const firstLower = cells[0].toLowerCase()
    if (
      firstLower === 'time' ||
      firstLower === 'timestamp' ||
      (cells[1]?.toLowerCase() === 'voiceover')
    ) {
      continue
    }
    const row: CreatorStoryboardRow = {
      time: cells[0] ?? '',
      voiceover: cells[1] ?? '',
      onScreen: cells[2] ?? '',
      caption: cells[3] ?? '',
      brollPrompt: cells[4] ?? '',
    }
    if (row.time || row.voiceover || row.onScreen || row.brollPrompt) {
      rows.push(row)
    }
    if (rows.length >= 16) break
  }

  return rows
}

function normalizeStoryboard(value: unknown): CreatorStoryboardRow[] {
  if (typeof value === 'string') {
    return parseStoryboardFromText(value)
  }
  if (!Array.isArray(value)) return []

  const rows: CreatorStoryboardRow[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const time = cleanString(rec.time ?? rec.Time ?? rec.timestamp ?? rec.beat)
    const voiceover = cleanString(rec.voiceover ?? rec.Voiceover ?? rec.vo ?? rec.dialogue ?? rec.script)
    const onScreen = cleanString(rec.onScreen ?? rec.on_screen ?? rec['On screen'] ?? rec.visual ?? rec.visuals)
    const caption = cleanString(rec.caption ?? rec.Caption ?? rec.captions)
    const brollPrompt = cleanString(
      rec.brollPrompt ??
        rec.broll_prompt ??
        rec['B-roll / prompt'] ??
        rec.broll ??
        rec.prompt ??
        rec.veoPrompt,
    )
    if (!time && !voiceover && !onScreen && !brollPrompt) continue
    rows.push({
      time: time || `${rows.length * 3}–${(rows.length + 1) * 3}s`,
      voiceover,
      onScreen,
      caption,
      brollPrompt,
    })
    if (rows.length >= 16) break
  }
  return rows
}

export function formatStoryboardTableMarkdown(rows: CreatorStoryboardRow[]): string {
  if (!rows || rows.length === 0) return ''
  const header = '| Time | Voiceover | On screen | Caption | B-roll / prompt |'
  const divider = '| --- | --- | --- | --- | --- |'
  const body = rows.map(
    (r) =>
      `| ${escapeTableCell(r.time)} | ${escapeTableCell(r.voiceover)} | ${escapeTableCell(r.onScreen)} | ${escapeTableCell(r.caption)} | ${escapeTableCell(r.brollPrompt)} |`,
  )
  return [header, divider, ...body].join('\n')
}

function mapDraftObject(parsed: Record<string, unknown>): CreatorDraft | null {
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
  const storyboard = normalizeStoryboard(
    parsed.storyboard ??
      parsed.editPlan ??
      parsed.edit_plan ??
      parsed['Storyboard / Edit Plan'] ??
      parsed.Storyboard,
  )
  const spokenSummary = cleanString(parsed.spokenSummary ?? parsed.spoken_summary ?? parsed.summary)

  // Require a title and at least one substantive field so random JSON isn't mistaken for a draft
  if (!title || (!hook && !script && !description && storyboard.length === 0)) return null

  return {
    title,
    hook,
    script,
    description,
    tags,
    thumbnailPrompt,
    veoPrompts,
    ...(storyboard.length > 0 ? { storyboard } : {}),
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

function decodeJsonStringLiteral(rawContent: string): string {
  try {
    return JSON.parse(`"${rawContent}"`) as string
  } catch {
    return rawContent
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
  }
}

function extractPartialStringField(source: string, keys: string[]): string {
  for (const key of keys) {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`"${escapedKey}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`, 'i')
    const match = source.match(re)
    if (match?.[1] !== undefined) {
      return cleanString(decodeJsonStringLiteral(match[1]))
    }
  }
  return ''
}

function extractPartialStringArray(source: string, keys: string[]): string[] {
  for (const key of keys) {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const startMatch = source.match(new RegExp(`"${escapedKey}"\\s*:\\s*\\[`, 'i'))
    if (!startMatch || startMatch.index === undefined) continue
    const slice = source.slice(startMatch.index + startMatch[0].length)
    const items: string[] = []
    let i = 0
    while (i < slice.length) {
      const ch = slice[i]
      if (ch === ']') break
      if (ch === '"') {
        let j = i + 1
        let escaped = false
        while (j < slice.length) {
          const c = slice[j]
          if (escaped) {
            escaped = false
          } else if (c === '\\') {
            escaped = true
          } else if (c === '"') {
            items.push(cleanString(decodeJsonStringLiteral(slice.slice(i + 1, j))))
            i = j
            break
          }
          j += 1
        }
        if (j >= slice.length) break
      }
      i += 1
    }
    if (items.length > 0) return items
  }
  return []
}

function extractCompleteStoryboardObjects(source: string): CreatorStoryboardRow[] {
  const startMatch = source.match(/"(?:storyboard|editPlan|edit_plan|Storyboard \/ Edit Plan)"\s*:\s*\[/i)
  if (!startMatch || startMatch.index === undefined) return []
  const slice = source.slice(startMatch.index + startMatch[0].length)
  const rawObjects: unknown[] = []

  let depth = 0
  let objStart = -1
  let inString = false
  let escaped = false

  for (let i = 0; i < slice.length; i += 1) {
    const ch = slice[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === ']' && depth === 0) break
    if (ch === '{') {
      if (depth === 0) objStart = i
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0 && objStart !== -1) {
        try {
          rawObjects.push(JSON.parse(slice.slice(objStart, i + 1)))
        } catch {
          // Skip malformed trailing object cleanly
        }
        objStart = -1
      }
    }
  }

  return normalizeStoryboard(rawObjects)
}

function repairTruncatedJson(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf('{')
  if (start === -1) return null
  let snippet = raw.slice(start).trim()
  // Strip any trailing dangling escape or incomplete punctuation
  snippet = snippet.replace(/\\+$/, '')

  const stack: string[] = []
  let inString = false
  let escaped = false
  for (let i = 0; i < snippet.length; i += 1) {
    const ch = snippet[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') stack.push('}')
    else if (ch === '[') stack.push(']')
    else if ((ch === '}' || ch === ']') && stack.length > 0 && stack[stack.length - 1] === ch) {
      stack.pop()
    }
  }

  let candidate = snippet
  if (inString) candidate += '"'
  // Drop trailing dangling comma or key/colon with no value
  candidate = candidate.replace(/,\s*("[^"]*"\s*:\s*)?$/, '')
  candidate = candidate.replace(/,\s*$/, '')
  if (stack.length > 0) {
    candidate += stack.reverse().join('')
  }

  try {
    const parsed = JSON.parse(candidate) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    return null
  }
  return null
}

/**
 * Recovers valid CreatorDraft fields from truncated or slightly malformed JSON
 * (e.g., missing closing delimiter or trailing `}` cut off mid-storyboard).
 */
function recoverPartialDraftObject(raw: string): CreatorDraft | null {
  const repaired = repairTruncatedJson(raw)
  if (repaired) {
    const mapped = mapDraftObject(repaired)
    if (mapped) return mapped
  }

  if (!raw.includes('"title"') && !raw.includes('"Title"')) return null

  const title = extractPartialStringField(raw, ['title', 'Title'])
  const hook = extractPartialStringField(raw, ['hook', 'Hook'])
  const script = extractPartialStringField(raw, ['script', 'Script'])
  const description = extractPartialStringField(raw, ['description', 'Description'])
  const tagsStr =
    extractPartialStringField(raw, ['tags', 'Tags']) ||
    extractPartialStringArray(raw, ['tags', 'Tags']).join(', ')
  const thumbnailPrompt = extractPartialStringField(raw, [
    'thumbnailPrompt',
    'thumbnail_prompt',
    'thumbnail',
    'Thumbnail Prompt',
  ])
  const veoPrompts = normalizeVeoPrompts(
    extractPartialStringArray(raw, [
      'veoPrompts',
      'veo_prompts',
      'videoPrompts',
      'video_prompts',
      'scenes',
    ]),
  )
  const storyboard = extractCompleteStoryboardObjects(raw)
  const spokenSummary = extractPartialStringField(raw, ['spokenSummary', 'spoken_summary', 'summary'])

  if (!title || (!hook && !script && !description && storyboard.length === 0)) return null

  return {
    title,
    hook,
    script,
    description,
    tags: normalizeTags(tagsStr),
    thumbnailPrompt,
    veoPrompts,
    ...(storyboard.length > 0 ? { storyboard } : {}),
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

function tryParseDraftObject(rawJson: string): CreatorDraft | null {
  const trySlice = (source: string): CreatorDraft | null => {
    const firstBrace = source.indexOf('{')
    const lastBrace = source.lastIndexOf('}')
    if (firstBrace === -1 || lastBrace <= firstBrace) return null
    try {
      const parsed = JSON.parse(source.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      return mapDraftObject(parsed)
    } catch {
      return null
    }
  }

  const trimmed = rawJson.trim()
  const direct = trySlice(trimmed)
  if (direct) return direct

  const outerFenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (outerFenced?.[1]) {
    const fencedDraft = trySlice(outerFenced[1].trim())
    if (fencedDraft) return fencedDraft
    return recoverPartialDraftObject(outerFenced[1].trim())
  }

  return recoverPartialDraftObject(trimmed)
}

const SECTION_HEADER_REGEX =
  /^\s*(?:#{1,4}\s*)?(?:\*\*|__)?(Title|Hook(?:\s*\([^)]*\))?|Script|Description|Tags|Thumbnail\s*Prompt|Thumbnail|Video\s*\/\s*Veo\s*Prompts|Veo\s*Prompts|Video\s*Prompts|Storyboard(?:\s*\/\s*Edit\s*Plan)?|Edit\s*Plan)(?:\*\*|__)?\s*[:\-–—]\s*(.*)$/i

type DraftSectionKey =
  | 'title'
  | 'hook'
  | 'script'
  | 'description'
  | 'tags'
  | 'thumbnailPrompt'
  | 'veoPrompts'
  | 'storyboard'

function mapHeaderToKey(rawHeader: string): DraftSectionKey | null {
  const h = rawHeader.toLowerCase().trim()
  if (h === 'title') return 'title'
  if (h.startsWith('hook')) return 'hook'
  if (h === 'script') return 'script'
  if (h === 'description') return 'description'
  if (h === 'tags') return 'tags'
  if (h.startsWith('thumbnail')) return 'thumbnailPrompt'
  if (h.includes('veo') || h.includes('video prompt')) return 'veoPrompts'
  if (h.includes('storyboard') || h.includes('edit plan')) return 'storyboard'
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
  const buckets: Partial<Record<DraftSectionKey, string[]>> = {}
  let currentKey: DraftSectionKey | null = null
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
  const storyboard = parseStoryboardFromText(
    buckets.storyboard ? buckets.storyboard.join('\n') : normalized,
  )

  if (!hook && !script && !description) return null

  return {
    title,
    hook,
    script,
    description,
    tags,
    thumbnailPrompt,
    veoPrompts,
    ...(storyboard.length > 0 ? { storyboard } : {}),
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
  if (draft.storyboard && draft.storyboard.length > 0) {
    sections.push(`Storyboard / Edit Plan:\n${formatStoryboardTableMarkdown(draft.storyboard)}`)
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
  if (draft.storyboard && draft.storyboard.length > 0) {
    lines.push(`Storyboard / Edit Plan:\n${formatStoryboardTableMarkdown(draft.storyboard)}`)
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

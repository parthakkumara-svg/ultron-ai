import { generateOrchestratedReply } from './orchestrator'
import {
  cleanString,
  cleanStringArray,
  parseBuilderSolution,
  parseCriticReview,
  parseJsonObjectSafe,
} from './specialistAgents'
import type {
  AgentRole,
  BuilderCodeBlock,
  ChatMessage,
  CriticReview,
  GameBuilderBundle,
  GameBuilderConcept,
  GameBuilderMetadata,
  UltronSettings,
} from '../types/ultron'

export type GameBuilderStageStatus = 'pending' | 'running' | 'done' | 'error'

export interface GameBuilderProgress {
  stepIndex: number
  role: AgentRole
  label: string
  status: GameBuilderStageStatus
  modelUsed?: string
  note?: string
}

export const CRAZYGAMES_SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js'

const GAME_CONCEPT_START = '<<GAME_CONCEPT>>'
const GAME_CONCEPT_END = '<<END_CONCEPT>>'
const GAME_METADATA_START = '<<GAME_METADATA>>'
const GAME_METADATA_END = '<<END_METADATA>>'

export const GAME_BUILDER_QUICK_IDEAS = [
  'Neon Space Dodger with power-ups & escalating waves',
  'Cyber Brick Breaker with glowing particles & combos',
  'Endless Rooftop Runner with double jump & shields',
  'Retro Synth Snake with portals & speed boosts',
] as const

const GAME_BUILDER_INTENT_REGEX =
  /\b(?:game[- ]builder|crazy\s*games|html5\s+game|browser\s+game|canvas\s+game|playable\s+game|single[- ]file\s+game)\b|\b(?:build|make|create|generate|code)\s+(?:a|an|me\s+a|ek)?\s*(?:playable\s+|html5\s+|2d\s+|arcade\s+|retro\s+|neon\s+|mini\s+)?game\b|\bgame\s+banao\b/i

const GAME_EXCLUDE_REGEX =
  /\b(?:youtube\s+(?:video|short)|video\s+idea|thumbnail|game\s+theory|review\s+game|open\s+game)\b/i

/**
 * Detects explicit requests intended for the 4-agent Game Builder pipeline.
 */
export function isGameBuilderIntent(text: string): boolean {
  const cleaned = text.trim()
  if (!cleaned || GAME_EXCLUDE_REGEX.test(cleaned)) return false
  return GAME_BUILDER_INTENT_REGEX.test(cleaned)
}

function isPlayableHtmlSnippet(code: string): boolean {
  const trimmed = code.trim()
  if (trimmed.length < 180) return false
  const hasDoc = /<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed)
  if (!hasDoc) return false
  const hasScript = /<script[\s>]/i.test(trimmed)
  const hasInteractiveSurface = /<canvas[\s>]|requestAnimationFrame|document\.createElement\s*\(\s*['"]canvas['"]\s*\)/i.test(trimmed)
  return hasScript && hasInteractiveSurface
}

/**
 * Returns the first self-contained playable HTML5 game block inside a `02 BUILDER` card, if any.
 */
export function extractHtmlGameFromCodeBlocks(codeBlocks: BuilderCodeBlock[]): string | null {
  for (const block of codeBlocks) {
    const lang = (block.language || '').toLowerCase()
    const isHtmlLike =
      lang === 'html' || lang === 'htm' || lang === 'xml' || /index\.html/i.test(block.label ?? '')
    if (isHtmlLike && isPlayableHtmlSnippet(block.code)) {
      return ensureCompleteHtmlDocument(block.code)
    }
  }
  for (const block of codeBlocks) {
    if (isPlayableHtmlSnippet(block.code)) {
      return ensureCompleteHtmlDocument(block.code)
    }
  }
  return null
}

/**
 * Extracts a self-contained HTML5 document from raw `02 BUILDER` output
 * (handles raw fenced ```html blocks, direct HTML, or <<BUILDER_SOLUTION>> JSON).
 */
export function extractHtmlGameDocument(rawText: string): string {
  const input = rawText.trim()
  if (!input) return ''

  // 1. Prefer direct ```html ... ``` fenced block (zero JSON escaping overhead)
  const fencedHtml = input.match(/```(?:html|htm)\s*\n([\s\S]*?)```/i)
  if (fencedHtml?.[1] && /<html|<!doctype\s+html/i.test(fencedHtml[1])) {
    return ensureCompleteHtmlDocument(fencedHtml[1])
  }

  // 2. Handle unclosed leading ```html fence if truncated slightly at EOF
  const unclosedFence = input.match(/```(?:html|htm)\s*\n([\s\S]*)$/i)
  if (unclosedFence?.[1] && /<!doctype\s+html|<html/i.test(unclosedFence[1])) {
    return ensureCompleteHtmlDocument(unclosedFence[1].replace(/```\s*$/, ''))
  }

  // 3. Direct HTML document in raw text
  const docStart = input.search(/<!doctype\s+html|<html[\s>]/i)
  if (docStart !== -1 && !input.slice(0, docStart).includes('<<BUILDER_SOLUTION>>')) {
    const docEndMatch = /<\/html>/i.exec(input.slice(docStart))
    const slice = docEndMatch
      ? input.slice(docStart, docStart + docEndMatch.index + docEndMatch[0].length)
      : input.slice(docStart)
    if (slice.length > 80) {
      return ensureCompleteHtmlDocument(slice)
    }
  }

  // 4. Fallback: model wrapped output inside <<BUILDER_SOLUTION>> JSON
  const parsed = parseBuilderSolution(input)
  if (parsed.solution?.codeBlocks?.length) {
    const htmlFromBlocks = extractHtmlGameFromCodeBlocks(parsed.solution.codeBlocks)
    if (htmlFromBlocks) return htmlFromBlocks
    const firstHtml = parsed.solution.codeBlocks.find(
      (b) => b.language === 'html' || /<html|<!doctype/i.test(b.code),
    )
    if (firstHtml) return ensureCompleteHtmlDocument(firstHtml.code)
  }

  return ''
}

function ensureCompleteHtmlDocument(rawHtml: string): string {
  let html = rawHtml.trim()
  if (!/<!doctype\s+html/i.test(html) && /^<html/i.test(html)) {
    html = `<!DOCTYPE html>\n${html}`
  }
  if (/<html[\s>]/i.test(html) && !/<\/html>/i.test(html)) {
    if (/<script[\s>]/i.test(html) && !/<\/script>/i.test(html)) {
      html = `${html}\n</script>`
    }
    if (/<body[\s>]/i.test(html) && !/<\/body>/i.test(html)) {
      html = `${html}\n</body>`
    }
    html = `${html}\n</html>`
  }
  return html
}

/**
 * Guarantees the official CrazyGames SDK v3 script tag is present when toggle is ON.
 * Never injects any Ultron-branded globals, buttons, or overlays into the game file.
 */
export function ensureCrazyGamesSdkHooks(htmlCode: string): string {
  if (!htmlCode.trim()) return htmlCode
  if (/sdk\.crazygames\.com\/crazygames-sdk-v3\.js/i.test(htmlCode)) {
    return htmlCode
  }
  const sdkTag = `  <script src="${CRAZYGAMES_SDK_URL}"></script>`
  if (/<\/head>/i.test(htmlCode)) {
    return htmlCode.replace(/<\/head>/i, `${sdkTag}\n</head>`)
  }
  if (/<head[^>]*>/i.test(htmlCode)) {
    return htmlCode.replace(/<head[^>]*>/i, (m) => `${m}\n${sdkTag}`)
  }
  if (/<html[^>]*>/i.test(htmlCode)) {
    return htmlCode.replace(/<html[^>]*>/i, (m) => `${m}\n<head>\n${sdkTag}\n</head>`)
  }
  return `${sdkTag}\n${htmlCode}`
}

/**
 * Strips any accidental CrazyGames SDK external script tag when the toggle is OFF
 * so the downloaded index.html remains 100% standalone.
 */
export function stripCrazyGamesSdkScript(htmlCode: string): string {
  return htmlCode.replace(
    /\s*<script[^>]*src=["']https?:\/\/sdk\.crazygames\.com\/crazygames-sdk-v3\.js["'][^>]*>\s*<\/script>\s*/gi,
    '\n',
  )
}

/**
 * Triggers a direct download of the generated single-file game as `index.html`.
 */
export function downloadGameHtml(htmlCode: string, filename = 'index.html'): void {
  const blob = new Blob([htmlCode], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener noreferrer'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function extractBetween(raw: string, start: string, end: string): string {
  const s = raw.toUpperCase().indexOf(start.toUpperCase())
  if (s === -1) return raw.trim()
  const after = s + start.length
  const e = raw.toUpperCase().indexOf(end.toUpperCase(), after)
  return (e === -1 ? raw.slice(after) : raw.slice(after, e)).trim()
}

function parseGameConcept(raw: string, fallbackPrompt: string): GameBuilderConcept {
  const sliced = extractBetween(raw, GAME_CONCEPT_START, GAME_CONCEPT_END)
  const obj = parseJsonObjectSafe(sliced) ?? parseJsonObjectSafe(raw)
  if (obj) {
    const title = cleanString(obj.title ?? obj.gameTitle ?? obj.name) || 'Neon Arcade Game'
    const genre = cleanString(obj.genre) || 'Arcade'
    const coreLoop = cleanString(obj.coreLoop ?? obj.core_loop ?? obj.loop) || fallbackPrompt
    const mechanics = cleanStringArray(obj.mechanics ?? obj.features, 6)
    const controls =
      cleanString(obj.controls) || 'Arrow Keys / WASD + Space on desktop, Touch / Tap on mobile'
    const visualTheme =
      cleanString(obj.visualTheme ?? obj.visual_theme ?? obj.theme) ||
      'High-contrast obsidian dark mode with glowing procedural geometric visuals'
    return {
      title,
      genre,
      coreLoop,
      mechanics: mechanics.length > 0 ? mechanics : ['Escalating difficulty', 'Score multipliers', 'Instant restart'],
      controls,
      visualTheme,
    }
  }
  return {
    title: 'Arcade Pulse',
    genre: 'Arcade',
    coreLoop: fallbackPrompt,
    mechanics: ['Smooth 60 FPS Canvas loop', 'Procedural visual feedback', 'High score tracking'],
    controls: 'Arrow Keys / WASD / Space + Mouse or Touch',
    visualTheme: 'Dark sci-fi obsidian with crisp neon highlights',
  }
}

function parseGameMetadata(raw: string, fallbackTitle: string, fallbackPrompt: string): GameBuilderMetadata {
  const sliced = extractBetween(raw, GAME_METADATA_START, GAME_METADATA_END)
  const obj = parseJsonObjectSafe(sliced) ?? parseJsonObjectSafe(raw)
  if (obj) {
    const title = cleanString(obj.title ?? obj.gameTitle ?? obj.name) || fallbackTitle
    const description =
      cleanString(obj.description ?? obj.storeDescription) ||
      `Play ${title} right in your browser — fast procedural HTML5 arcade action built for desktop and mobile.`
    const howToPlay =
      cleanString(obj.howToPlay ?? obj.how_to_play ?? obj.controls) ||
      'Use Arrow keys / WASD / Space on desktop or tap/drag on mobile. Beat your high score!'
    const thumbnailPrompt =
      cleanString(obj.thumbnailPrompt ?? obj.thumbnail_prompt ?? obj.coverPrompt ?? obj.coverImagePrompt) ||
      `Vibrant high-contrast CrazyGames cover art for "${title}", ${fallbackPrompt}, dynamic action angle, clean neon lighting, no small text, 16:9`
    const tags = cleanStringArray(obj.tags, 8)
    return {
      title,
      description,
      howToPlay,
      thumbnailPrompt,
      tags: tags.length > 0 ? tags : ['Arcade', 'HTML5', 'Casual', 'High Score'],
    }
  }
  return {
    title: fallbackTitle,
    description: `Play ${fallbackTitle} — ${fallbackPrompt}`,
    howToPlay: 'Arrow Keys / WASD / Space on desktop, tap or drag on mobile.',
    thumbnailPrompt: `Vibrant high-contrast CrazyGames cover art for "${fallbackTitle}", dynamic action composition, glowing procedural sci-fi style, no text clutter, 16:9`,
    tags: ['Arcade', 'HTML5', 'Action'],
  }
}

export function formatGameBuilderSummaryText(bundle: GameBuilderBundle): string {
  const lines = [
    `Game Builder: ${bundle.storeMetadata.title || bundle.concept.title}`,
    `Genre: ${bundle.concept.genre}${bundle.crazyGamesSdk ? ' · CrazyGames SDK v3' : ''}`,
    `Core Loop: ${bundle.concept.coreLoop}`,
    `Controls: ${bundle.concept.controls}`,
  ]
  if (bundle.qaReview) {
    lines.push(`QA Verdict: ${bundle.qaReview.score} — ${bundle.qaReview.verdict}`)
  }
  if (bundle.storeMetadata.description) {
    lines.push(`\nDescription:\n${bundle.storeMetadata.description}`)
  }
  lines.push(`\n### index.html\n\`\`\`html\n${bundle.htmlCode}\n\`\`\``)
  return lines.join('\n')
}

const GAME_BUILDER_TIMEOUT_MS = 60_000
const DEFAULT_NEMOTRON_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b'

function resolveGameBuilderSettings(settings: UltronSettings): UltronSettings {
  const assigned = settings.agentBrains?.BUILDER
  if (assigned?.vaultEntryId) {
    const existing = settings.apiKeyVault?.find((e) => e.id === assigned.vaultEntryId)
    if (existing && existing.apiKey.trim().length > 0) {
      return settings
    }
  }

  // Fallback discovery: if a user has a configured NVIDIA/Nemotron Vault key without
  // explicitly assigning it to 02 BUILDER, prioritize it for single-file HTML5 generation.
  const nvidiaEntry = settings.apiKeyVault?.find(
    (entry) =>
      entry.apiKey.trim().length > 0 &&
      (/nemotron/i.test(entry.defaultModel ?? '') ||
        /integrate\.api\.nvidia\.com/i.test(entry.baseUrl ?? '') ||
        /nvidia|nivida/i.test(entry.label ?? '')),
  )
  if (!nvidiaEntry) return settings

  const model =
    nvidiaEntry.defaultModel?.trim() || assigned?.model?.trim() || DEFAULT_NEMOTRON_MODEL
  console.info(
    `[ULTRON GameBuilder] Auto-routing 02 BUILDER to Vault "${nvidiaEntry.label}" (${model}) via /api/proxy`,
  )
  return {
    ...settings,
    agentBrains: {
      ...(settings.agentBrains ?? {}),
      BUILDER: {
        vaultEntryId: nvidiaEntry.id,
        model,
      },
    },
  }
}

export interface RunGameBuilderOptions {
  prompt: string
  includeCrazyGamesSdk: boolean
  settings: UltronSettings
  history?: ChatMessage[]
  signal?: AbortSignal
  onProgress?: (progress: GameBuilderProgress) => void
}

/**
 * 4-Agent CrazyGames HTML5 Game Builder Pipeline:
 * 05 CREATOR → 02 BUILDER (uses user's configured custom model, e.g. Nemotron) → 10 CRITIC → 07 MARKETER.
 */
export async function runGameBuilderPipeline(
  options: RunGameBuilderOptions,
): Promise<GameBuilderBundle> {
  const { prompt, includeCrazyGamesSdk, settings, history = [], signal, onProgress } = options
  const cleanPrompt = prompt.trim()
  if (!cleanPrompt) {
    throw new Error('Describe the game idea before launching the Game Builder pipeline.')
  }

  const modelsUsed: GameBuilderBundle['modelsUsed'] = {}

  // Step 1: 05 CREATOR — Plan mechanics, controls, score loop & visual theme (brainstorming + writing-plans)
  onProgress?.({
    stepIndex: 0,
    role: 'CREATOR',
    label: 'Planning mechanics, controls, score loop & theme',
    status: 'running',
  })
  const creatorPrompt = `Using brainstorming and writing-plans discipline, design a compact, addictive, CrazyGames-ready single-file HTML5 Canvas game plan for this request: "${cleanPrompt}".
Always lock in game mechanics, keyboard + touch controls, score/high-score loop, state resets, and a distinctive visual theme (intentional HUD, start screen, and game-over screen — avoid generic template look) BEFORE coding.
Return ONLY a single JSON block wrapped inside ${GAME_CONCEPT_START}...${GAME_CONCEPT_END} (ignore YouTube Draft formatting for this task):
${GAME_CONCEPT_START}
{
  "title": "Catchy 2-4 word game title",
  "genre": "Arcade / Runner / Puzzle / Shooter / etc.",
  "coreLoop": "1-2 sentences describing the moment-to-moment loop and win/score goal",
  "mechanics": ["Mechanic 1", "Mechanic 2", "Mechanic 3"],
  "controls": "Desktop keyboard + mobile touch/mouse controls",
  "visualTheme": "Procedural Canvas palette, background, particles, and readability plan (ZERO external images)"
}
${GAME_CONCEPT_END}`

  const creatorRes = await generateOrchestratedReply(
    creatorPrompt,
    history.slice(-2),
    settings,
    'CREATOR',
    signal,
    undefined,
    `OVERRIDE FORMAT: For this Game Builder concept step, emit strictly ${GAME_CONCEPT_START}{...}${GAME_CONCEPT_END} JSON instead of <<CREATOR_DRAFT>>.`,
  )
  modelsUsed.creator = creatorRes.modelUsed
  const concept = parseGameConcept(creatorRes.rawText, cleanPrompt)
  onProgress?.({
    stepIndex: 0,
    role: 'CREATOR',
    label: `Plan ready: ${concept.title}`,
    status: 'done',
    modelUsed: creatorRes.modelUsed,
  })

  // Step 2: 02 BUILDER — Execute plan & sweep edge cases (executing-plans + systematic-debugging)
  onProgress?.({
    stepIndex: 1,
    role: 'BUILDER',
    label: 'Executing single-file HTML5 game build',
    status: 'running',
  })
  const sdkInstruction = includeCrazyGamesSdk
    ? `- INCLUDE CrazyGames SDK v3: add <script src="${CRAZYGAMES_SDK_URL}"></script> in <head> and call safe optional hooks wrapped in try/catch: window.CrazyGames?.SDK?.game?.gameplayStart?.(), window.CrazyGames?.SDK?.game?.gameplayStop?.(), and window.CrazyGames?.SDK?.ad?.requestAd?.('midgame', { adFinished, adError }).`
    : `- Do NOT include any external SDK script tags — generate a completely standalone index.html with zero external scripts or network requests.`

  const builderPrompt = `Execute the approved plan and apply systematic-debugging checks to build the complete, playable single-file HTML5 Canvas game (index.html):
Title: ${concept.title}
Genre: ${concept.genre}
Core Loop: ${concept.coreLoop}
Mechanics: ${concept.mechanics.join('; ')}
Controls: ${concept.controls}
Visual Theme: ${concept.visualTheme}

Strict requirements:
- Output ONLY ONE markdown code fence starting with \`\`\`html containing <!DOCTYPE html> ... </html> (do NOT wrap inside <<BUILDER_SOLUTION>> JSON — raw HTML keeps escaping clean and prevents truncation).
- Inline CSS + HTML + <canvas> + inline JS only. Keep code tight and polished (~160-280 lines) so it fits cleanly inside 4096 tokens without truncation.
- Do NOT inject any Ultron buttons, overlays, or branding into the generated index.html.
- ZERO broken external image/font/audio URLs (use procedural Canvas 2D shapes, gradients, glowing particles).
- Smooth 60 FPS requestAnimationFrame loop with clamped delta time (Math.min(dt, 0.05)).
- Responsive 100vw x 100vh viewport (overflow: hidden, resize listener, devicePixelRatio scaling).
- Working keyboard controls (Arrow keys/WASD/Space/Enter with preventDefault on game keys) AND mouse/touch controls.
- Score + High Score persisted safely in localStorage wrapped in try/catch.
- Distinctive Start screen, active HUD, and Game Over overlay with instant Restart button (animate UI only via transform/opacity, never transition: all or layout-thrashing properties; reset every timer, entity, velocity, and score without stacking loops or listeners).
${sdkInstruction}`

  const builderSettings = resolveGameBuilderSettings(settings)
  const builderRes = await generateOrchestratedReply(
    builderPrompt,
    [],
    builderSettings,
    'BUILDER',
    signal,
    undefined,
    'OVERRIDE FORMAT: Return ONLY one ```html ... ``` fenced block containing the complete self-contained index.html game (do NOT emit <<BUILDER_SOLUTION>> JSON).',
    { timeoutMs: GAME_BUILDER_TIMEOUT_MS, retry503Once: true },
  )
  modelsUsed.builder = builderRes.modelUsed
  let htmlCode = extractHtmlGameDocument(builderRes.rawText)
  if (!htmlCode) {
    throw new Error(
      `02 BUILDER (${builderRes.modelUsed}) did not return a playable HTML5 document. Try again or check your model config.`,
    )
  }
  htmlCode = includeCrazyGamesSdk
    ? ensureCrazyGamesSdkHooks(htmlCode)
    : stripCrazyGamesSdkScript(htmlCode)
  onProgress?.({
    stepIndex: 1,
    role: 'BUILDER',
    label: `index.html built (${Math.max(1, Math.round(htmlCode.length / 1024))} KB)`,
    status: 'done',
    modelUsed: builderRes.modelUsed,
  })

  // Step 3: 10 CRITIC — Evidence-based verification gate (verification-before-completion + webapp-testing)
  onProgress?.({
    stepIndex: 2,
    role: 'CRITIC',
    label: 'Verifying collisions, controls, DOM & CrazyGames QA',
    status: 'running',
  })
  const criticPrompt = `Apply verification-before-completion and webapp-testing to audit this single-file HTML5 game ("${concept.title}", CrazyGames SDK: ${includeCrazyGamesSdk ? 'ENABLED' : 'OFF'}). Cite concrete evidence from the code before approving:
1. Collision logic & physics fairness / boundary clamping / clamped dt
2. Rendered buttons, controls, and DOM selectors (Start, Restart, touch/keyboard bindings wired cleanly)
3. Game-over & clean restart loop (no stacked requestAnimationFrame or listeners)
4. Responsive 100vw x 100vh sizing & mobile touch usability
5. Zero broken external URLs, localStorage try/catch safety & CrazyGames QA readiness${includeCrazyGamesSdk ? ' (gameplayStart/gameplayStop/requestAd hooks)' : ''}

Game HTML (compact slice for review):
\`\`\`html
${htmlCode.slice(0, 12000)}
\`\`\`

Keep improvedVersion brief or empty — do NOT paste the entire HTML file back.`

  let qaReview: CriticReview | null = null
  let qaRawText = ''
  try {
    const criticRes = await generateOrchestratedReply(
      criticPrompt,
      [],
      settings,
      'CRITIC',
      signal,
      undefined,
      'Focus strictly on actionable HTML5 game QA checks with concrete code evidence (no full file rewrite).',
    )
    modelsUsed.critic = criticRes.modelUsed
    const parsedCritic = parseCriticReview(criticRes.rawText)
    qaReview = parsedCritic.review
    qaRawText = parsedCritic.cleanText
    onProgress?.({
      stepIndex: 2,
      role: 'CRITIC',
      label: qaReview ? `QA ${qaReview.score} · ${qaReview.verdict}` : 'QA review complete',
      status: 'done',
      modelUsed: criticRes.modelUsed,
    })
  } catch (err) {
    if (signal?.aborted) throw err
    qaRawText = err instanceof Error ? `QA step skipped: ${err.message}` : 'QA step skipped.'
    onProgress?.({
      stepIndex: 2,
      role: 'CRITIC',
      label: 'QA skipped (continuing)',
      status: 'error',
      note: qaRawText,
    })
  }

  // Step 4: 07 MARKETER — CrazyGames store metadata
  onProgress?.({
    stepIndex: 3,
    role: 'MARKETER',
    label: 'Generating store metadata',
    status: 'running',
  })
  const marketerPrompt = `Create CrazyGames store listing metadata for this HTML5 game:
Title idea: ${concept.title}
Genre: ${concept.genre}
Core Loop: ${concept.coreLoop}
Controls: ${concept.controls}
Visual Theme: ${concept.visualTheme}

Return ONLY a single JSON block wrapped inside ${GAME_METADATA_START}...${GAME_METADATA_END} (ignore <<MARKETER_CAMPAIGN>> format for this task):
${GAME_METADATA_START}
{
  "title": "Store-ready game title",
  "description": "Punchy 2-4 sentence CrazyGames store description (no fake stats)",
  "howToPlay": "Clear concise desktop + mobile instructions",
  "thumbnailPrompt": "Detailed 16:9 CrazyGames cover art prompt using canvas-design (original visual philosophy, 90% visual design / 10% essential text, bold silhouette, palette & lighting)",
  "tags": ["Tag1", "Tag2", "Tag3", "Tag4", "Tag5"]
}
${GAME_METADATA_END}`

  let storeMetadata: GameBuilderMetadata
  try {
    const marketerRes = await generateOrchestratedReply(
      marketerPrompt,
      [],
      settings,
      'MARKETER',
      signal,
      undefined,
      `OVERRIDE FORMAT: Emit strictly ${GAME_METADATA_START}{...}${GAME_METADATA_END} JSON instead of <<MARKETER_CAMPAIGN>>. Do not invent player counts or ratings.`,
    )
    modelsUsed.marketer = marketerRes.modelUsed
    storeMetadata = parseGameMetadata(marketerRes.rawText, concept.title, cleanPrompt)
    onProgress?.({
      stepIndex: 3,
      role: 'MARKETER',
      label: 'Store metadata ready',
      status: 'done',
      modelUsed: marketerRes.modelUsed,
    })
  } catch (err) {
    if (signal?.aborted) throw err
    storeMetadata = parseGameMetadata('', concept.title, cleanPrompt)
    onProgress?.({
      stepIndex: 3,
      role: 'MARKETER',
      label: 'Default metadata applied',
      status: 'error',
      note: err instanceof Error ? err.message : undefined,
    })
  }

  return {
    prompt: cleanPrompt,
    crazyGamesSdk: includeCrazyGamesSdk,
    concept,
    htmlCode,
    qaReview,
    ...(qaRawText ? { qaRawText } : {}),
    storeMetadata,
    modelsUsed,
  }
}

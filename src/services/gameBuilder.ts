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

export interface GameScriptError {
  message: string
  line: number
  column?: number
  snippet?: string
  scriptIndex: number
}

export interface GameScriptValidationResult {
  valid: boolean
  scriptCount: number
  errors: GameScriptError[]
}

const SCRIPT_TAG_REGEX = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi

function isInlineClassicJsScript(attrs: string): boolean {
  if (/\bsrc\s*=/i.test(attrs)) return false
  const typeMatch = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
  if (!typeMatch) return true
  const rawType = (typeMatch[1] ?? typeMatch[2] ?? typeMatch[3] ?? '').trim().toLowerCase()
  if (!rawType) return true
  return rawType === 'text/javascript' || rawType === 'application/javascript' || rawType === 'text/ecmascript'
}

function stripStrayMarkdownFences(text: string): string {
  return text
    .replace(/^\s*```(?:html|htm|js|javascript|css)?\s*$/gim, '')
    .replace(/^```(?:html|htm|js|javascript|css)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
}

function decodeHtmlEntitiesForScript(code: string): string {
  return code
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;(?!\s*\/?\s*script\b)/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
}

function sanitizeInlineScriptBody(rawScript: string): string {
  let body = stripStrayMarkdownFences(rawScript)

  // Replace unescaped smart/curly quotes and invisible/line-separator chars that break JS parsing
  body = body
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u2028\u2029]/g, '\n')

  // Always fix HTML entities that are unambiguous JS syntax/runtime artifacts
  // (e.g. `3 &gt; 1` parses as bitwise AND `3 & gt; 1` in JS, causing ReferenceError)
  body = body
    .replace(/&amp;&amp;/gi, '&&')
    .replace(/&lt;=/gi, '<=')
    .replace(/&gt;=/gi, '>=')
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/([\w)\]]\s*)&lt;(\s*[\w(["'])/gi, (m, left: string, right: string) => {
      if (/^\s*\/?\s*script\b/i.test(right)) return m
      return `${left}<${right}`
    })
    .replace(/((?:\w+|[)\]])\s*)&gt;(\s*[\w(["'])/gi, (m, left: string, right: string) => {
      if (/script\s*$/i.test(left)) return m
      return `${left}>${right}`
    })
    .replace(/(\s)&amp;(\s)/gi, '$1&$2')

  // If the script still fails syntax check and contains escaped angle/amp entities, decode them carefully
  if (hasScriptSyntaxError(body) && /&(lt|gt|amp);/i.test(body)) {
    const decoded = decodeHtmlEntitiesForScript(body)
    if (!hasScriptSyntaxError(decoded)) {
      body = decoded
    }
  }

  return body
}

function hasScriptSyntaxError(code: string): boolean {
  try {
    // Syntax-only parse check; never executes the script
    new Function(code)
    return false
  } catch {
    return true
  }
}

function extractLineFromSyntaxError(err: unknown): { line: number | null; column?: number } {
  if (!(err instanceof Error)) return { line: null }
  const stack = err.stack ?? ''
  // V8/Chromium wraps `new Function` bodies in 2 header lines: `(function anonymous(\n) {\n`
  const v8Match = stack.match(/<anonymous>:(\d+):(\d+)/)
  if (v8Match) {
    const rawLine = Number(v8Match[1])
    const col = Number(v8Match[2])
    return { line: Math.max(1, rawLine - 2), column: Number.isFinite(col) ? col : undefined }
  }
  const ffMatch = stack.match(/Function:(\d+):(\d+)/)
  if (ffMatch) {
    const rawLine = Number(ffMatch[1])
    const col = Number(ffMatch[2])
    return { line: Math.max(1, rawLine - 2), column: Number.isFinite(col) ? col : undefined }
  }
  const msgLineMatch = err.message.match(/line\s+(\d+)/i)
  if (msgLineMatch) {
    return { line: Math.max(1, Number(msgLineMatch[1])) }
  }
  return { line: null }
}

/**
 * Best-effort line locator when V8 omits line numbers from `new Function` SyntaxError stacks.
 * Detects common LLM-generated bugs (unclosed single/double quotes, invalid tokens like `@`
 * or `#` outside strings/comments, or stray markdown backticks).
 */
function findLikelySyntaxErrorLine(scriptCode: string): number {
  const lines = scriptCode.split('\n')
  let inBlockComment = false
  let inTemplate = false

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    let quote: "'" | '"' | null = null
    let escaped = false

    for (let j = 0; j < line.length; j += 1) {
      const ch = line[j]
      const next = line[j + 1]

      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false
          j += 1
        }
        continue
      }
      if (quote) {
        if (escaped) {
          escaped = false
        } else if (ch === '\\') {
          escaped = true
        } else if (ch === quote) {
          quote = null
        }
        continue
      }
      if (inTemplate) {
        if (escaped) {
          escaped = false
        } else if (ch === '\\') {
          escaped = true
        } else if (ch === '`') {
          inTemplate = false
        }
        continue
      }

      if (ch === '/' && next === '/') break
      if (ch === '/' && next === '*') {
        inBlockComment = true
        j += 1
        continue
      }
      if (ch === "'" || ch === '"') {
        quote = ch
        continue
      }
      if (ch === '`') {
        inTemplate = true
        continue
      }
      if (ch === '@' || ch === '\\' || ch === '“' || ch === '”' || ch === '‘' || ch === '’') {
        return i + 1
      }
    }

    // Unclosed single/double quote at end of line (ignoring trailing line-continuation `\`)
    if (quote && !escaped) {
      return i + 1
    }
  }

  return inTemplate ? lines.length : 1
}

/**
 * Sanitizes extracted HTML5 game code before live `srcDoc` preview or `index.html` download.
 * Strips stray markdown fences, smart quotes, invisible separators, and broken HTML entities
 * inside inline `<script>` tags without injecting any Ultron UI or scripts.
 */
export function sanitizeGameHtml(rawHtml: string): string {
  let html = stripStrayMarkdownFences(rawHtml.trim())
  html = html.replace(/[\u200B-\u200D\uFEFF]/g, '')

  html = html.replace(SCRIPT_TAG_REGEX, (fullMatch, attrs: string, content: string) => {
    if (!isInlineClassicJsScript(attrs)) return fullMatch
    const cleanedBody = sanitizeInlineScriptBody(content)
    return `<script${attrs}>${cleanedBody}</script>`
  })

  return html.trim()
}

/**
 * Performs a syntax-only validation of all inline classic JS `<script>` blocks
 * using `new Function(scriptContent)`. Maps reported error lines back to `index.html`.
 */
export function validateGameScripts(htmlCode: string): GameScriptValidationResult {
  const html = htmlCode || ''
  const htmlLines = html.split('\n')
  const errors: GameScriptError[] = []
  let scriptCount = 0

  SCRIPT_TAG_REGEX.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = SCRIPT_TAG_REGEX.exec(html)) !== null) {
    const attrs = match[1] ?? ''
    const content = match[2] ?? ''
    if (!isInlineClassicJsScript(attrs)) continue
    scriptCount += 1

    const openTagEndOffset = match.index + match[0].indexOf('>') + 1
    const scriptStartLine = html.slice(0, openTagEndOffset).split('\n').length

    try {
      new Function(content)
    } catch (err) {
      const { line: stackLine, column } = extractLineFromSyntaxError(err)
      const relativeLine = stackLine ?? findLikelySyntaxErrorLine(content)
      const docLine = Math.min(htmlLines.length, Math.max(1, scriptStartLine + relativeLine - 1))
      const rawMsg = err instanceof Error ? err.message : String(err)
      const snippet = (htmlLines[docLine - 1] ?? '').trim().slice(0, 140)
      errors.push({
        message: rawMsg.startsWith('SyntaxError') ? rawMsg : `SyntaxError: ${rawMsg}`,
        line: docLine,
        column,
        snippet: snippet || undefined,
        scriptIndex: scriptCount,
      })
    }
  }

  return {
    valid: errors.length === 0,
    scriptCount,
    errors,
  }
}

const PREVIEW_ERROR_BRIDGE_SCRIPT =
  '<script>(function(){var reported=false;var lastKey="";var send=function(k,m,l,c,e){try{var msg=String(m||"Script error");var key=k+"|"+msg+"|"+(Number(l)||0);if(key===lastKey&&k!=="blank-canvas")return;lastKey=key;if(k!=="blank-canvas")reported=true;parent.postMessage({source:"ultron-game-preview",kind:k,message:msg,lineno:Number(l)||0,colno:Number(c)||0,stack:e&&e.stack?String(e.stack):""},"*")}catch(_){}};var prevOnError=window.onerror;window.onerror=function(m,u,l,c,e){send("error",m||(e&&e.message),l,c,e);return typeof prevOnError==="function"?prevOnError.apply(this,arguments):false};window.addEventListener("error",function(ev){var t=ev.target;if(t&&t.tagName==="SCRIPT"&&t.src){return}send("error",ev.message||(ev.error&&ev.error.message),ev.lineno,ev.colno,ev.error)});window.addEventListener("unhandledrejection",function(ev){var r=ev.reason;send("rejection",r&&r.message?r.message:String(r),0,0,r)});var origCE=console.error;if(typeof origCE==="function"){console.error=function(){try{if(!reported){var parts=[];for(var i=0;i<arguments.length;i++){var a=arguments[i];parts.push(a&&a.message?a.message:String(a))}var txt=parts.join(" ").trim();if(txt&&!/crazygames/i.test(txt)){send("console-error",txt,0,0,null)}}}catch(_){}return origCE.apply(console,arguments)}};var checkCanvas=function(){if(reported)return;try{var list=document.querySelectorAll("canvas");if(!list||!list.length){send("blank-canvas","No <canvas> element found after launch.",0,0,null);return}var best=list[0];var bestArea=0;for(var i=0;i<list.length;i++){var r=list[i].getBoundingClientRect();var area=r.width*r.height;if(area>bestArea){bestArea=area;best=list[i]}}var rect=best.getBoundingClientRect();if(best.width===0||best.height===0||rect.width<10||rect.height<10){send("blank-canvas","Canvas has zero rendered size ("+best.width+"x"+best.height+" buffer, "+Math.round(rect.width)+"x"+Math.round(rect.height)+" CSS). Check resize/CSS sizing.",0,0,null);return}if(!best.getContext)return;var ctx2d=null;try{ctx2d=best.getContext("2d")}catch(_){}if(!ctx2d)return;var probe=document.createElement("canvas");probe.width=32;probe.height=18;var pctx=probe.getContext("2d");if(!pctx)return;pctx.drawImage(best,0,0,32,18);var px=pctx.getImageData(0,0,32,18).data;var hasVisible=false;for(var p=0;p<px.length;p+=4){if(px[p+3]>8&&(px[p]>6||px[p+1]>6||px[p+2]>6)){hasVisible=true;break}}if(!hasVisible){send("blank-canvas","Canvas appears blank/black ("+best.width+"x"+best.height+" buffer, "+Math.round(rect.width)+"x"+Math.round(rect.height)+" CSS) — no visible graphics drawn after launch.",0,0,null)}}catch(_){}};var schedule=function(){setTimeout(checkCanvas,1800)};if(document.readyState==="complete"){schedule()}else{window.addEventListener("load",schedule,{once:true})}})();</script>'

/**
 * Injects a single-line runtime error & non-empty canvas check bridge strictly for
 * Ultron's live preview iframe `srcDoc` so line numbers stay aligned with `index.html`.
 * Never included in downloaded files.
 */
export function buildPreviewSrcDoc(sanitizedHtml: string): string {
  if (!sanitizedHtml.trim()) return ''
  if (/<head[^>]*>/i.test(sanitizedHtml)) {
    return sanitizedHtml.replace(/<head[^>]*>/i, (m) => `${m}${PREVIEW_ERROR_BRIDGE_SCRIPT}`)
  }
  if (/<html[^>]*>/i.test(sanitizedHtml)) {
    return sanitizedHtml.replace(/<html[^>]*>/i, (m) => `${m}${PREVIEW_ERROR_BRIDGE_SCRIPT}`)
  }
  return `${PREVIEW_ERROR_BRIDGE_SCRIPT}${sanitizedHtml}`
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
    if (/<\/html>/i.test(fencedHtml[1])) {
      return ensureCompleteHtmlDocument(fencedHtml[1])
    }
    // If an inner backtick sequence cut the match short before </html>, widen to the final fence
    const startIdx = input.search(/```(?:html|htm)\s*\n/i)
    if (startIdx !== -1) {
      const afterOpen = input.slice(startIdx).replace(/^```(?:html|htm)\s*\n/i, '')
      const lastFence = afterOpen.lastIndexOf('```')
      const widened = lastFence !== -1 ? afterOpen.slice(0, lastFence) : afterOpen
      if (/<\/html>/i.test(widened)) {
        return ensureCompleteHtmlDocument(widened)
      }
    }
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
  let html = sanitizeGameHtml(rawHtml)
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
  return sanitizeGameHtml(html)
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
 * Triggers a direct download of the sanitized single-file game as `index.html`.
 */
export function downloadGameHtml(htmlCode: string, filename = 'index.html'): void {
  const sanitized = sanitizeGameHtml(htmlCode)
  const blob = new Blob([sanitized], { type: 'text/html;charset=utf-8' })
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

export type GameArchetype = 'catcher' | 'runner' | 'brick-pong' | 'shooter-dodger' | 'custom'

function matchArchetypeText(text: string): GameArchetype | null {
  if (/\b(?:brick\s*breaker|breakout|arkanoid|pong|paddle\s+(?:and|&)\s+ball|bounce\s+ball)\b/.test(text)) {
    return 'brick-pong'
  }
  if (
    /\b(?:catch(?:er|ing)?|falling[\s-]?items?|from\s+the\s+top|drop(?:ping|ped)?\s+from|rain(?:ing)?|tapri|chai\s+catch|catch\s+chai|basket|tray\s+catch)\b/.test(
      text,
    )
  ) {
    return 'catcher'
  }
  if (
    /\b(?:endless\s+runner|side[\s-]?scroll(?:er|ing)?|rooftop\s+runner|platformer|parkour|lane\s+runner|cyber\s*(?:dash|surge|sprint)\s*runner|\brunner\b)\b/.test(
      text,
    )
  ) {
    return 'runner'
  }
  if (
    /\b(?:shooter|shoot|bullet|projectile|space\s*(?:ship|invader|dodger|combat)|asteroid|enemy\s+wave|vertical\s+dodg|top[\s-]down\s+(?:dodg|shoot)|dodger)\b/.test(
      text,
    )
  ) {
    return 'shooter-dodger'
  }
  return null
}

export function detectGameArchetype(concept: Pick<GameBuilderConcept, 'title' | 'genre' | 'coreLoop' | 'mechanics' | 'controls'>): GameArchetype {
  // Prioritize explicit genre/title so thematic details (e.g. "laser barriers" in a runner) don't flip the archetype
  const primary = [concept.genre, concept.title].join(' ').toLowerCase()
  const primaryMatch = matchArchetypeText(primary)
  if (primaryMatch) return primaryMatch

  const full = [concept.coreLoop, concept.mechanics.join(' '), concept.controls].join(' ').toLowerCase()
  if (/\b(?:jump\s+over)\b/.test(full)) return 'runner'
  return matchArchetypeText(full) ?? 'custom'
}

export function buildGenrePhysicsRules(concept: GameBuilderConcept): string {
  const archetype = detectGameArchetype(concept)

  const activeDirective =
    archetype === 'catcher'
      ? `ACTIVE GENRE CONTRACT — CATCHER / FALLING-ITEM (NO horizontal runner track!):
  * Items (collectibles & hazards) MUST spawn from the TOP (y = -30, random x strictly inside [padding, W - padding]) and fall DOWNWARD (y += vy * dt).
  * Player stays near the BOTTOM (y = H - 70) and moves HORIZONTALLY left/right via ArrowLeft/ArrowRight, A/D, mouse move, and touch/pointer drag (clamped inside the viewport).
  * NEVER spawn items from the right edge (x = W + 40) and NEVER convert this into a side-scrolling runner or jump game.
  * Spawn the first visible falling item within 0.6-1.0 seconds of starting a run; reward catches, handle missed items or hazards with lives/gameOver().`
      : archetype === 'runner'
        ? `ACTIVE GENRE CONTRACT — ENDLESS RUNNER / SIDE-SCROLLER:
  * Player stays on the LEFT side of the screen (e.g. x = Math.max(80, W * 0.16)) with smooth jump/gravity (or crouch/double-jump).
  * Define a shared logical groundY (CSS viewport pixels, e.g. H * 0.78) and draw a bright, high-contrast ground line or neon track so the player and every obstacle share the exact same Y-reference.
  * Obstacles & collectibles spawn from the RIGHT (x = W + 60) moving left (y = groundY - height). Spawn the first visible obstacle within 1.0-1.5 seconds of starting a run.`
        : archetype === 'brick-pong'
          ? `ACTIVE GENRE CONTRACT — BRICK BREAKER / PONG:
  * Place a crisp 2D brick grid at the top (or opponent paddle) with distinct colors/HP inside the visible upper playfield.
  * Ball bounces cleanly with wall reflection and angle reflection based on where it hits the paddle (never stuck in horizontal loops; clamp speed).
  * Smooth paddle control along the bottom (ArrowLeft/ArrowRight, A/D, mouse move, touch/pointer drag) with clear launch/serve state, lives, and level-clear/win progression.`
          : archetype === 'shooter-dodger'
            ? `ACTIVE GENRE CONTRACT — SHOOTER / DODGER:
  * Spawn multi-directional or vertical enemy waves cleanly inside visible screen bounds with crisp, fair hitboxes and clear visual telegraphs.
  * Smooth player ship/avatar control (Arrow keys/WASD + Space/click/auto-fire if shooter, plus pointer/touch drag) with visible projectiles, hit flashes, and wave escalation.
  * First enemy wave or hazard appears within 0.8-1.2 seconds of starting a run.`
            : `ACTIVE GENRE CONTRACT — MATCH 05 CREATOR'S EXACT GENRE ("${concept.genre}"):
  * Follow the exact camera perspective, movement axis, spawn geometry, and controls planned above.
  * Do NOT fall back to a horizontal side-scrolling runner unless the planned genre is explicitly a runner.`

  return `- Genre-Specific Physics & Spawn Geometry (DO NOT default to a side-scrolling runner!):
  ${activeDirective}
  * Reference matrix for other genres (apply only what matches "${concept.genre}"):
    - Catcher / Falling-Item: top spawn (y = -30, random x), fall downward (y += vy * dt), player moves horizontally at bottom (y = H - 70).
    - Endless Runner / Side-Scroller: player on left, right spawn (x = W + 60), shared groundY track line, first obstacle in 1.0-1.5s.
    - Brick Breaker / Pong: 2D brick grid at top, bouncing ball with paddle-angle reflection & wall bounce, smooth paddle control.
    - Shooter / Dodger: vertical or multi-directional enemy waves, clear hitboxes & projectiles.`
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

  const genrePhysicsRules = buildGenrePhysicsRules(concept)

  const builderPrompt = `Execute the approved plan and apply systematic-debugging checks to build the complete, playable single-file HTML5 Canvas game (index.html):
Title: ${concept.title}
Genre: ${concept.genre}
Core Loop: ${concept.coreLoop}
Mechanics: ${concept.mechanics.join('; ')}
Controls: ${concept.controls}
Visual Theme: ${concept.visualTheme}

Strict requirements:
- Output ONLY ONE markdown code fence starting with \`\`\`html containing <!DOCTYPE html> ... </html> (do NOT wrap inside <<BUILDER_SOLUTION>> JSON — raw HTML keeps escaping clean and prevents truncation).
- Inline CSS + HTML + <canvas> + inline JS only. You have up to 8192 output tokens — write clean, richly detailed, complete code (~220-420 lines) and ALWAYS close </script></body></html> cleanly without truncation.
- Do NOT inject any Ultron buttons, overlays, or branding into the generated index.html.
- ZERO broken external image/font/audio URLs.
- Smooth 60 FPS requestAnimationFrame loop with clamped delta time (Math.min(dt, 0.05)).
- Responsive 100vw x 100vh viewport (overflow: hidden, resize listener, devicePixelRatio scaling). Use logical CSS viewport coordinates (W = window.innerWidth, H = window.innerHeight) for all entity positions, bounds, and collision math so DPR scaling never pushes entities off-screen.
- Working keyboard controls (Arrow keys/WASD/Space/Enter with preventDefault on game keys) AND mouse/touch/pointer controls.
${genrePhysicsRules}
- Complete Gameplay Loop: Maintain live entity arrays, fair AABB/circle collision detection, scoring & combo/bonus feedback, clear win or gameOver() trigger, and full reset of arrays/timers/player/score/particles on restart (never stack requestAnimationFrame loops or event listeners).
- Distinct Procedural Canvas Visuals & Polish:
  * Draw CUSTOM Canvas 2D entity shapes matching the theme (e.g. steaming chai cups/glasses/saucers/tray, detailed ships/thrusters, stylized characters, glowing beveled bricks — NOT plain generic squares/circles).
  * Render a subtle layered background gradient/grid/ambient atmosphere fitting the theme.
  * Add hit/pickup particle bursts, subtle floating score popups, and brief screen shake on damage or game over.
  * Include procedural Web Audio API sound effects (unlocked safely inside try/catch on first user gesture) with a compact HUD Mute/Unmute button.
- Exact DOM ID Matching & Null-Safe Helpers: Every document.getElementById('...') (or querySelector) call in <script> MUST match an existing id="..." attribute present in the HTML. ALWAYS guard DOM class/text updates with optional chaining and null checks (e.g. el?.classList?.add(...), el?.classList?.remove(...), if (el) el.textContent = ...) so a missing element can NEVER throw in reset(), startGame(), or gameOver().
- Score + High Score persisted safely in localStorage wrapped in try/catch.
- Distinctive Start screen, active HUD, and Game Over overlay with instant Restart button (animate UI only via transform/opacity, never transition: all or layout-thrashing properties).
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

export interface RepairGameOptions {
  title: string
  htmlCode: string
  errorMessage: string
  line?: number
  snippet?: string
  settings: UltronSettings
  signal?: AbortSignal
}

export interface RepairGameResult {
  htmlCode: string
  validation: GameScriptValidationResult
  modelUsed: string
}

/**
 * Sends a broken HTML5 game and its exact syntax/runtime error back to `02 BUILDER`
 * (using the user's configured NVIDIA Nemotron model + 60s timeout + 503 retry).
 */
export async function repairGameWithBuilder(options: RepairGameOptions): Promise<RepairGameResult> {
  const { title, htmlCode, errorMessage, line, snippet, settings, signal } = options
  const hasSdk = /sdk\.crazygames\.com\/crazygames-sdk-v3\.js/i.test(htmlCode)
  const errorLocation = line && line > 0 ? `Line ${line}` : 'unknown line'
  const snippetBlock = snippet ? `\nOffending line:\n${snippet}` : ''

  const isBlankCanvas = /blank|black|zero rendered size|no <canvas>/i.test(errorMessage)
  const blankCanvasGuidance = isBlankCanvas
    ? `\n- Because the canvas rendered blank/black, explicitly verify: (1) <canvas> is sized 100vw x 100vh with resize() called immediately on load before the first frame, (2) canvas.getContext('2d') is valid and never returns null, (3) requestAnimationFrame starts immediately on load so visible neon/procedural graphics paint on frame 1 (even on the start screen), (4) no uninitialized variables, NaN coordinates, or silent try/catch blocks swallow draw errors.`
    : ''

  const repairPrompt = `Fix the JavaScript/HTML error in this single-file HTML5 Canvas game ("${title || 'HTML5 Game'}").

Error reported in sandbox (${errorLocation}):
${errorMessage}${snippetBlock}

Strict repair rules:
- Output ONLY ONE markdown code fence starting with \`\`\`html containing the complete fixed <!DOCTYPE html> ... </html> document (you have up to 8192 tokens — do NOT truncate </script></body></html>).
- Use standard ASCII quotes (' and ") only — NEVER smart/curly quotes or HTML entities inside <script>.
- Keep all existing gameplay, custom procedural Canvas 2D visuals, particles, screen shake, Web Audio API SFX/mute toggle, responsive 100vw x 100vh sizing (logical CSS viewport coordinates W/H), and localStorage high-score logic working.
- Preserve Original Genre & Full Gameplay Loop: NEVER switch the game's genre (e.g. do NOT turn a top-falling catcher into a side-scrolling runner, or vice versa) and NEVER simplify, remove, or comment out the spawner, obstacles/falling items, collectibles, collision detection, score, gameOver(), or restart just to silence an error. Preserve the exact spawn direction and physics (top-falling y = -30 for catchers; right-spawning x = W + 60 with shared groundY for runners; brick grid + bouncing ball for breakers/pong; vertical or multi-directional waves for shooters/dodgers).
- Exact DOM ID Matching & Null-Safe Helpers: Verify every document.getElementById('...') call in <script> matches an existing id="..." attribute in the HTML. ALWAYS guard DOM class/text updates with optional chaining and null checks (e.g. el?.classList?.add(...), el?.classList?.remove(...), if (el) el.textContent = ...) so a missing element never crashes reset(), startGame(), or gameOver().
- Do NOT inject any Ultron buttons, overlays, or branding.${blankCanvasGuidance}
- ${hasSdk ? `Keep the CrazyGames SDK v3 tag (<script src="${CRAZYGAMES_SDK_URL}"></script>) intact.` : 'Do NOT add any external script tags.'}

Current HTML:
\`\`\`html
${htmlCode}
\`\`\``

  const builderSettings = resolveGameBuilderSettings(settings)
  const res = await generateOrchestratedReply(
    repairPrompt,
    [],
    builderSettings,
    'BUILDER',
    signal,
    undefined,
    'OVERRIDE FORMAT: Return ONLY one ```html ... ``` fenced block containing the complete fixed single-file index.html game (do NOT emit <<BUILDER_SOLUTION>> JSON).',
    { timeoutMs: GAME_BUILDER_TIMEOUT_MS, retry503Once: true },
  )

  let repairedHtml = extractHtmlGameDocument(res.rawText)
  if (!repairedHtml) {
    throw new Error(`02 BUILDER (${res.modelUsed}) did not return a valid repaired HTML document.`)
  }
  repairedHtml = hasSdk
    ? ensureCrazyGamesSdkHooks(repairedHtml)
    : stripCrazyGamesSdkScript(repairedHtml)
  const validation = validateGameScripts(repairedHtml)

  return {
    htmlCode: repairedHtml,
    validation,
    modelUsed: res.modelUsed,
  }
}

import type {
  ArchitectPhase,
  ArchitectPlan,
  BuilderCodeBlock,
  BuilderSolution,
  CriticReview,
  EvolverProposal,
  EvolverUpgrade,
  LanguageMode,
} from '../types/ultron'

export const ARCHITECT_PLAN_START = '<<ARCHITECT_PLAN>>'
export const ARCHITECT_PLAN_END = '<<END_PLAN>>'
export const ARCHITECT_NOTE_PREFIX = '📐 Blueprint Plan: '

export const BUILDER_SOLUTION_START = '<<BUILDER_SOLUTION>>'
export const BUILDER_SOLUTION_END = '<<END_SOLUTION>>'

export const CRITIC_REVIEW_START = '<<CRITIC_REVIEW>>'
export const CRITIC_REVIEW_END = '<<END_REVIEW>>'

export const EVOLVER_UPGRADE_START = '<<EVOLVER_UPGRADE>>'
export const EVOLVER_UPGRADE_END = '<<END_UPGRADE>>'

export const ARCHITECT_DIRECTIVE = `Active agent role: 01 ARCHITECT — systems & project planning specialist.
Return a crisp, structured blueprint wrapped inside EXACTLY ONE block:

${ARCHITECT_PLAN_START}
{
  "goalSummary": "1-2 sentence summary of the goal and recommended approach",
  "phases": [
    { "title": "Phase 1: Foundation", "steps": ["Step 1", "Step 2"] },
    { "title": "Phase 2: Core Build", "steps": ["Step 1", "Step 2"] }
  ],
  "risks": ["Key risk or dependency 1", "Key risk or dependency 2"],
  "spokenSummary": "Short 1-2 sentence spoken confirmation of the plan (NO markdown, NO bullets, NO URLs)"
}
${ARCHITECT_PLAN_END}

Rules:
- Emit VALID double-quoted JSON inside ${ARCHITECT_PLAN_START}...${ARCHITECT_PLAN_END} (no code fences inside).
- Keep phases practical (2-5 phases, 2-4 crisp steps each) and risks specific (1-4 items).
- For Hinglish/Hindi replies, write Hindi words in Devanagari script and keep technical terms in English script.
- Do NOT emit <<ACTION>> open_url tags.`

export const BUILDER_DIRECTIVE = `Active agent role: 02 BUILDER — senior coding & implementation specialist.
Return a crisp engineering solution wrapped inside EXACTLY ONE block:

${BUILDER_SOLUTION_START}
{
  "approach": "Short 1-3 sentence explanation of the fix or implementation",
  "codeBlocks": [
    { "label": "filename or snippet title", "language": "typescript", "code": "// complete runnable code" }
  ],
  "nextSteps": "Brief run command, verification step, or integration note",
  "spokenSummary": "Short 1-2 sentence spoken summary of what was built/fixed (NEVER include raw code, symbols, or URLs)"
}
${BUILDER_SOLUTION_END}

Rules:
- Emit VALID double-quoted JSON inside ${BUILDER_SOLUTION_START}...${BUILDER_SOLUTION_END} (escape newlines as \\n and quotes as \\" properly inside JSON strings).
- Include 1-3 focused code blocks with accurate language tags (typescript, javascript, python, bash, sql, html, css, json, etc.).
- Keep spokenSummary purely conversational (no code syntax, backticks, or links).
- Do NOT emit <<ACTION>> open_url tags.`

export const CRITIC_DIRECTIVE = `Active agent role: 10 CRITIC — rigorous quality, code, and draft reviewer.
Return a sharp, constructive review wrapped inside EXACTLY ONE block:

${CRITIC_REVIEW_START}
{
  "score": "7/10",
  "verdict": "Short 2-5 word verdict (e.g. Solid with minor fixes)",
  "issues": ["Specific issue 1", "Specific issue 2"],
  "fixes": ["Concrete actionable fix 1", "Concrete actionable fix 2"],
  "improvedVersion": "Clean rewritten/improved version of the draft or code (optional if N/A)",
  "spokenSummary": "Short 1-2 sentence spoken verdict mentioning the score and top takeaway (NO raw code, NO bullets, NO URLs)"
}
${CRITIC_REVIEW_END}

Rules:
- Emit VALID double-quoted JSON inside ${CRITIC_REVIEW_START}...${CRITIC_REVIEW_END}.
- Be specific, direct, and actionable — never vague fluff.
- Keep spokenSummary concise and natural (no code or URLs).
- Do NOT emit <<ACTION>> open_url tags.`

export const EVOLVER_DIRECTIVE = `Active agent role: 11 EVOLVER — automation, leverage, and workflow upgrade specialist.
Return a prioritized optimization blueprint wrapped inside EXACTLY ONE block:

${EVOLVER_UPGRADE_START}
{
  "bottleneck": "1-2 sentences identifying the core current bottleneck or friction point",
  "proposals": [
    { "title": "Highest-leverage upgrade", "impact": "HIGH", "detail": "Concrete implementation in 1-2 sentences" },
    { "title": "Secondary automation", "impact": "MEDIUM", "detail": "Concrete implementation in 1-2 sentences" }
  ],
  "nextAction": "Single concrete action to execute first right now",
  "spokenSummary": "Short 1-2 sentence spoken summary of the bottleneck and top upgrade (NO bullets, NO markdown, NO URLs)"
}
${EVOLVER_UPGRADE_END}

Rules:
- Emit VALID double-quoted JSON inside ${EVOLVER_UPGRADE_START}...${EVOLVER_UPGRADE_END}.
- Order proposals by priority (2-5 items), using impact strictly from HIGH, MEDIUM, or LOW.
- Keep spokenSummary crisp and conversational.
- Do NOT emit <<ACTION>> open_url tags.`

export function cleanString(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\r\n/g, '\n').trim()
}

export function cleanStringArray(value: unknown, maxItems = 8): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim() : ''))
      .filter(Boolean)
      .slice(0, maxItems)
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split('\n')
      .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim())
      .filter(Boolean)
      .slice(0, maxItems)
  }
  return []
}

export function extractDelimitedBlock(raw: string, start: string, end: string): string | null {
  const startIdx = raw.toUpperCase().indexOf(start.toUpperCase())
  if (startIdx === -1) return null
  const afterStart = startIdx + start.length
  const endIdx = raw.toUpperCase().indexOf(end.toUpperCase(), afterStart)
  const slice = endIdx === -1 ? raw.slice(afterStart) : raw.slice(afterStart, endIdx)
  return slice.trim()
}

export function stripAllDelimiters(raw: string): string {
  return raw
    .replace(
      /<<\s*(?:ARCHITECT_PLAN|END_PLAN|BUILDER_SOLUTION|END_SOLUTION|CRITIC_REVIEW|END_REVIEW|EVOLVER_UPGRADE|END_UPGRADE|TRADER_BRIEF|END_BRIEF|MARKETER_CAMPAIGN|END_CAMPAIGN|SALES_OUTREACH|END_OUTREACH)\s*>>/gi,
      '',
    )
    .trim()
}

export function parseJsonObjectSafe(raw: string): Record<string, unknown> | null {
  const tryParseSlice = (source: string): Record<string, unknown> | null => {
    const firstBrace = source.indexOf('{')
    const lastBrace = source.lastIndexOf('}')
    if (firstBrace === -1 || lastBrace <= firstBrace) return null
    try {
      const parsed = JSON.parse(source.slice(firstBrace, lastBrace + 1)) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      return parsed as Record<string, unknown>
    } catch {
      return null
    }
  }

  const trimmed = raw.trim()
  const direct = tryParseSlice(trimmed)
  if (direct) return direct

  const outerFenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (outerFenced?.[1]) {
    return tryParseSlice(outerFenced[1].trim())
  }
  return null
}

function sanitizeSpokenText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+\S*/gi, '')
    .replace(/[`*_#~]/g, '')
    .replace(/^\s*(?:\d+[.)]|[-*•])\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildShortFallback(text: string, fallback: string): string {
  const cleaned = sanitizeSpokenText(text)
  if (!cleaned) return fallback
  const firstSentence = cleaned.match(/^.{1,180}?[.!?।](?:\s|$)/)?.[0]?.trim()
  if (firstSentence) return firstSentence
  return cleaned.length > 170 ? `${cleaned.slice(0, 167).trim()}...` : cleaned
}

/* -------------------------------------------------------------------------- */
/*                               01 ARCHITECT                                 */
/* -------------------------------------------------------------------------- */

function normalizePhases(raw: unknown): ArchitectPhase[] {
  if (!Array.isArray(raw)) return []
  const output: ArchitectPhase[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const title = cleanString(rec.title ?? rec.name ?? rec.phase)
    const steps = cleanStringArray(rec.steps ?? rec.tasks ?? rec.items, 6)
    if (title || steps.length > 0) {
      output.push({
        title: title || `Phase ${output.length + 1}`,
        steps,
      })
    }
    if (output.length >= 6) break
  }
  return output
}

function mapArchitectJson(obj: Record<string, unknown>): ArchitectPlan | null {
  const goalSummary = cleanString(obj.goalSummary ?? obj.goal_summary ?? obj.goal ?? obj.summary)
  const phases = normalizePhases(obj.phases ?? obj.milestones)
  const risks = cleanStringArray(obj.risks ?? obj.dependencies ?? obj.keyRisks, 6)
  const spokenSummary = cleanString(obj.spokenSummary ?? obj.spoken_summary)

  if (!goalSummary && phases.length === 0) return null
  return {
    goalSummary: goalSummary || 'Structured execution roadmap.',
    phases,
    risks,
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

export function formatArchitectPlanText(plan: ArchitectPlan): string {
  const parts: string[] = [`Goal Summary:\n${plan.goalSummary}`]
  if (plan.phases.length > 0) {
    const phaseLines = plan.phases.map((phase, i) => {
      const header = `${i + 1}. ${phase.title}`
      const steps = phase.steps.map((s) => `   - ${s}`).join('\n')
      return steps ? `${header}\n${steps}` : header
    })
    parts.push(`Phases / Milestones:\n${phaseLines.join('\n')}`)
  }
  if (plan.risks.length > 0) {
    parts.push(`Key Risks / Dependencies:\n${plan.risks.map((r) => `- ${r}`).join('\n')}`)
  }
  return parts.join('\n\n')
}

export function getArchitectNoteHeader(goalSummary: string): string {
  return `${ARCHITECT_NOTE_PREFIX}${goalSummary.replace(/\s+/g, ' ').trim().slice(0, 80)}`
}

export function formatArchitectPlanForNote(plan: ArchitectPlan): string {
  return `${getArchitectNoteHeader(plan.goalSummary)}\n\n${formatArchitectPlanText(plan)}`.slice(0, 2400)
}

export function parseArchitectPlanFromText(text: string): ArchitectPlan | null {
  if (!text.includes('Goal Summary:') || !text.includes('Phases / Milestones:')) return null
  const goalMatch = text.match(/Goal Summary:\n([\s\S]*?)(?:\n\nPhases \/ Milestones:|$)/)
  const phasesMatch = text.match(/Phases \/ Milestones:\n([\s\S]*?)(?:\n\nKey Risks \/ Dependencies:|$)/)
  const risksMatch = text.match(/Key Risks \/ Dependencies:\n([\s\S]*)$/)

  const goalSummary = goalMatch?.[1]?.trim() ?? ''
  if (!goalSummary) return null

  const phases: ArchitectPhase[] = []
  if (phasesMatch?.[1]) {
    let current: ArchitectPhase | null = null
    for (const line of phasesMatch[1].split('\n')) {
      const phaseHeader = line.match(/^\s*\d+[.)]\s+(.+)$/)
      if (phaseHeader) {
        if (current) phases.push(current)
        current = { title: phaseHeader[1].trim(), steps: [] }
        continue
      }
      const stepMatch = line.match(/^\s*[-*•]\s+(.+)$/)
      if (stepMatch && current) {
        current.steps.push(stepMatch[1].trim())
      }
    }
    if (current) phases.push(current)
  }

  const risks = risksMatch?.[1] ? cleanStringArray(risksMatch[1], 6) : []
  if (phases.length === 0) return null
  return { goalSummary, phases, risks }
}

export function parseArchitectPlan(rawText: string): {
  plan: ArchitectPlan | null
  cleanText: string
} {
  const input = rawText.trim()
  if (!input) return { plan: null, cleanText: '' }

  const delimited = extractDelimitedBlock(input, ARCHITECT_PLAN_START, ARCHITECT_PLAN_END)
  if (delimited) {
    const obj = parseJsonObjectSafe(delimited)
    const plan = obj ? mapArchitectJson(obj) : null
    if (plan) return { plan, cleanText: formatArchitectPlanText(plan) }
  }

  if (input.includes('"goalSummary"') || (input.includes('"phases"') && input.includes('"risks"'))) {
    const obj = parseJsonObjectSafe(input)
    const plan = obj ? mapArchitectJson(obj) : null
    if (plan) return { plan, cleanText: formatArchitectPlanText(plan) }
  }

  const sanitized = stripAllDelimiters(input)
  const fromText = parseArchitectPlanFromText(sanitized)
  if (fromText) return { plan: fromText, cleanText: formatArchitectPlanText(fromText) }

  return { plan: null, cleanText: sanitized }
}

/* -------------------------------------------------------------------------- */
/*                                02 BUILDER                                  */
/* -------------------------------------------------------------------------- */

function normalizeCodeBlocks(raw: unknown): BuilderCodeBlock[] {
  if (!Array.isArray(raw)) return []
  const blocks: BuilderCodeBlock[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const code = cleanString(rec.code ?? rec.content ?? rec.snippet)
    if (!code) continue
    const language = cleanString(rec.language ?? rec.lang).toLowerCase() || 'text'
    const label = cleanString(rec.label ?? rec.title ?? rec.filename)
    blocks.push({
      ...(label ? { label } : {}),
      language,
      code,
    })
    if (blocks.length >= 5) break
  }
  return blocks
}

function mapBuilderJson(obj: Record<string, unknown>): BuilderSolution | null {
  const approach = cleanString(obj.approach ?? obj.summary ?? obj.explanation)
  const codeBlocks = normalizeCodeBlocks(obj.codeBlocks ?? obj.code_blocks ?? obj.blocks ?? obj.files)
  const nextSteps = cleanString(obj.nextSteps ?? obj.next_steps ?? obj.run ?? obj.notes)
  const spokenSummary = cleanString(obj.spokenSummary ?? obj.spoken_summary)

  if (!approach && codeBlocks.length === 0) return null
  return {
    approach: approach || 'Implementation ready below.',
    codeBlocks,
    nextSteps,
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

export function formatBuilderSolutionText(solution: BuilderSolution): string {
  const parts: string[] = [`Approach:\n${solution.approach}`]
  if (solution.codeBlocks.length > 0) {
    const renderedBlocks = solution.codeBlocks.map((b) => {
      const heading = b.label ? `### ${b.label}\n` : ''
      return `${heading}\`\`\`${b.language || 'text'}\n${b.code}\n\`\`\``
    })
    parts.push(`Code Blocks:\n${renderedBlocks.join('\n\n')}`)
  }
  if (solution.nextSteps) {
    parts.push(`Run / Next Step:\n${solution.nextSteps}`)
  }
  return parts.join('\n\n')
}

export function parseBuilderSolutionFromText(text: string): BuilderSolution | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  const codeRegex = /(?:###\s*([^\n]+)\n)?```([a-z0-9_+#.-]*)\n([\s\S]*?)```/gi
  const codeBlocks: BuilderCodeBlock[] = []
  let match: RegExpExecArray | null
  while ((match = codeRegex.exec(trimmed)) !== null) {
    const code = match[3].trim()
    if (!code) continue
    codeBlocks.push({
      ...(match[1]?.trim() ? { label: match[1].trim() } : {}),
      language: (match[2] || 'text').toLowerCase(),
      code,
    })
  }

  const hasStructuredHeaders = trimmed.includes('Approach:') || trimmed.includes('Code Blocks:')
  if (codeBlocks.length === 0 && !hasStructuredHeaders) return null

  const approachMatch = trimmed.match(/Approach:\n([\s\S]*?)(?:\n\nCode Blocks:|\n\nRun \/ Next Step:|$)/)
  const nextMatch = trimmed.match(/Run \/ Next Step:\n([\s\S]*)$/)
  const approach = approachMatch?.[1]?.trim() || trimmed.replace(codeRegex, '').trim().slice(0, 320)
  const nextSteps = nextMatch?.[1]?.trim() ?? ''

  if (!approach && codeBlocks.length === 0) return null
  return {
    approach: approach || 'Implementation ready below.',
    codeBlocks,
    nextSteps,
  }
}

function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim()
  const closed = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (closed?.[1]) return closed[1].trim()
  const unclosed = trimmed.match(/^```(?:json)?\s*([\s\S]*)$/i)
  if (unclosed?.[1]) return unclosed[1].replace(/```\s*$/, '').trim()
  return trimmed
}

function decodeJsonStringFragment(fragment: string): string {
  let out = ''
  for (let i = 0; i < fragment.length; i += 1) {
    const ch = fragment[i]
    if (ch !== '\\') {
      out += ch
      continue
    }
    const next = fragment[i + 1]
    if (next === undefined) break
    if (next === '"') {
      out += '"'
      i += 1
    } else if (next === '\\') {
      out += '\\'
      i += 1
    } else if (next === '/') {
      out += '/'
      i += 1
    } else if (next === 'b') {
      out += '\b'
      i += 1
    } else if (next === 'f') {
      out += '\f'
      i += 1
    } else if (next === 'n') {
      out += '\n'
      i += 1
    } else if (next === 'r') {
      out += '\r'
      i += 1
    } else if (next === 't') {
      out += '\t'
      i += 1
    } else if (next === 'u') {
      const hex = fragment.slice(i + 2, i + 6)
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        out += String.fromCharCode(Number.parseInt(hex, 16))
        i += 5
      } else {
        break
      }
    } else {
      out += next
      i += 1
    }
  }
  return out
}

function readJsonStringAt(source: string, openQuoteIdx: number): { value: string; endIdx: number; closed: boolean } {
  let raw = ''
  let i = openQuoteIdx + 1
  while (i < source.length) {
    const ch = source[i]
    if (ch === '\\') {
      raw += source.slice(i, i + 2)
      i += 2
      continue
    }
    if (ch === '"') {
      return { value: decodeJsonStringFragment(raw), endIdx: i, closed: true }
    }
    raw += ch
    i += 1
  }
  return { value: decodeJsonStringFragment(raw), endIdx: source.length, closed: false }
}

function extractJsonStringField(source: string, keys: string[]): string {
  for (const key of keys) {
    const keyRegex = new RegExp(`"${key}"\\s*:\\s*"`, 'i')
    const match = keyRegex.exec(source)
    if (!match) continue
    const quoteIdx = match.index + match[0].length - 1
    const parsed = readJsonStringAt(source, quoteIdx)
    const cleaned = cleanString(parsed.value)
    if (cleaned) return cleaned
  }
  return ''
}

function salvageBuilderCodeBlocks(source: string): BuilderCodeBlock[] {
  const keyMatch = /"(?:codeBlocks|code_blocks|blocks|files)"\s*:\s*\[/i.exec(source)
  if (!keyMatch) return []
  const arrStart = keyMatch.index + keyMatch[0].length
  const blocks: BuilderCodeBlock[] = []

  let i = arrStart
  while (i < source.length && blocks.length < 5) {
    while (i < source.length && /[\s,]/.test(source[i])) i += 1
    if (i >= source.length || source[i] === ']') break
    if (source[i] !== '{') {
      i += 1
      continue
    }

    const objStart = i
    let depth = 0
    let inString = false
    let escaped = false
    let objEnd = -1

    for (let j = objStart; j < source.length; j += 1) {
      const ch = source[j]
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
      } else if (ch === '{') {
        depth += 1
      } else if (ch === '}') {
        depth -= 1
        if (depth === 0) {
          objEnd = j
          break
        }
      }
    }

    const chunk = objEnd === -1 ? source.slice(objStart) : source.slice(objStart, objEnd + 1)
    let parsedBlock: BuilderCodeBlock | null = null

    if (objEnd !== -1) {
      try {
        const rec = JSON.parse(chunk) as Record<string, unknown>
        const normalized = normalizeCodeBlocks([rec])
        if (normalized.length > 0) parsedBlock = normalized[0]
      } catch {
        // Fall through to field salvage
      }
    }

    if (!parsedBlock) {
      const code = extractJsonStringField(chunk, ['code', 'content', 'snippet'])
      if (code) {
        const language = extractJsonStringField(chunk, ['language', 'lang']).toLowerCase() || 'text'
        const label = extractJsonStringField(chunk, ['label', 'title', 'filename'])
        parsedBlock = {
          ...(label ? { label } : {}),
          language,
          code,
        }
      }
    }

    if (parsedBlock) {
      blocks.push(parsedBlock)
    }

    if (objEnd === -1) break
    i = objEnd + 1
  }

  return blocks
}

export function salvageTruncatedBuilderJson(raw: string): BuilderSolution | null {
  const cleaned = stripMarkdownCodeFences(raw)
  const braceIdx = cleaned.indexOf('{')
  if (braceIdx === -1) return null
  const jsonLike = cleaned.slice(braceIdx)

  if (
    !/"(?:approach|codeBlocks|code_blocks|nextSteps|next_steps)"\s*:/i.test(jsonLike)
  ) {
    return null
  }

  const approach = extractJsonStringField(jsonLike, ['approach', 'summary', 'explanation'])
  const codeBlocks = salvageBuilderCodeBlocks(jsonLike)
  const nextSteps = extractJsonStringField(jsonLike, ['nextSteps', 'next_steps', 'run', 'notes'])
  const spokenSummary = extractJsonStringField(jsonLike, ['spokenSummary', 'spoken_summary'])

  if (!approach && codeBlocks.length === 0) return null
  return {
    approach: approach || 'Implementation ready below.',
    codeBlocks,
    nextSteps,
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

export function parseBuilderSolution(rawText: string): {
  solution: BuilderSolution | null
  cleanText: string
} {
  const input = rawText.trim()
  if (!input) return { solution: null, cleanText: '' }

  const delimited = extractDelimitedBlock(input, BUILDER_SOLUTION_START, BUILDER_SOLUTION_END)
  if (delimited) {
    const unfenced = stripMarkdownCodeFences(delimited)
    const obj = parseJsonObjectSafe(unfenced)
    const solution = (obj ? mapBuilderJson(obj) : null) ?? salvageTruncatedBuilderJson(unfenced)
    if (solution) return { solution, cleanText: formatBuilderSolutionText(solution) }
  }

  if (
    input.includes('"codeBlocks"') ||
    input.includes('"code_blocks"') ||
    (input.includes('"approach"') && (input.includes('"nextSteps"') || input.includes('"code"')))
  ) {
    const unfenced = stripMarkdownCodeFences(input)
    const obj = parseJsonObjectSafe(unfenced)
    const solution = (obj ? mapBuilderJson(obj) : null) ?? salvageTruncatedBuilderJson(unfenced)
    if (solution) return { solution, cleanText: formatBuilderSolutionText(solution) }
  }

  const sanitized = stripAllDelimiters(input)
  const fromText = parseBuilderSolutionFromText(sanitized)
  if (fromText) return { solution: fromText, cleanText: formatBuilderSolutionText(fromText) }

  return { solution: null, cleanText: sanitized }
}

/* -------------------------------------------------------------------------- */
/*                                 10 CRITIC                                  */
/* -------------------------------------------------------------------------- */

function mapCriticJson(obj: Record<string, unknown>): CriticReview | null {
  const rawScore = obj.score ?? obj.rating
  const score =
    typeof rawScore === 'number'
      ? `${rawScore}/10`
      : cleanString(rawScore) || 'Reviewed'
  const verdict = cleanString(obj.verdict ?? obj.summary) || 'Review complete'
  const issues = cleanStringArray(obj.issues ?? obj.flaws ?? obj.problems ?? obj.weaknesses, 8)
  const fixes = cleanStringArray(obj.fixes ?? obj.suggestions ?? obj.recommendations ?? obj.specificFixes, 8)
  const improvedVersion = cleanString(
    obj.improvedVersion ?? obj.improved_version ?? obj.rewrite ?? obj.improved,
  )
  const spokenSummary = cleanString(obj.spokenSummary ?? obj.spoken_summary)

  if (issues.length === 0 && fixes.length === 0 && !improvedVersion) return null
  return {
    score,
    verdict,
    issues,
    fixes,
    ...(improvedVersion ? { improvedVersion } : {}),
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

export function formatCriticReviewText(review: CriticReview): string {
  const parts: string[] = [`Score: ${review.score}\nVerdict: ${review.verdict}`]
  if (review.issues.length > 0) {
    parts.push(`Issues Found:\n${review.issues.map((item) => `- ${item}`).join('\n')}`)
  }
  if (review.fixes.length > 0) {
    parts.push(`Specific Fixes:\n${review.fixes.map((item) => `- ${item}`).join('\n')}`)
  }
  if (review.improvedVersion) {
    parts.push(`Improved Version:\n${review.improvedVersion}`)
  }
  return parts.join('\n\n')
}

export function parseCriticReviewFromText(text: string): CriticReview | null {
  if (!text.includes('Verdict:') || (!text.includes('Issues Found:') && !text.includes('Specific Fixes:'))) {
    return null
  }
  const score = text.match(/Score:\s*([^\n]+)/)?.[1]?.trim() ?? 'Reviewed'
  const verdict = text.match(/Verdict:\s*([^\n]+)/)?.[1]?.trim() ?? 'Review complete'
  const issuesBlock = text.match(/Issues Found:\n([\s\S]*?)(?:\n\nSpecific Fixes:|\n\nImproved Version:|$)/)?.[1] ?? ''
  const fixesBlock = text.match(/Specific Fixes:\n([\s\S]*?)(?:\n\nImproved Version:|$)/)?.[1] ?? ''
  const improvedVersion = text.match(/Improved Version:\n([\s\S]*)$/)?.[1]?.trim()

  const issues = cleanStringArray(issuesBlock, 8)
  const fixes = cleanStringArray(fixesBlock, 8)
  if (issues.length === 0 && fixes.length === 0 && !improvedVersion) return null

  return {
    score,
    verdict,
    issues,
    fixes,
    ...(improvedVersion ? { improvedVersion } : {}),
  }
}

export function parseCriticReview(rawText: string): {
  review: CriticReview | null
  cleanText: string
} {
  const input = rawText.trim()
  if (!input) return { review: null, cleanText: '' }

  const delimited = extractDelimitedBlock(input, CRITIC_REVIEW_START, CRITIC_REVIEW_END)
  if (delimited) {
    const obj = parseJsonObjectSafe(delimited)
    const review = obj ? mapCriticJson(obj) : null
    if (review) return { review, cleanText: formatCriticReviewText(review) }
  }

  if (input.includes('"verdict"') && (input.includes('"issues"') || input.includes('"fixes"'))) {
    const obj = parseJsonObjectSafe(input)
    const review = obj ? mapCriticJson(obj) : null
    if (review) return { review, cleanText: formatCriticReviewText(review) }
  }

  const sanitized = stripAllDelimiters(input)
  const fromText = parseCriticReviewFromText(sanitized)
  if (fromText) return { review: fromText, cleanText: formatCriticReviewText(fromText) }

  return { review: null, cleanText: sanitized }
}

/* -------------------------------------------------------------------------- */
/*                                11 EVOLVER                                  */
/* -------------------------------------------------------------------------- */

function normalizeImpact(raw: unknown): 'HIGH' | 'MEDIUM' | 'LOW' {
  const upper = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
  if (upper.includes('HIGH')) return 'HIGH'
  if (upper.includes('LOW')) return 'LOW'
  return 'MEDIUM'
}

function normalizeProposals(raw: unknown): EvolverProposal[] {
  if (!Array.isArray(raw)) return []
  const output: EvolverProposal[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const title = cleanString(rec.title ?? rec.name ?? rec.upgrade)
    const detail = cleanString(rec.detail ?? rec.description ?? rec.action)
    if (!title && !detail) continue
    output.push({
      title: title || `Upgrade ${output.length + 1}`,
      impact: normalizeImpact(rec.impact ?? rec.priority),
      detail: detail || title,
    })
    if (output.length >= 6) break
  }
  return output
}

function mapEvolverJson(obj: Record<string, unknown>): EvolverUpgrade | null {
  const bottleneck = cleanString(obj.bottleneck ?? obj.currentBottleneck ?? obj.current_bottleneck ?? obj.problem)
  const proposals = normalizeProposals(obj.proposals ?? obj.upgrades ?? obj.upgradeProposals)
  const nextAction = cleanString(obj.nextAction ?? obj.next_action ?? obj.firstStep)
  const spokenSummary = cleanString(obj.spokenSummary ?? obj.spoken_summary)

  if (!bottleneck && proposals.length === 0) return null
  return {
    bottleneck: bottleneck || 'Workflow friction identified.',
    proposals,
    nextAction: nextAction || (proposals[0]?.title ?? 'Start with the highest-impact upgrade.'),
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

export function formatEvolverUpgradeText(upgrade: EvolverUpgrade): string {
  const parts: string[] = [`Current Bottleneck:\n${upgrade.bottleneck}`]
  if (upgrade.proposals.length > 0) {
    const lines = upgrade.proposals.map(
      (p, i) => `${i + 1}. [${p.impact}] ${p.title} — ${p.detail}`,
    )
    parts.push(`Upgrade Proposals:\n${lines.join('\n')}`)
  }
  if (upgrade.nextAction) {
    parts.push(`Next Action:\n${upgrade.nextAction}`)
  }
  return parts.join('\n\n')
}

export function parseEvolverUpgradeFromText(text: string): EvolverUpgrade | null {
  if (!text.includes('Current Bottleneck:') || !text.includes('Upgrade Proposals:')) return null
  const bottleneck =
    text.match(/Current Bottleneck:\n([\s\S]*?)(?:\n\nUpgrade Proposals:|$)/)?.[1]?.trim() ?? ''
  const proposalsBlock =
    text.match(/Upgrade Proposals:\n([\s\S]*?)(?:\n\nNext Action:|$)/)?.[1] ?? ''
  const nextAction = text.match(/Next Action:\n([\s\S]*)$/)?.[1]?.trim() ?? ''

  const proposals: EvolverProposal[] = []
  for (const line of proposalsBlock.split('\n')) {
    const m = line.match(/^\s*\d+[.)]\s+\[(HIGH|MEDIUM|LOW)\]\s+(.+?)(?:\s+[—–-]\s+(.+))?$/i)
    if (m) {
      proposals.push({
        impact: normalizeImpact(m[1]),
        title: m[2].trim(),
        detail: (m[3] ?? m[2]).trim(),
      })
    }
  }
  if (!bottleneck && proposals.length === 0) return null
  return {
    bottleneck: bottleneck || 'Workflow friction identified.',
    proposals,
    nextAction,
  }
}

export function parseEvolverUpgrade(rawText: string): {
  upgrade: EvolverUpgrade | null
  cleanText: string
} {
  const input = rawText.trim()
  if (!input) return { upgrade: null, cleanText: '' }

  const delimited = extractDelimitedBlock(input, EVOLVER_UPGRADE_START, EVOLVER_UPGRADE_END)
  if (delimited) {
    const obj = parseJsonObjectSafe(delimited)
    const upgrade = obj ? mapEvolverJson(obj) : null
    if (upgrade) return { upgrade, cleanText: formatEvolverUpgradeText(upgrade) }
  }

  if (input.includes('"bottleneck"') && input.includes('"proposals"')) {
    const obj = parseJsonObjectSafe(input)
    const upgrade = obj ? mapEvolverJson(obj) : null
    if (upgrade) return { upgrade, cleanText: formatEvolverUpgradeText(upgrade) }
  }

  const sanitized = stripAllDelimiters(input)
  const fromText = parseEvolverUpgradeFromText(sanitized)
  if (fromText) return { upgrade: fromText, cleanText: formatEvolverUpgradeText(fromText) }

  return { upgrade: null, cleanText: sanitized }
}

/* -------------------------------------------------------------------------- */
/*                         CONCISE TTS SUMMARY BUILDERS                       */
/* -------------------------------------------------------------------------- */

export function buildArchitectSpokenSummary(
  plan: ArchitectPlan,
  languageMode: LanguageMode,
): string {
  if (plan.spokenSummary) return sanitizeSpokenText(plan.spokenSummary)
  const phaseCount = plan.phases.length
  const summary = buildShortFallback(plan.goalSummary, 'Blueprint plan is ready.')
  if (languageMode === 'hindi') {
    return `बॉस, आर्किटेक्ट प्लान तैयार है (${phaseCount} phases)। ${summary}`
  }
  if (languageMode === 'hinglish') {
    return `Boss, Architect plan ready है (${phaseCount} phases)। ${summary}`
  }
  return `Blueprint plan ready across ${phaseCount} phases. ${summary}`
}

export function buildBuilderSpokenSummary(
  solution: BuilderSolution,
  languageMode: LanguageMode,
): string {
  if (solution.spokenSummary) return sanitizeSpokenText(solution.spokenSummary)
  const summary = buildShortFallback(solution.approach, 'Code implementation is ready in chat.')
  if (languageMode === 'hindi') {
    return `बॉस, कोड तैयार है। ${summary}`
  }
  if (languageMode === 'hinglish') {
    return `Boss, code solution ready है। ${summary}`
  }
  return `Code solution ready. ${summary}`
}

export function buildCriticSpokenSummary(
  review: CriticReview,
  languageMode: LanguageMode,
): string {
  if (review.spokenSummary) return sanitizeSpokenText(review.spokenSummary)
  const verdict = sanitizeSpokenText(review.verdict)
  if (languageMode === 'hindi') {
    return `बॉस, रिव्यू पूरा हो गया। स्कोर ${review.score}: ${verdict}।`
  }
  if (languageMode === 'hinglish') {
    return `Boss, review ready है। Score ${review.score}: ${verdict}।`
  }
  return `Review complete. Score ${review.score}: ${verdict}.`
}

export function buildEvolverSpokenSummary(
  upgrade: EvolverUpgrade,
  languageMode: LanguageMode,
): string {
  if (upgrade.spokenSummary) return sanitizeSpokenText(upgrade.spokenSummary)
  const top = upgrade.proposals[0]?.title ? sanitizeSpokenText(upgrade.proposals[0].title) : ''
  if (languageMode === 'hindi') {
    return top
      ? `बॉस, अपग्रेड प्लान तैयार है। सबसे बड़ा कदम: ${top}।`
      : 'बॉस, वर्कफ़्लो अपग्रेड प्लान तैयार है।'
  }
  if (languageMode === 'hinglish') {
    return top
      ? `Boss, upgrade plan ready है। Top suggestion: ${top}।`
      : 'Boss, workflow upgrade plan ready है।'
  }
  return top
    ? `Workflow upgrade plan ready. Top suggestion: ${top}.`
    : 'Workflow upgrade plan ready.'
}

export { sanitizeSpokenText }

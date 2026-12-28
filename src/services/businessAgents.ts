import {
  buildShortFallback,
  cleanString,
  cleanStringArray,
  extractDelimitedBlock,
  parseJsonObjectSafe,
  sanitizeSpokenText,
  stripAllDelimiters,
} from './specialistAgents'
import type {
  LanguageMode,
  MarketerCampaign,
  MarketerChannelCopy,
  SalesFollowUp,
  SalesOutreach,
  TraderBrief,
} from '../types/ultron'

export const TRADER_BRIEF_START = '<<TRADER_BRIEF>>'
export const TRADER_BRIEF_END = '<<END_BRIEF>>'
export const TRADER_NOTE_PREFIX = '📈 Market Brief: '

export const MARKETER_CAMPAIGN_START = '<<MARKETER_CAMPAIGN>>'
export const MARKETER_CAMPAIGN_END = '<<END_CAMPAIGN>>'

export const SALES_OUTREACH_START = '<<SALES_OUTREACH>>'
export const SALES_OUTREACH_END = '<<END_OUTREACH>>'

export const DEFAULT_TRADER_DISCLAIMER =
  'Educational analysis only — not personalized financial or investment advice.'

export const TRADER_DIRECTIVE = `Active agent role: 04 TRADER — market, stock, crypto & risk-management analyst.
Return a crisp, disciplined market brief wrapped inside EXACTLY ONE block:

${TRADER_BRIEF_START}
{
  "marketSummary": "2-3 concise sentences summarizing trend, momentum, or setup",
  "bias": "BULLISH",
  "keyLevels": ["Support: ...", "Resistance: ...", "Watchlist: ..."],
  "riskNote": "1-2 concise sentences covering risk/reward, stop-loss idea, or position sizing discipline",
  "disclaimer": "${DEFAULT_TRADER_DISCLAIMER}",
  "spokenSummary": "Short 1-2 sentence spoken verdict with the bias and main takeaway (NEVER read disclaimers, bullet lists, or URLs)"
}
${TRADER_BRIEF_END}

Rules:
- Emit VALID double-quoted JSON inside ${TRADER_BRIEF_START}...${TRADER_BRIEF_END}.
- Set bias strictly to BULLISH, BEARISH, or NEUTRAL.
- If live search headlines/prices were provided above, ground your summary accurately in them and never invent exact live prices when unverified.
- Keep spokenSummary crisp, conversational, and free of disclaimers, URLs, markdown, or bullet symbols.
- Do NOT emit <<ACTION>> open_url tags.`

export const MARKETER_DIRECTIVE = `Active agent role: 07 MARKETER — growth, campaign & conversion copy specialist.
Return a sharp, ready-to-publish marketing kit wrapped inside EXACTLY ONE block:

${MARKETER_CAMPAIGN_START}
{
  "campaignGoal": "Clear 1-sentence campaign objective & target audience",
  "hook": "Scroll-stopping opening hook (1 crisp line)",
  "channelCopies": [
    { "channel": "Instagram", "copy": "Ready-to-post caption with CTA" },
    { "channel": "LinkedIn / X", "copy": "Short sharp post with value + CTA" }
  ],
  "postingSchedule": "Concise 1-2 line posting cadence or timing plan",
  "nextSteps": "1-2 concrete execution steps to launch and measure",
  "spokenSummary": "Short 1-2 sentence spoken overview of the campaign goal and hook (NEVER read hashtags, bullet lists, or URLs)"
}
${MARKETER_CAMPAIGN_END}

Rules:
- Emit VALID double-quoted JSON inside ${MARKETER_CAMPAIGN_START}...${MARKETER_CAMPAIGN_END}.
- Provide 2-4 crisp channel copy items (e.g., Instagram, Reel Hook, LinkedIn, X/Twitter, Ad Copy).
- Keep spokenSummary natural and free of hashtags, markdown, or URLs.
- Do NOT emit <<ACTION>> open_url tags.`

export const SALES_DIRECTIVE = `Active agent role: 08 SALES — B2B/B2C outreach, pitch & closing specialist.
Return a conversion-focused outreach kit wrapped inside EXACTLY ONE block:

${SALES_OUTREACH_START}
{
  "targetAngle": "1 crisp sentence defining who this targets and the core value hook",
  "subject": "Short high-open-rate email/DM subject line",
  "body": "Concise, personalized outreach message with a clear low-friction CTA",
  "followUps": [
    { "step": "Follow-Up 1", "timing": "Day 3", "message": "Brief value-add bump" },
    { "step": "Follow-Up 2", "timing": "Day 7", "message": "Short breakup / social-proof check-in" }
  ],
  "objectionTip": "1-2 sentences handling the most likely objection cleanly",
  "spokenSummary": "Short 1-2 sentence spoken summary of the outreach angle and CTA (NEVER read bullet lists or URLs)"
}
${SALES_OUTREACH_END}

Rules:
- Emit VALID double-quoted JSON inside ${SALES_OUTREACH_START}...${SALES_OUTREACH_END}.
- Keep messages concise, human, and spam-free (escape newlines as \\n in JSON).
- Keep spokenSummary concise and conversational (no URLs, markdown, or lists).
- Do NOT emit <<ACTION>> open_url tags.`

function stripHashtags(text: string): string {
  return text.replace(/#[\p{L}\p{N}_-]+/gu, '').replace(/\s+/g, ' ').trim()
}

/* -------------------------------------------------------------------------- */
/*                                 04 TRADER                                  */
/* -------------------------------------------------------------------------- */

function normalizeBias(raw: unknown): TraderBrief['bias'] {
  const upper = cleanString(raw).toUpperCase()
  if (upper.includes('BULL')) return 'BULLISH'
  if (upper.includes('BEAR')) return 'BEARISH'
  return 'NEUTRAL'
}

function mapTraderJson(obj: Record<string, unknown>): TraderBrief | null {
  const marketSummary = cleanString(obj.marketSummary ?? obj.market_summary ?? obj.summary ?? obj.analysis)
  const bias = normalizeBias(obj.bias ?? obj.sentiment ?? obj.stance)
  const keyLevels = cleanStringArray(obj.keyLevels ?? obj.key_levels ?? obj.levels ?? obj.watchlist, 8)
  const riskNote = cleanString(obj.riskNote ?? obj.risk_note ?? obj.risk ?? obj.positionSizing)
  const disclaimer = cleanString(obj.disclaimer) || DEFAULT_TRADER_DISCLAIMER
  const spokenSummary = cleanString(obj.spokenSummary ?? obj.spoken_summary)

  if (!marketSummary && keyLevels.length === 0) return null
  return {
    marketSummary: marketSummary || 'Market analysis is ready in chat.',
    bias,
    keyLevels,
    riskNote: riskNote || 'Keep position size conservative and honor predefined stop-loss levels.',
    disclaimer,
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

export function formatTraderBriefText(brief: TraderBrief): string {
  const parts: string[] = [
    `Bias: ${brief.bias}`,
    `Market Summary:\n${brief.marketSummary}`,
  ]
  if (brief.keyLevels.length > 0) {
    parts.push(`Key Levels / Watchlist:\n${brief.keyLevels.map((l) => `- ${l}`).join('\n')}`)
  }
  if (brief.riskNote) {
    parts.push(`Risk & Position Note:\n${brief.riskNote}`)
  }
  if (brief.disclaimer) {
    parts.push(`Disclaimer: ${brief.disclaimer}`)
  }
  return parts.join('\n\n')
}

export function getTraderNoteHeader(summary: string): string {
  return `${TRADER_NOTE_PREFIX}${summary.replace(/\s+/g, ' ').trim().slice(0, 72)}`
}

export function formatTraderBriefForNote(brief: TraderBrief): string {
  return `${getTraderNoteHeader(brief.marketSummary)}\n\n${formatTraderBriefText(brief)}`.slice(0, 2400)
}

export function parseTraderBriefFromText(text: string): TraderBrief | null {
  const trimmed = text.trim()
  if (!trimmed.includes('Bias:') || !trimmed.includes('Market Summary:')) return null

  const biasMatch = trimmed.match(/Bias:\s*(BULLISH|BEARISH|NEUTRAL)/i)
  const summaryMatch = trimmed.match(
    /Market Summary:\n([\s\S]*?)(?:\n\nKey Levels \/ Watchlist:|\n\nRisk & Position Note:|\n\nDisclaimer:|$)/,
  )
  const levelsMatch = trimmed.match(
    /Key Levels \/ Watchlist:\n([\s\S]*?)(?:\n\nRisk & Position Note:|\n\nDisclaimer:|$)/,
  )
  const riskMatch = trimmed.match(/Risk & Position Note:\n([\s\S]*?)(?:\n\nDisclaimer:|$)/)
  const disclaimerMatch = trimmed.match(/Disclaimer:\s*([\s\S]*)$/)

  const marketSummary = summaryMatch?.[1]?.trim() ?? ''
  if (!marketSummary) return null

  return {
    bias: normalizeBias(biasMatch?.[1] ?? 'NEUTRAL'),
    marketSummary,
    keyLevels: levelsMatch?.[1] ? cleanStringArray(levelsMatch[1], 8) : [],
    riskNote: riskMatch?.[1]?.trim() || 'Manage position size carefully.',
    disclaimer: disclaimerMatch?.[1]?.trim() || DEFAULT_TRADER_DISCLAIMER,
  }
}

export function parseTraderBrief(rawText: string): {
  brief: TraderBrief | null
  cleanText: string
} {
  const input = rawText.trim()
  if (!input) return { brief: null, cleanText: '' }

  const delimited = extractDelimitedBlock(input, TRADER_BRIEF_START, TRADER_BRIEF_END)
  if (delimited) {
    const obj = parseJsonObjectSafe(delimited)
    const brief = obj ? mapTraderJson(obj) : null
    if (brief) return { brief, cleanText: formatTraderBriefText(brief) }
  }

  if (input.includes('"marketSummary"') && input.includes('"bias"')) {
    const obj = parseJsonObjectSafe(input)
    const brief = obj ? mapTraderJson(obj) : null
    if (brief) return { brief, cleanText: formatTraderBriefText(brief) }
  }

  const sanitized = stripAllDelimiters(input)
  const fromText = parseTraderBriefFromText(sanitized)
  if (fromText) return { brief: fromText, cleanText: formatTraderBriefText(fromText) }

  return { brief: null, cleanText: sanitized }
}

/* -------------------------------------------------------------------------- */
/*                                07 MARKETER                                 */
/* -------------------------------------------------------------------------- */

function normalizeChannelCopies(raw: unknown): MarketerChannelCopy[] {
  if (!Array.isArray(raw)) return []
  const items: MarketerChannelCopy[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    const copy = cleanString(rec.copy ?? rec.caption ?? rec.text ?? rec.content)
    if (!copy) continue
    const channel = cleanString(rec.channel ?? rec.platform ?? rec.label) || `Channel ${items.length + 1}`
    items.push({ channel, copy })
    if (items.length >= 6) break
  }
  return items
}

function mapMarketerJson(obj: Record<string, unknown>): MarketerCampaign | null {
  const campaignGoal = cleanString(obj.campaignGoal ?? obj.campaign_goal ?? obj.goal)
  const hook = cleanString(obj.hook ?? obj.openingHook ?? obj.headline)
  const channelCopies = normalizeChannelCopies(
    obj.channelCopies ?? obj.channel_copies ?? obj.captions ?? obj.copies,
  )
  const postingSchedule = cleanString(obj.postingSchedule ?? obj.posting_schedule ?? obj.schedule)
  const nextSteps = cleanString(obj.nextSteps ?? obj.next_steps ?? obj.cta)
  const spokenSummary = cleanString(obj.spokenSummary ?? obj.spoken_summary)

  if (!campaignGoal && !hook && channelCopies.length === 0) return null
  return {
    campaignGoal: campaignGoal || 'High-conversion marketing campaign',
    hook: hook || '',
    channelCopies,
    postingSchedule,
    nextSteps,
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

export function formatMarketerCampaignText(campaign: MarketerCampaign): string {
  const parts: string[] = [`Campaign Goal:\n${campaign.campaignGoal}`]
  if (campaign.hook) {
    parts.push(`Hook:\n${campaign.hook}`)
  }
  if (campaign.channelCopies.length > 0) {
    const rendered = campaign.channelCopies.map((item) => `### ${item.channel}\n${item.copy}`)
    parts.push(`Channel Copy:\n${rendered.join('\n\n')}`)
  }
  if (campaign.postingSchedule) {
    parts.push(`Posting Schedule:\n${campaign.postingSchedule}`)
  }
  if (campaign.nextSteps) {
    parts.push(`Next Steps:\n${campaign.nextSteps}`)
  }
  return parts.join('\n\n')
}

export function parseMarketerCampaignFromText(text: string): MarketerCampaign | null {
  const trimmed = text.trim()
  if (!trimmed.includes('Campaign Goal:')) return null

  const goalMatch = trimmed.match(
    /Campaign Goal:\n([\s\S]*?)(?:\n\nHook:|\n\nChannel Copy:|\n\nPosting Schedule:|\n\nNext Steps:|$)/,
  )
  const hookMatch = trimmed.match(
    /Hook:\n([\s\S]*?)(?:\n\nChannel Copy:|\n\nPosting Schedule:|\n\nNext Steps:|$)/,
  )
  const copiesMatch = trimmed.match(
    /Channel Copy:\n([\s\S]*?)(?:\n\nPosting Schedule:|\n\nNext Steps:|$)/,
  )
  const scheduleMatch = trimmed.match(/Posting Schedule:\n([\s\S]*?)(?:\n\nNext Steps:|$)/)
  const nextMatch = trimmed.match(/Next Steps:\n([\s\S]*)$/)

  const channelCopies: MarketerChannelCopy[] = []
  if (copiesMatch?.[1]) {
    const blocks = copiesMatch[1].split(/\n\n(?=###\s)/)
    for (const block of blocks) {
      const m = block.match(/^###\s*([^\n]+)\n([\s\S]*)$/)
      if (m?.[1] && m?.[2]?.trim()) {
        channelCopies.push({ channel: m[1].trim(), copy: m[2].trim() })
      }
    }
  }

  const campaignGoal = goalMatch?.[1]?.trim() ?? ''
  if (!campaignGoal && channelCopies.length === 0) return null

  return {
    campaignGoal: campaignGoal || 'Marketing campaign ready below.',
    hook: hookMatch?.[1]?.trim() ?? '',
    channelCopies,
    postingSchedule: scheduleMatch?.[1]?.trim() ?? '',
    nextSteps: nextMatch?.[1]?.trim() ?? '',
  }
}

export function parseMarketerCampaign(rawText: string): {
  campaign: MarketerCampaign | null
  cleanText: string
} {
  const input = rawText.trim()
  if (!input) return { campaign: null, cleanText: '' }

  const delimited = extractDelimitedBlock(input, MARKETER_CAMPAIGN_START, MARKETER_CAMPAIGN_END)
  if (delimited) {
    const obj = parseJsonObjectSafe(delimited)
    const campaign = obj ? mapMarketerJson(obj) : null
    if (campaign) return { campaign, cleanText: formatMarketerCampaignText(campaign) }
  }

  if (input.includes('"campaignGoal"') && (input.includes('"channelCopies"') || input.includes('"hook"'))) {
    const obj = parseJsonObjectSafe(input)
    const campaign = obj ? mapMarketerJson(obj) : null
    if (campaign) return { campaign, cleanText: formatMarketerCampaignText(campaign) }
  }

  const sanitized = stripAllDelimiters(input)
  const fromText = parseMarketerCampaignFromText(sanitized)
  if (fromText) return { campaign: fromText, cleanText: formatMarketerCampaignText(fromText) }

  return { campaign: null, cleanText: sanitized }
}

/* -------------------------------------------------------------------------- */
/*                                  08 SALES                                  */
/* -------------------------------------------------------------------------- */

function normalizeFollowUps(raw: unknown): SalesFollowUp[] {
  if (!Array.isArray(raw)) return []
  const list: SalesFollowUp[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      list.push({
        step: `Follow-Up ${list.length + 1}`,
        timing: '',
        message: item.trim(),
      })
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>
      const message = cleanString(rec.message ?? rec.copy ?? rec.text ?? rec.detail)
      if (!message) continue
      list.push({
        step: cleanString(rec.step ?? rec.title) || `Follow-Up ${list.length + 1}`,
        timing: cleanString(rec.timing ?? rec.day ?? rec.when),
        message,
      })
    }
    if (list.length >= 5) break
  }
  return list
}

function mapSalesJson(obj: Record<string, unknown>): SalesOutreach | null {
  const targetAngle = cleanString(obj.targetAngle ?? obj.target_angle ?? obj.target ?? obj.angle)
  const subject = cleanString(obj.subject ?? obj.subjectLine ?? obj.subject_line)
  const body = cleanString(obj.body ?? obj.message ?? obj.emailBody ?? obj.pitch)
  const followUps = normalizeFollowUps(obj.followUps ?? obj.follow_ups ?? obj.sequence)
  const objectionTip = cleanString(obj.objectionTip ?? obj.objection_tip ?? obj.objection)
  const spokenSummary = cleanString(obj.spokenSummary ?? obj.spoken_summary)

  if (!body && !subject && !targetAngle) return null
  return {
    targetAngle: targetAngle || 'Focused outreach sequence',
    subject: subject || 'Quick question',
    body: body || '',
    followUps,
    objectionTip: objectionTip || '',
    ...(spokenSummary ? { spokenSummary } : {}),
  }
}

export function formatSalesOutreachText(outreach: SalesOutreach): string {
  const parts: string[] = [
    `Target / Angle:\n${outreach.targetAngle}`,
    `Outreach Message:\nSubject: ${outreach.subject}\n\n${outreach.body}`.trim(),
  ]
  if (outreach.followUps.length > 0) {
    const rendered = outreach.followUps.map((f) => {
      const heading = f.timing ? `${f.step} (${f.timing})` : f.step
      return `- ${heading}: ${f.message}`
    })
    parts.push(`Follow-Up Sequence:\n${rendered.join('\n')}`)
  }
  if (outreach.objectionTip) {
    parts.push(`Objection Tip:\n${outreach.objectionTip}`)
  }
  return parts.join('\n\n')
}

export function parseSalesOutreachFromText(text: string): SalesOutreach | null {
  const trimmed = text.trim()
  if (!trimmed.includes('Target / Angle:') || !trimmed.includes('Outreach Message:')) return null

  const targetMatch = trimmed.match(/Target \/ Angle:\n([\s\S]*?)(?:\n\nOutreach Message:|$)/)
  const messageMatch = trimmed.match(
    /Outreach Message:\n([\s\S]*?)(?:\n\nFollow-Up Sequence:|\n\nObjection Tip:|$)/,
  )
  const followMatch = trimmed.match(/Follow-Up Sequence:\n([\s\S]*?)(?:\n\nObjection Tip:|$)/)
  const objectionMatch = trimmed.match(/Objection Tip:\n([\s\S]*)$/)

  const rawMessage = messageMatch?.[1]?.trim() ?? ''
  const subjectLineMatch = rawMessage.match(/^Subject:\s*([^\n]+)(?:\n\n([\s\S]*))?$/i)
  const subject = subjectLineMatch?.[1]?.trim() ?? ''
  const body = (subjectLineMatch ? subjectLineMatch[2] : rawMessage)?.trim() ?? ''

  const followUps: SalesFollowUp[] = []
  if (followMatch?.[1]) {
    for (const line of followMatch[1].split('\n')) {
      const cleaned = line.replace(/^\s*[-*•]\s*/, '').trim()
      if (!cleaned) continue
      const m = cleaned.match(/^([^:(]+?)(?:\s*\(([^)]+)\))?:\s*([\s\S]+)$/)
      if (m) {
        followUps.push({
          step: m[1].trim(),
          timing: m[2]?.trim() ?? '',
          message: m[3].trim(),
        })
      } else {
        followUps.push({ step: `Follow-Up ${followUps.length + 1}`, timing: '', message: cleaned })
      }
    }
  }

  if (!targetMatch?.[1]?.trim() && !body) return null
  return {
    targetAngle: targetMatch?.[1]?.trim() || 'Focused outreach sequence',
    subject: subject || 'Quick question',
    body,
    followUps,
    objectionTip: objectionMatch?.[1]?.trim() ?? '',
  }
}

export function parseSalesOutreach(rawText: string): {
  outreach: SalesOutreach | null
  cleanText: string
} {
  const input = rawText.trim()
  if (!input) return { outreach: null, cleanText: '' }

  const delimited = extractDelimitedBlock(input, SALES_OUTREACH_START, SALES_OUTREACH_END)
  if (delimited) {
    const obj = parseJsonObjectSafe(delimited)
    const outreach = obj ? mapSalesJson(obj) : null
    if (outreach) return { outreach, cleanText: formatSalesOutreachText(outreach) }
  }

  if (input.includes('"targetAngle"') && (input.includes('"body"') || input.includes('"followUps"'))) {
    const obj = parseJsonObjectSafe(input)
    const outreach = obj ? mapSalesJson(obj) : null
    if (outreach) return { outreach, cleanText: formatSalesOutreachText(outreach) }
  }

  const sanitized = stripAllDelimiters(input)
  const fromText = parseSalesOutreachFromText(sanitized)
  if (fromText) return { outreach: fromText, cleanText: formatSalesOutreachText(fromText) }

  return { outreach: null, cleanText: sanitized }
}

/* -------------------------------------------------------------------------- */
/*                         CONCISE TTS SUMMARY BUILDERS                       */
/* -------------------------------------------------------------------------- */

function stripDisclaimerForSpeech(text: string): string {
  return text.replace(/disclaimer\s*:[\s\S]*$/i, '').trim()
}

export function buildTraderSpokenSummary(
  brief: TraderBrief,
  languageMode: LanguageMode,
): string {
  if (brief.spokenSummary) {
    return sanitizeSpokenText(stripHashtags(stripDisclaimerForSpeech(brief.spokenSummary)))
  }
  const summary = buildShortFallback(stripDisclaimerForSpeech(brief.marketSummary), 'Market brief is ready in chat.')
  if (languageMode === 'hindi') {
    return `बॉस, मार्केट ब्रीफ तैयार है। बायस ${brief.bias} है। ${summary}`
  }
  if (languageMode === 'hinglish') {
    return `Boss, market brief ready है। Bias ${brief.bias} है। ${summary}`
  }
  return `Market brief ready. Bias is ${brief.bias}. ${summary}`
}

export function buildMarketerSpokenSummary(
  campaign: MarketerCampaign,
  languageMode: LanguageMode,
): string {
  if (campaign.spokenSummary) {
    return sanitizeSpokenText(stripHashtags(campaign.spokenSummary))
  }
  const summary = buildShortFallback(
    stripHashtags(campaign.hook || campaign.campaignGoal),
    'Campaign copy is ready in chat.',
  )
  if (languageMode === 'hindi') {
    return `बॉस, मार्केटिंग कैंपेन तैयार है। ${summary}`
  }
  if (languageMode === 'hinglish') {
    return `Boss, marketing campaign ready है। ${summary}`
  }
  return `Marketing campaign ready. ${summary}`
}

export function buildSalesSpokenSummary(
  outreach: SalesOutreach,
  languageMode: LanguageMode,
): string {
  if (outreach.spokenSummary) {
    return sanitizeSpokenText(stripHashtags(outreach.spokenSummary))
  }
  const summary = buildShortFallback(
    stripHashtags(outreach.targetAngle || outreach.subject),
    'Outreach sequence is ready in chat.',
  )
  if (languageMode === 'hindi') {
    return `बॉस, सेल्स आउटरीच मैसेज तैयार है। ${summary}`
  }
  if (languageMode === 'hinglish') {
    return `Boss, sales outreach ready है। ${summary}`
  }
  return `Sales outreach ready. ${summary}`
}

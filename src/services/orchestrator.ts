import {
  hasExplicitOpenYouTubeIntent,
  isCreatorContentPrompt,
  stripSurroundingQuotes,
} from './actionParser'
import { LANGUAGE_DIRECTIVES, TONE_DIRECTIVES } from '../constants/defaults'
import { CREATOR_STUDIO_DIRECTIVE } from './creatorStudio'
import { GeminiError, generateUltronReply, type GeminiRequestOptions, type GeminiRetryHandler } from './gemini'
import { generateGroqReply, GROQ_SMART_MODEL, resolveGroqApiKey } from './groq'
import type { AgentRole, ChatMessage, UltronSettings } from '../types/ultron'

export interface AgentRoleMeta {
  role: AgentRole
  label: string
  directive: string
}

export const AGENT_ROLE_META: Record<AgentRole, AgentRoleMeta> = {
  OPERATOR: {
    role: 'OPERATOR',
    label: 'OPERATOR',
    directive:
      'Active agent role: OPERATOR — focused on executing browser/site opens, Gmail/inbox checks, Calendar, YouTube stats, timers, and Notes actions crisply and reliably. Keep spoken confirmations short and action-first.',
  },
  CREATOR: {
    role: 'CREATOR',
    label: 'CREATOR',
    directive: CREATOR_STUDIO_DIRECTIVE,
  },
  RESEARCHER: {
    role: 'RESEARCHER',
    label: 'RESEARCHER',
    directive:
      'Active agent role: RESEARCHER — sharp technical & debugging specialist. Explain concepts, trace bugs, and answer engineering questions accurately and concisely in clear Hinglish/English (Devanagari for Hindi words, English script for code/tech terms).',
  },
  GENERAL: {
    role: 'GENERAL',
    label: 'GENERAL',
    directive:
      'Active agent role: GENERAL — friendly, sharp conversational assistant for greetings, banter, and quick follow-ups.',
  },
}

const OPERATOR_PATTERN =
  /(?:^\s*(?:(?:hey\s+ultron|ultron|please|pls|bhai|zara)\s+)?launch\b)|\b(?:open|kholo|khol\s*do|launch\s+karo|visit|go\s+to|goto|chalao|timer|pomodoro|countdown|alarm|gmail|email|emails|mail|inbox|unread|calendar|events?|schedule|meeting|note\s+likho|notes?|todo|reminder|bookmark|browser|chrome|edge|firefox|brave|youtube\s+pe|amazon\s+pe|flipkart\s+pe|stats|subscribers?)\b|\bgoogle\s+(?:pe|par|me|mein)\b.{0,48}\b(?:kholo|khol\s*do|open(?:\s*karo)?)\b|खोलो|खोल|चलाओ|ईमेल|मेल|कैलेंडर|टाइमर|नोट/iu

const RESEARCHER_PATTERN =
  /\b(?:debug|error|exception|traceback|stack\s*trace|bug|fix\s+(?:this|the|my)?\s*code|compile|syntax|algorithm|complexity|big\s*o|architecture|explain|how\s+(?:does|do|to|can)|why\s+(?:does|is|did|are)|difference\s+between|compare|vs\b|react|typescript|javascript|python|rust|golang|java|c\+\+|sql|database|supabase|api|rest|graphql|docker|git|vercel|llm|transformer|neural|quantum|physics|math|kaise\s+(?:kaam|hota|kare|banta)|kya\s+hota\s+hai|samjhao|code\s+(?:batao|likho|explain)|latest|news|headlines?|trending|price|rate|cost|kitna|kitne|current|currently|score|live\s+(?:score|news|update|match)|winner|who\s+won|who\s+is|what\s+happened|when\s+is|when\s+did|where\s+is|capital\s+of|released?|release\s+date|launch(?:ed|\s+date)?|stock|nifty|sensex|bitcoin|btc|eth|crypto|gold\s+price|silver\s+price|weather|mausam|temperature|forecast|kya\s+chal\s+raha|search\s+karo|search\s+kar\s*do|search|dhundho|dhoondo|look\s*up|lookup|web\s+search|find\s+out|aaj\s+(?:ki|ke|ka)\s+(?:news|khabar|weather|mausam|score|price|rate|gold|match|update|latest))\b|समझाओ|कैसे\s+काम|कोड|बग|एरर|ताज़ा|ताजा|खबर|न्यूज़|न्यूज|कीमत|भाव|ट्रेंडिंग|क्या\s+चल\s+रहा|स्कोर|मौसम/iu

/**
 * Lightweight Phase 1 Orchestrator classifier.
 * Classifies every user request into OPERATOR, CREATOR, RESEARCHER, or GENERAL.
 */
export function classifyAgentRole(rawInput: string, hasLocalOperatorMatch = false): AgentRole {
  const text = stripSurroundingQuotes(rawInput)
  if (!text) return 'GENERAL'

  // Content-creation queries mentioning "video", "short", or "YouTube" MUST route to CREATOR
  // unless the user explicitly commanded to open/play YouTube.
  if (isCreatorContentPrompt(text) && !hasExplicitOpenYouTubeIntent(text)) {
    return 'CREATOR'
  }
  if (hasLocalOperatorMatch) return 'OPERATOR'
  if (OPERATOR_PATTERN.test(text)) return 'OPERATOR'
  if (RESEARCHER_PATTERN.test(text)) return 'RESEARCHER'
  return 'GENERAL'
}

export interface GuardianDecision {
  requiresConfirmation: boolean
  reason: string
  actionSummary: string
  promptText: string
}

const GUARDIAN_RULES: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(?:send|bhejo|bhej\s*do|reply\s+to|forward|compose\s+and\s+send)\b.{0,28}\b(?:email|emails|mail|gmail|message|msg|whatsapp|dm|sms|tweet|post)\b|\b(?:email|emails|mail|gmail|message|msg|whatsapp|dm|sms)\b.{0,28}\b(?:send|bhejo|bhej\s*do|forward|kar\s*do)\b|ईमेल\s*भेजो|मैसेज\s*भेजो|मेल\s*भेजो/iu,
    reason: 'sending an external email or message',
  },
  {
    pattern:
      /\b(?:upload|publish|post\s+karo|live\s+karo|push\s+to\s+prod|deploy\s+to\s+prod|make\s+public)\b.{0,30}(?:\b(?:video|youtube|reel|short|post|repo|site|app|file|content|story)\b|$)|\b(?:video|youtube|reel|short|post|repo|site|app|file|content|story)\b.{0,28}\b(?:upload|publish|post\s+karo|live\s+karo|public\s+karo)\b|वीडियो\s*अपलोड|अपलोड\s*करो|पब्लिश\s*करो/iu,
    reason: 'uploading or publishing content externally',
  },
  {
    pattern:
      /\b(?:delete\s+(?:all|every|my\s+account|account|repo|repository|email|emails|mail|file|files|folder|database|table)|remove\s+(?:all|account|repo|email|files?)|wipe|erase|format\s+drive|rm\s+-rf|clear\s+(?:all\s+)?(?:memory|notes|history|inbox)|(?:saare|all|sab)\s+(?:notes|emails|mails|files|messages)\s+(?:delete|hata|saaf|clear)|(?:account|repo|repository|database|table|folder|memory|inbox)\s+(?:delete|clear|wipe|hata)|sab\s+(?:delete|clear|hata))\b|सब\s*डिलीट|सारे\s*डिलीट|अकाउंट\s*डिलीट|मेमोरी\s*क्लियर/iu,
    reason: 'deleting or wiping data',
  },
]

const CONFIRM_YES_PATTERN =
  /^(?:(?:please|boss|bhai)[,.!?\s।]+)*(?:(?:yes|yeah|yep|yup|confirm|confirmed|approve|approved|proceed|execute|go\s+ahead|do\s+it|ok|okay|sure|haan|han|ha|kar\s+do|bhej\s+do|delete\s+kar\s+do|upload\s+kar\s+do|हाँ|हां|कन्फर्म|कर\s+दो|ठीक\s+है)[,.!?\s।]*)+(?:(?:please|boss|bhai)[,.!?\s।]*)*$/iu

const CONFIRM_NO_PATTERN =
  /^(?:(?:please|boss|bhai)[,.!?\s।]+)*(?:(?:no|nope|cancel|cancelled|abort|stop|deny|reject|nahi|nah|na|mat\s+karo|rehne\s+do|chhodo|ruk\s+jao|ruko|bas|bass|नहीं|कैंसल|मत\s+करो|रहने\s+दो|रुक\s+जाओ)[,.!?\s।]*)+(?:(?:please|boss|bhai)[,.!?\s।]*)*$/iu

/**
 * Guardian safety check: intercepts destructive or external actions so Ultron
 * asks for explicit voice confirmation before proceeding.
 */
export function evaluateGuardianSafety(rawInput: string): GuardianDecision | null {
  const clean = stripSurroundingQuotes(rawInput)
  if (!clean) return null

  for (const rule of GUARDIAN_RULES) {
    if (rule.pattern.test(clean)) {
      const compact = clean.slice(0, 90)
      return {
        requiresConfirmation: true,
        reason: rule.reason,
        actionSummary: compact,
        promptText: `Guardian check boss: "${compact}" (${rule.reason}) के लिए confirmation चाहिए। आगे बढ़ने के लिए "Yes" या "Confirm" बोलो, वरना "Cancel" बोलो।`,
      }
    }
  }
  return null
}

export function matchGuardianConfirmation(rawInput: string): 'confirm' | 'cancel' | null {
  const clean = stripSurroundingQuotes(rawInput)
  if (!clean || clean.length > 48) return null
  if (CONFIRM_YES_PATTERN.test(clean)) return 'confirm'
  if (CONFIRM_NO_PATTERN.test(clean)) return 'cancel'
  return null
}

export interface OrchestratedReplyResult {
  rawText: string
  modelUsed: string
  agentRole: AgentRole
  provider: 'gemini' | 'groq'
  fallbackFromGemini?: boolean
  fallbackReason?: string
}

const FAST_GROQ_FAILOVER_ROLES = new Set<AgentRole>(['CREATOR', 'RESEARCHER', 'GENERAL'])

/**
 * When Groq is configured for CREATOR/RESEARCHER/GENERAL, cap Gemini to the primary model
 * (plus at most 1 fast fallback on 429/503, and 0 extra models on 408 timeout) and skip
 * cold /models discovery so failover to Groq feels snappy instead of stalling for 30–60s.
 */
const GROQ_FAST_FAILOVER_GEMINI_OPTIONS: GeminiRequestOptions = {
  timeoutMs: 8500,
  maxFallbackModels: 1,
  skipDiscovery: true,
  fastFailStatuses: [408],
}

function getGeminiFallbackReason(err: unknown): { reason: string; status?: number } {
  if (err instanceof GeminiError) {
    const status =
      typeof err.status === 'number' && err.status > 0
        ? err.status
        : err.attempts?.find((a) => a.status > 0)?.status
    if (status === 408) return { reason: 'HTTP 408 timeout', status }
    if (status === 429) return { reason: 'HTTP 429 rate limit', status }
    if (status === 503) return { reason: 'HTTP 503 high demand', status }
    if (status && status > 0) return { reason: `HTTP ${status}`, status }
  }
  return { reason: 'Gemini unavailable' }
}

function buildCombinedSystemPrompt(
  settings: UltronSettings,
  role: AgentRole,
  extraContext?: string,
): string {
  const meta = AGENT_ROLE_META[role]
  const sections = [
    settings.systemPrompt.trim(),
    LANGUAGE_DIRECTIVES[settings.languageMode],
    TONE_DIRECTIVES[settings.tonePreset],
    meta.directive,
  ]
  if (extraContext?.trim()) {
    sections.push(extraContext.trim())
  }
  return sections.join('\n\n')
}

/**
 * Multi-engine Phase 1 Orchestrator:
 * - GENERAL / quick chat: prefers ultra-fast Groq when GROQ_API_KEY is available, else Gemini.
 * - CREATOR / RESEARCHER: prefers Gemini (primary + max 1 fast retry on 429/503, instant exit on 408),
 *   and automatically fails over to Groq (llama-3.3-70b-versatile) when GROQ_API_KEY is set.
 * - OPERATOR: prefers Gemini (with Flash fallbacks) for tool-calling actions, with Groq safety net.
 */
export async function generateOrchestratedReply(
  userPrompt: string,
  history: ChatMessage[],
  settings: UltronSettings,
  role: AgentRole,
  signal?: AbortSignal,
  onRetry?: GeminiRetryHandler,
  extraContext?: string,
): Promise<OrchestratedReplyResult> {
  const groqKey = resolveGroqApiKey(settings)
  const hasGeminiKey = settings.geminiApiKey.trim().length > 0
  const roleDirective = extraContext?.trim()
    ? `${AGENT_ROLE_META[role].directive}\n\n${extraContext.trim()}`
    : AGENT_ROLE_META[role].directive
  const fullSystemForGroq = buildCombinedSystemPrompt(settings, role, extraContext)
  let groqAttempted = false

  // Fast lane: use Groq first for lightweight GENERAL turns (or when only Groq key is set)
  const preferGroqFirst = Boolean(groqKey) && (role === 'GENERAL' || !hasGeminiKey)
  if (preferGroqFirst) {
    groqAttempted = true
    const groqRes = await generateGroqReply(
      userPrompt,
      history,
      fullSystemForGroq,
      groqKey,
      role,
      signal,
    )
    if (groqRes) {
      return {
        ...groqRes,
        agentRole: role,
        provider: 'groq',
      }
    }
    if (!hasGeminiKey) {
      throw new Error('Groq failed and no Gemini API key is configured. Check Settings → API Keys.')
    }
  }

  // Primary heavy/tool-capable lane: Gemini (fast-bounded when Groq failover is available)
  const useFastGroqFailover = Boolean(groqKey) && !groqAttempted && FAST_GROQ_FAILOVER_ROLES.has(role)
  const geminiOptions = useFastGroqFailover ? GROQ_FAST_FAILOVER_GEMINI_OPTIONS : undefined

  try {
    const geminiRes = await generateUltronReply(
      userPrompt,
      history,
      settings,
      signal,
      onRetry,
      roleDirective,
      geminiOptions,
    )
    return {
      ...geminiRes,
      agentRole: role,
      provider: 'gemini',
    }
  } catch (geminiErr) {
    // Resilience fallback: if Gemini hits 408/429/503 (or other failure) and Groq is configured,
    // seamlessly fail over to Groq (preferring llama-3.3-70b-versatile) without hard error toast.
    if (groqKey && !groqAttempted && !signal?.aborted) {
      const { reason, status } = getGeminiFallbackReason(geminiErr)
      console.warn(
        `[ULTRON Orchestrator] Gemini failed (${reason}) for [${role}], falling back to Groq (${GROQ_SMART_MODEL}):`,
        geminiErr,
      )
      onRetry?.({
        attempt: 1,
        maxRetries: 1,
        delayMs: 0,
        reason: `${reason} · Switching to Groq (${GROQ_SMART_MODEL})`,
        model: GROQ_SMART_MODEL,
        status,
      })
      const groqFallback = await generateGroqReply(
        userPrompt,
        history,
        fullSystemForGroq,
        groqKey,
        role,
        signal,
        true,
      )
      if (groqFallback) {
        return {
          ...groqFallback,
          agentRole: role,
          provider: 'groq',
          fallbackFromGemini: true,
          fallbackReason: reason,
        }
      }
    }
    throw geminiErr
  }
}

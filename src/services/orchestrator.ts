import { AGENT_REGISTRY } from '../constants/agents'
import { LANGUAGE_DIRECTIVES, TONE_DIRECTIVES } from '../constants/defaults'
import {
  hasExplicitOpenYouTubeIntent,
  isCreatorContentPrompt,
  stripSurroundingQuotes,
} from './actionParser'
import { buildActiveSkillsContext, getActiveSkillsForAgent } from './agentSkills'
import { GeminiError, generateUltronReply, type GeminiRequestOptions, type GeminiRetryHandler } from './gemini'
import { generateGroqReply, GROQ_SMART_MODEL, resolveGroqApiKey } from './groq'
import { callVaultProvider, resolveVaultModel, VaultProviderError } from './providerRouter'
import type { AgentRole, ChatMessage, UltronSettings, VaultProvider } from '../types/ultron'

export const AGENT_ROLE_META = AGENT_REGISTRY

const OPERATOR_PATTERN =
  /(?:^\s*(?:(?:hey\s+ultron|ultron|please|pls|bhai|zara)\s+)?launch\b)|\b(?:open|kholo|khol\s*do|launch\s+karo|visit|go\s+to|goto|chalao|timer|pomodoro|countdown|alarm|gmail|email|emails|mail|inbox|unread|calendar|events?|schedule|meeting|note\s+likho|notes?|todo|reminder|bookmark|browser|chrome|edge|firefox|brave|youtube\s+pe|amazon\s+pe|flipkart\s+pe|stats|subscribers?)\b|\bgoogle\s+(?:pe|par|me|mein)\b.{0,48}\b(?:kholo|khol\s*do|open(?:\s*karo)?)\b|खोलो|खोल|चलाओ|ईमेल|मेल|कैलेंडर|टाइमर|नोट/iu

const GUARDIAN_QUERY_PATTERN =
  /\b(?:security\s+(?:audit|check|review)|privacy\s+(?:risk|check|policy)|is\s+(?:this|it)\s+safe|vulnerability|phishing|scam\s+check|api\s+key\s+leak|encrypt|permission\s+risk)\b|सुरक्षा|सेफ्टी|प्राइवेसी/iu

const MEMORY_QUERY_PATTERN =
  /\b(?:remember\s+that|what\s+did\s+we\s+(?:talk|discuss)|previous\s+(?:chat|conversation)|summarize\s+(?:our\s+)?(?:chat|memory)|recall|pending\s+notes|my\s+notes|notes?\s+list|yaad\s+rakh(?:na|o)|pichli\s+baat)\b|याद\s+रख|पिछली\s+बात/iu

const RESEARCHER_PATTERN =
  /\b(?:latest|news|headlines?|trending|price|rate|cost|kitna|kitne|current|currently|score|live\s+(?:score|news|update|match)|winner|who\s+won|who\s+is|what\s+happened|when\s+is|when\s+did|where\s+is|capital\s+of|released?|release\s+date|launch(?:ed|\s+date)?|weather|mausam|temperature|forecast|kya\s+chal\s+raha|search\s+karo|search\s+kar\s*do|search|dhundho|dhoondo|look\s*up|lookup|web\s+search|find\s+out|aaj\s+(?:ki|ke|ka)\s+(?:news|khabar|weather|mausam|score|price|rate|gold|match|update|latest))\b|ताज़ा|ताजा|खबर|न्यूज़|न्यूज|कीमत|भाव|ट्रेंडिंग|क्या\s+चल\s+रहा|स्कोर|मौसम/iu

const TRADER_PATTERN =
  /\b(?:trading(?:\s+(?:strategy|plan|setup))?|chart\s+analysis|technical\s+analysis|fundamental\s+analysis|rsi|macd|moving\s+average|candlestick|support\s+and\s+resistance|stop\s*loss|risk[\s/]*reward|portfolio|swing\s+trade|intraday|options\s+chain|futures|breakout|bearish|bullish|nifty(?:\s*(?:50|analysis))?|bank\s*nifty|sensex|bitcoin|btc|eth|ethereum|crypto(?:currency)?|market\s+(?:kaisa|analysis|trend|trends|outlook|update)|price\s+trends?|share\s+(?:market|price|prices|bazaar|bazar|trading|analysis|chart|trend|trends|buy|sell|hold|target|portfolio|investment|kaisa)|(?:stocks?|shares?)\s+(?:analysis|market|price|prices|trend|trends|pick|picks|buy|sell|hold|to\s+buy|kaisa)|(?:buy|sell|hold|analy[sz]e)\s+[a-z0-9.&-]+\s+(?:share|stock)|(?:reliance|tcs|infosys|infy|hdfc|icici|sbi|tata|adani|zomato|wipro|nvda|nvidia|aapl|apple|tsla|tesla)\s+(?:share|stock|price|trend)|invest(?:ment|ing)\s+strategy|dividend|p\/e\s+ratio)\b|ट्रेडिंग|पोर्टफोलियो|चार्ट|निफ्टी|सेंसेक्स|बिटकॉइन|क्रिप्टो|शेयर\s*(?:मार्केट|बाज़ार|बाजार|प्राइस)?|मार्केट\s*कैसा/iu

const ARCHITECT_PATTERN =
  /\b(?:architect(?:ure)?|system\s+design|blueprint|roadmap|project\s+plan|database\s+schema|schema\s+design|tech\s+stack|folder\s+structure|scaling\s+plan|sprint\s+plan|milestone|design\s+doc|high[\s-]level\s+design|goal\s+breakdown|break\s+down\s+(?:this|my|the)?\s*(?:goal|project|plan|task)|step[\s-]by[\s-]step\s+(?:plan|roadmap|breakdown|guide)|plan\s+(?:out|my|this|the|a)\s+(?:app|project|system|feature|goal|launch))\b|आर्किटेक्चर|रोडमैप|ब्लूप्रिंट|प्लान\s+बनाओ/iu

const BUILDER_PATTERN =
  /\b(?:debug|error|exception|traceback|stack\s*trace|bug|fix\s+(?:this|the|my)?\s*code|compile|syntax|refactor|implement|write\s+(?:a\s+)?(?:function|component|script|api|code|test|sql|query)|build\s+(?:a\s+)?(?:component|feature|endpoint|app|page|hook|script)|create\s+(?:a\s+)?(?:function|component|script|api|hook)|algorithm|complexity|big\s*o|react|typescript|javascript|python|rust|golang|java|c\+\+|sql|database|supabase|api|rest|graphql|docker|git|vercel|code\s+(?:batao|likho|explain)|kaise\s+(?:kaam|hota|kare|banta)|kya\s+hota\s+hai|samjhao|explain|difference\s+between|compare|vs\b|how\s+(?:does|do|to|can)|why\s+(?:does|is|did|are)|llm|transformer|neural|quantum|physics|math)\b|समझाओ|कैसे\s+काम|कोड|बग|एरर/iu

const MARKETER_PATTERN =
  /\b(?:marketing(?:\s+strategy)?|campaigns?|instagram\s+captions?|insta\s+captions?|reel\s+hooks?|social\s+media\s+(?:caption|captions|strategy|calendar)|posting\s+calendar|content\s+calendar|ad\s+copy|ad\s+hooks?|ads?\s+strategy|funnel|landing\s+page\s+copy|seo\s+(?:strategy|plan|audit)|growth\s+(?:hack|plan|strategy)|brand\s+positioning|target\s+audience|gtm|go[\s-]to[\s-]market|newsletter\s+strategy|conversion\s+rate|influencer\s+campaign)\b|मार्केटिंग|कैंपेन|ग्रोथ\s*प्लान|ग्रोथ|कैप्शन|ऐड\s*कॉपी|रील\s*हुक/iu

const MARKETER_OVER_CREATOR_PATTERN =
  /\b(?:instagram\s+captions?|insta\s+captions?|reel\s+hooks?|social\s+media\s+caption|posting\s+calendar|content\s+calendar|ad\s+copy|ad\s+hooks?|marketing\s+(?:strategy|campaign)|growth\s+plan)\b|कैप्शन|ऐड\s*कॉपी|ग्रोथ\s*प्लान|रील\s*हुक/iu

const SALES_PATTERN =
  /\b(?:cold\s+emails?|cold\s+dm|sales\s+pitch(?:es)?|pitch\s+deck|lead\s+list|lead\s+gen(?:eration)?|outreach|prospect(?:ing)?|follow[\s-]up\s+(?:email|message|dm|sequence|script)|objection\s+handl(?:e|ing|er)|pricing\s+proposal|client\s+proposal|client\s+pitch|close\s+(?:the\s+)?deal|discovery\s+call|crm\s+note|b2b\s+sales)\b|सेल्स|पिच|आउटरीच|लीड\s*लिस्ट|लीड्स|फॉलो[\s-]?अप\s*(?:मैसेज|ईमेल)|क्लाइंट\s*पिच/iu

const CRITIC_PATTERN =
  /\b(?:critique|review|(?<!\bseo\s)audit|roast\s+(?:this|my)|find\s+(?:flaws|bugs|issues|gaps)|pros\s+and\s+cons|weaknesses|sanity\s+check|(?<!\b(?:gold|silver|usd|inr|dollar|rupee|petrol|diesel|fuel|interest|exchange|conversion|click|bounce|heart|frame|refresh|tax|inflation|market|flat|hourly|daily|burn|run|success|growth|adoption|churn|open|response|error|bit|sample|shipping|mortgage|birth|death|unemployment)\s)rate(?!\s+(?:limit|limits|limiting|of\s+(?:interest|inflation|return|exchange)|card|per\b))|score|evaluate|feedback|error[\s-]?check(?:ing)?|check\s+(?:my|this)\s+(?:idea|draft|code|essay|plan|prompt|email|script|reply|resume|copy|pitch)|(?:idea|draft|code|essay|plan|prompt|script|reply|resume|copy|pitch)\s+check\s+karo|improve\s+(?:my|this)\s+(?:idea|draft|code|essay|copy|writing|reply|script|resume|pitch)|improve\s+karo|galti(?:ya|yan|yaan)?\s+(?:nikalo|batao|dhundho|check)|kami(?:ya|yan|yaan)?\s+(?:nikalo|batao)|quality\s+check|is\s+there\s+any\s+(?:mistake|bug|issue|error)\s+in)\b|रिव्यू|कमियाँ|फीडबैक|गलती\s*(?:निकालो|बताओ|चेक)|स्कोर\s*(?:करो|दो)|इम्प्रूव\s*करो/iu

const CRITIC_STRONG_PATTERN =
  /\b(?:critique|review|(?<!\bseo\s)audit|roast\s+(?:this|my)|find\s+(?:flaws|bugs|issues|gaps)|pros\s+and\s+cons|weaknesses|sanity\s+check|(?<!\b(?:gold|silver|usd|inr|dollar|rupee|petrol|diesel|fuel|interest|exchange|conversion|click|bounce|heart|frame|refresh|tax|inflation|market|flat|hourly|daily|burn|run|success|growth|adoption|churn|open|response|error|bit|sample|shipping|mortgage|birth|death|unemployment)\s)rate(?!\s+(?:limit|limits|limiting|of\s+(?:interest|inflation|return|exchange)|card|per\b))|score|evaluate|feedback|check\s+(?:my|this)\s+(?:idea|draft|code|essay|plan|prompt|email|script|reply|resume|copy|pitch)|(?:idea|draft|code|essay|plan|prompt|script|reply|resume|copy|pitch)\s+check\s+karo|galti(?:ya|yan|yaan)?\s+(?:nikalo|batao|dhundho|check)|kami(?:ya|yan|yaan)?\s+(?:nikalo|batao)|quality\s+check)\b|रिव्यू|कमियाँ|फीडबैक|गलती\s*(?:निकालो|बताओ|चेक)|स्कोर\s*(?:करो|दो)/iu

const EVOLVER_PATTERN =
  /\b(?:workflows?|upgrades?|optimi[sz](?:e|ation|ing)|automate|automation(?:\s+(?:ideas?|plan|workflow))?|system\s+(?:ko\s+)?improve|improve\s+(?:this|my|the)?\s*(?:workflow|prompt|process|routine|setup|system)|(?:workflow|system|process|setup|routine)\s+(?:ko\s+)?(?:improve|upgrade|optimi[sz]e|automate)|bottlenecks?|behtar\s+kaise\s+(?:kare|karein|banaye|banayein|banau|ho|hoga)|how\s+(?:can|do)\s+i\s+(?:improve|upgrade|optimi[sz]e|automate)|how\s+to\s+(?:improve|upgrade|optimi[sz]e|automate)\s+(?:this|my|the)?\s*(?:workflow|system|process|setup)|make\s+(?:this|it)\s+(?:faster|better|smarter)|iterate\s+on|level\s+up)\b|ऑटोमेट|अपग्रेड|वर्कफ़्लो|वर्कफ्लो|बेहतर\s*(?:बनाओ|कैसे\s*करे|कैसे\s*बनाएं)/iu

const EXPLICIT_WEB_SEARCH_PATTERN =
  /\b(?:web\s+search|google\s+(?:pe|par|me|mein|search|karo)|search\s+(?:the\s+web|online|karo|kar\s*do|for)|latest\s+(?:news|headlines?|updates?)|breaking\s+news|today(?:'s)?\s+news|aaj\s+(?:ki|ke)\s+(?:news|khabar)|live\s+(?:score|match|news|update)|match\s+score|cricket\s+score|football\s+score|ipl\s+score)\b|ताज़ा\s*खबर|ताजा\s*खबर|लाइव\s*स्कोर|सर्च\s*करो/iu

const EXPLICIT_CREATOR_MEDIA_PATTERN =
  /\b(?:youtube|yt|you\s+tube|video|videos|shorts?|reels?|tiktok|instagram|channel|thumbnail|thumb\s*nail|hashtags?|captions?|vlogs?|storyboard|outro|intro\s+likho)\b|यूट्यूब|वीडियो|शॉर्ट|रील|थंबनेल|टैग|डिस्क्रिप्शन|आइडिया/iu

const CODING_CONTEXT_PATTERN =
  /\b(?:typescript|javascript|react|vue|svelte|angular|next\.?js|node\.?js|python|bash|shell|powershell|sql|golang|rust|java|c\+\+|css|html|debounce|throttle|use[A-Z]\w*|custom\s+hook|automation\s+script|cron|cli|api|endpoint|regex|git|docker|vercel|supabase|function|component|class|module|unit\s+test|debug|bug|error|traceback)\b/iu

/**
 * Classifies every user request into Master ULTRON (GENERAL) or one of the 12 blueprint agents.
 * Strictly preserves Phase 2 CREATOR, Phase 3 RESEARCHER, and OPERATOR routing priorities.
 */
export function classifyAgentRole(rawInput: string, hasLocalOperatorMatch = false): AgentRole {
  const text = stripSurroundingQuotes(rawInput)
  if (!text) return 'GENERAL'

  const hasMediaCreatorContext = EXPLICIT_CREATOR_MEDIA_PATTERN.test(text)
  const isCodingHookOrScript = !hasMediaCreatorContext && CODING_CONTEXT_PATTERN.test(text)
  const isPureCritiqueRequest =
    CRITIC_STRONG_PATTERN.test(text) &&
    !/\b(?:banao|likho|generate|create|write\s+(?:a\s+)?(?:new\s+)?(?:video|short|reel|youtube))\b/iu.test(text)
  const isMarketerSpecific =
    MARKETER_OVER_CREATOR_PATTERN.test(text) &&
    !/\b(?:youtube|yt|you\s+tube)\s+(?:idea|title|script|description|tag|video|short)\b/iu.test(text)

  // 1. CREATOR priority (Phase 2 YouTube Creator Studio) unless explicitly opening/playing YouTube,
  //    or when the prompt is a coding hook/script (BUILDER), pure critique/review (CRITIC),
  //    or marketer caption/reel-hook/campaign prompt (MARKETER).
  if (
    isCreatorContentPrompt(text) &&
    !hasExplicitOpenYouTubeIntent(text) &&
    !isCodingHookOrScript &&
    !isPureCritiqueRequest &&
    !isMarketerSpecific
  ) {
    return 'CREATOR'
  }
  // 2. SALES outreach priority so "write a cold email / sales pitch" isn't hijacked as Gmail check
  if (
    !hasLocalOperatorMatch &&
    SALES_PATTERN.test(text) &&
    !isPureCritiqueRequest &&
    !/\b(?:unread|inbox|check\s+(?:my\s+)?emails?|kal\s+ke|cal\s+ka|aaj\s+ka|open|kholo)\b/iu.test(text)
  ) {
    return 'SALES'
  }
  // 2b. MARKETER priority so "posting calendar / content calendar / growth plan" isn't hijacked as Google Calendar
  if (
    !hasLocalOperatorMatch &&
    isMarketerSpecific &&
    !isPureCritiqueRequest &&
    !/\b(?:google\s+calendar|open|kholo|unread|inbox|gmail|schedule\s+(?:a\s+)?meeting|book\s+(?:a\s+)?meeting|add\s+(?:an?\s+)?event)\b/iu.test(
      text,
    )
  ) {
    return 'MARKETER'
  }
  // 3. MEMORY recall priority so "summarize previous chat / recall pending notes" routes to MEMORY
  if (
    !hasLocalOperatorMatch &&
    MEMORY_QUERY_PATTERN.test(text) &&
    !/\b(?:note\s+likho|add\s+(?:a\s+)?note|delete|remove|clear|mark\s+.*done|open|kholo)\b/iu.test(text)
  ) {
    return 'MEMORY'
  }
  // 4. OPERATOR priority (local site openers, Workspace APIs, timers, notes mutations)
  if (hasLocalOperatorMatch) return 'OPERATOR'
  if (OPERATOR_PATTERN.test(text)) return 'OPERATOR'
  // 5. Blueprint safety queries
  if (GUARDIAN_QUERY_PATTERN.test(text)) return 'GUARDIAN'

  // 6. Batch 1 & Batch 2 specialist agents take priority over RESEARCHER and GENERAL unless the user
  //    explicitly requests web search / latest news / google / live match score.
  const isExplicitWebSearch = EXPLICIT_WEB_SEARCH_PATTERN.test(text)
  if (!isExplicitWebSearch) {
    if (CRITIC_STRONG_PATTERN.test(text)) return 'CRITIC'
    if (EVOLVER_PATTERN.test(text)) return 'EVOLVER'
    if (CRITIC_PATTERN.test(text)) return 'CRITIC'
    if (ARCHITECT_PATTERN.test(text)) return 'ARCHITECT'
    if (isCodingHookOrScript && BUILDER_PATTERN.test(text)) return 'BUILDER'
    if (TRADER_PATTERN.test(text)) return 'TRADER'
    if (MARKETER_PATTERN.test(text)) return 'MARKETER'
    if (BUILDER_PATTERN.test(text)) return 'BUILDER'
  }

  // 7. RESEARCHER priority (Phase 3 live web search & summarization)
  if (RESEARCHER_PATTERN.test(text)) return 'RESEARCHER'
  // 8. Remaining specialist blueprint agents
  if (TRADER_PATTERN.test(text)) return 'TRADER'
  if (MARKETER_PATTERN.test(text)) return 'MARKETER'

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
  provider: VaultProvider | 'gemini' | 'groq'
  fallbackFromGemini?: boolean
  fallbackFromVault?: boolean
  fallbackReason?: string
  usedVaultBrain?: boolean
}

const FAST_GROQ_FAILOVER_ROLES = new Set<AgentRole>([
  'CREATOR',
  'RESEARCHER',
  'GENERAL',
  'ARCHITECT',
  'BUILDER',
  'TRADER',
  'MARKETER',
  'SALES',
  'MEMORY',
  'CRITIC',
  'EVOLVER',
  'GUARDIAN',
])

export const GEMINI_FAST_FAILOVER_TIMEOUT_MS = 15000

const GROQ_FAST_FAILOVER_GEMINI_OPTIONS: GeminiRequestOptions = {
  timeoutMs: GEMINI_FAST_FAILOVER_TIMEOUT_MS,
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
    if (status === 500) return { reason: 'HTTP 500 server error', status }
    if (status === 502) return { reason: 'HTTP 502 bad gateway', status }
    if (status === 503) return { reason: 'HTTP 503 high demand', status }
    if (status === 504) return { reason: 'HTTP 504 gateway timeout', status }
    if (status && status > 0) return { reason: `HTTP ${status}`, status }
    if (/abort|timeout|timed out/i.test(`${err.message} ${err.rawMessage ?? ''}`)) {
      return { reason: 'HTTP 408 timeout', status: 408 }
    }
    if (err.status === 0 || /network|fetch/i.test(`${err.message} ${err.rawMessage ?? ''}`)) {
      return { reason: 'network error', status: 0 }
    }
  } else if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError' || /abort|timeout|timed out/i.test(err.message)) {
      return { reason: 'HTTP 408 timeout', status: 408 }
    }
    if (/network|fetch/i.test(err.message)) {
      return { reason: 'network error', status: 0 }
    }
  }
  return { reason: 'Gemini unavailable' }
}

export function buildCombinedSystemPrompt(
  settings: UltronSettings,
  role: AgentRole,
  extraContext?: string,
  userPrompt?: string,
): string {
  const meta = AGENT_REGISTRY[role] ?? AGENT_REGISTRY.GENERAL
  const skillsContext = buildActiveSkillsContext(settings.agentSkills, role, userPrompt)
  const sections = [
    settings.systemPrompt.trim(),
    LANGUAGE_DIRECTIVES[settings.languageMode],
    TONE_DIRECTIVES[settings.tonePreset],
    meta.directive,
  ]
  if (skillsContext) {
    sections.push(skillsContext)
  }
  if (extraContext?.trim()) {
    sections.push(extraContext.trim())
  }
  return sections.join('\n\n')
}

export interface OrchestratorRequestOptions {
  /** Override per-provider request timeout (ms), e.g., 60_000 for Game Builder code generation. */
  timeoutMs?: number
  /** When true, retry once after 1.5s on HTTP 503 before falling back to the next provider. */
  retry503Once?: boolean
}

const BUILDER_TIMEOUT_MS = 60_000

/**
 * Unified Multi-Engine 12-Agent Request Router:
 * 1. If the active agent role has a BYOK Vault key assigned in Settings → Agent Brains,
 *    route there first using the selected provider & model (Gemini, Groq, OpenRouter,
 *    Anthropic/Claude, DeepSeek, or Custom OpenAI-Compatible endpoint).
 * 2. If unassigned, missing key, or the Vault call returns 408/429/503/error,
 *    automatically fall back to the default Gemini → Groq pipeline so Ultron never stalls.
 */
export async function generateOrchestratedReply(
  userPrompt: string,
  history: ChatMessage[],
  settings: UltronSettings,
  role: AgentRole,
  signal?: AbortSignal,
  onRetry?: GeminiRetryHandler,
  extraContext?: string,
  options?: OrchestratorRequestOptions,
): Promise<OrchestratedReplyResult> {
  const groqKey = resolveGroqApiKey(settings)
  const hasGeminiKey = settings.geminiApiKey.trim().length > 0
  const meta = AGENT_REGISTRY[role] ?? AGENT_REGISTRY.GENERAL
  const effectiveTimeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : role === 'BUILDER'
        ? BUILDER_TIMEOUT_MS
        : undefined
  const effectiveRetry503 = options?.retry503Once ?? role === 'BUILDER'

  const activeSkills = getActiveSkillsForAgent(settings.agentSkills, role, userPrompt)
  const skillsContext = buildActiveSkillsContext(settings.agentSkills, role, userPrompt)
  if (activeSkills.length > 0) {
    console.info(
      `[ULTRON Skills] [${meta.label}] Injected ${activeSkills.length} skill(s): ${activeSkills.map((s) => s.name).join(', ')}`,
    )
  }
  const mergedExtra = [skillsContext, extraContext?.trim()].filter(Boolean).join('\n\n')
  const roleDirective = mergedExtra ? `${meta.directive}\n\n${mergedExtra}` : meta.directive
  const fullSystemForProvider = buildCombinedSystemPrompt(settings, role, extraContext, userPrompt)

  let fallbackFromVault = false
  let vaultFallbackReason: string | undefined

  // Step 1: Check BYOK API Key Vault brain assignment for the active agent role
  const assignment = settings.agentBrains?.[role]
  if (assignment?.vaultEntryId) {
    const vaultEntry = settings.apiKeyVault?.find((e) => e.id === assignment.vaultEntryId)
    if (vaultEntry && vaultEntry.apiKey.trim().length > 0) {
      const targetModel = resolveVaultModel(vaultEntry, assignment.model)
      try {
        console.info(
          `[ULTRON Router] [${meta.label}] → Vault "${vaultEntry.label}" (${vaultEntry.provider} · ${targetModel || 'default'})`,
        )
        const vaultRes = await callVaultProvider(
          vaultEntry,
          assignment.model,
          userPrompt,
          history,
          fullSystemForProvider,
          role,
          signal,
          effectiveTimeoutMs || effectiveRetry503
            ? { timeoutMs: effectiveTimeoutMs, retry503Once: effectiveRetry503 }
            : undefined,
        )
        return {
          rawText: vaultRes.rawText,
          modelUsed: vaultRes.modelUsed,
          agentRole: role,
          provider: vaultRes.provider,
          usedVaultBrain: true,
        }
      } catch (vaultErr) {
        if (signal?.aborted) throw vaultErr
        const status = vaultErr instanceof VaultProviderError ? vaultErr.status : undefined
        const errMsg = vaultErr instanceof Error ? vaultErr.message : 'Vault provider error'
        fallbackFromVault = true
        vaultFallbackReason = status && status > 0 ? `HTTP ${status} (${vaultEntry.label})` : `${vaultEntry.label} unavailable`
        console.warn(
          `[ULTRON Router] Vault "${vaultEntry.label}" failed for [${role}] (${errMsg}) — falling back to default Gemini → Groq.`,
        )
        onRetry?.({
          attempt: 1,
          maxRetries: 1,
          delayMs: 0,
          reason: `${vaultFallbackReason} · Falling back to default Gemini → Groq`,
          status,
        })
      }
    } else {
      console.warn(`[ULTRON Router] Assigned Vault entry missing or empty for [${role}] — using default Gemini → Groq.`)
    }
  }

  // Step 2: Default pipeline (GENERAL fast Groq lane if configured, else Gemini → Groq failover)
  let groqAttempted = false
  const groqOptions =
    effectiveTimeoutMs || effectiveRetry503
      ? { timeoutMs: effectiveTimeoutMs, retry503Once: effectiveRetry503 }
      : undefined
  const preferGroqFirst = Boolean(groqKey) && (role === 'GENERAL' || !hasGeminiKey)
  if (preferGroqFirst) {
    groqAttempted = true
    const groqRes = await generateGroqReply(
      userPrompt,
      history,
      fullSystemForProvider,
      groqKey,
      role,
      signal,
      false,
      groqOptions,
    )
    if (groqRes) {
      return {
        ...groqRes,
        agentRole: role,
        provider: 'groq',
        ...(fallbackFromVault ? { fallbackFromVault: true, fallbackReason: vaultFallbackReason } : {}),
      }
    }
    if (!hasGeminiKey) {
      throw new Error('Groq failed and no Gemini API key is configured. Check Settings → API Keys.')
    }
  }

  const useFastGroqFailover = Boolean(groqKey) && !groqAttempted && FAST_GROQ_FAILOVER_ROLES.has(role)
  const geminiOptions: GeminiRequestOptions | undefined =
    effectiveTimeoutMs || effectiveRetry503
      ? {
          ...(useFastGroqFailover ? GROQ_FAST_FAILOVER_GEMINI_OPTIONS : {}),
          ...(effectiveTimeoutMs ? { timeoutMs: effectiveTimeoutMs } : {}),
          ...(effectiveRetry503 ? { retry503Once: true } : {}),
        }
      : useFastGroqFailover
        ? GROQ_FAST_FAILOVER_GEMINI_OPTIONS
        : undefined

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
      ...(fallbackFromVault ? { fallbackFromVault: true, fallbackReason: vaultFallbackReason } : {}),
    }
  } catch (geminiErr) {
    if (signal?.aborted) {
      throw geminiErr
    }
    const { reason, status } = getGeminiFallbackReason(geminiErr)

    if (!groqKey) {
      console.warn(
        `[ULTRON Orchestrator] Gemini failed (${reason}) for [${role}]; Groq fallback skipped (no Groq API key configured).`,
        geminiErr,
      )
      const baseMsg =
        geminiErr instanceof GeminiError
          ? geminiErr.userMessage
          : geminiErr instanceof Error
            ? geminiErr.message
            : `Gemini failed (${reason})`
      throw new GeminiError(
        `${baseMsg} (Groq fallback skipped: add a Groq API key in Settings → API Keys.)`,
        {
          status: status ?? (geminiErr instanceof GeminiError ? geminiErr.status : undefined),
          rawMessage: geminiErr instanceof GeminiError ? geminiErr.rawMessage : reason,
          attempts: geminiErr instanceof GeminiError ? geminiErr.attempts : undefined,
        },
      )
    }

    if (!groqAttempted) {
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
        fullSystemForProvider,
        groqKey,
        role,
        signal,
        true,
        groqOptions,
      )
      if (groqFallback) {
        console.info(
          `[ULTRON Orchestrator] Groq fallback succeeded for [${role}] via ${groqFallback.modelUsed} (after Gemini ${reason}).`,
        )
        return {
          ...groqFallback,
          agentRole: role,
          provider: 'groq',
          fallbackFromGemini: true,
          ...(fallbackFromVault ? { fallbackFromVault: true } : {}),
          fallbackReason: reason,
        }
      }
      console.error(
        `[ULTRON Orchestrator] Both Gemini (${reason}) and Groq fallback (${GROQ_SMART_MODEL}) failed for [${role}].`,
      )
      const baseMsg =
        geminiErr instanceof GeminiError
          ? geminiErr.userMessage
          : geminiErr instanceof Error
            ? geminiErr.message
            : `Gemini failed (${reason})`
      throw new GeminiError(
        `${baseMsg} (Groq fallback via ${GROQ_SMART_MODEL} also failed or timed out.)`,
        {
          status: status ?? (geminiErr instanceof GeminiError ? geminiErr.status : undefined),
          rawMessage: geminiErr instanceof GeminiError ? geminiErr.rawMessage : reason,
          attempts: geminiErr instanceof GeminiError ? geminiErr.attempts : undefined,
        },
      )
    }
    throw geminiErr
  }
}

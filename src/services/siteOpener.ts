import {
  hasExplicitOpenYouTubeIntent,
  isCreatorContentPrompt,
  stripSurroundingQuotes,
} from './actionParser'
import type { BrowserTarget, LanguageMode, UltronAction } from '../types/ultron'

export interface LocalSiteIntent {
  action: Extract<UltronAction, { type: 'open_url' }>
  displayText: string
  spokenText: string
  source: 'direct_domain' | 'shortcut' | 'in_site_search' | 'dynamic_domain' | 'google_search'
}

interface SiteShortcut {
  url: string
  label: string
}

interface SearchPlatform {
  label: string
  aliases: string[]
  buildUrl: (query: string) => string
}

const SITE_SHORTCUTS: Record<string, SiteShortcut> = {
  youtube: { url: 'https://www.youtube.com', label: 'YouTube' },
  yt: { url: 'https://www.youtube.com', label: 'YouTube' },
  'you tube': { url: 'https://www.youtube.com', label: 'YouTube' },
  instagram: { url: 'https://www.instagram.com', label: 'Instagram' },
  insta: { url: 'https://www.instagram.com', label: 'Instagram' },
  ig: { url: 'https://www.instagram.com', label: 'Instagram' },
  gmail: { url: 'https://mail.google.com', label: 'Gmail' },
  'g mail': { url: 'https://mail.google.com', label: 'Gmail' },
  'google mail': { url: 'https://mail.google.com', label: 'Gmail' },
  chatgpt: { url: 'https://chatgpt.com', label: 'ChatGPT' },
  'chat gpt': { url: 'https://chatgpt.com', label: 'ChatGPT' },
  gpt: { url: 'https://chatgpt.com', label: 'ChatGPT' },
  claude: { url: 'https://claude.ai', label: 'Claude' },
  gemini: { url: 'https://gemini.google.com', label: 'Gemini' },
  perplexity: { url: 'https://www.perplexity.ai', label: 'Perplexity' },
  whatsapp: { url: 'https://web.whatsapp.com', label: 'WhatsApp Web' },
  'whatsapp web': { url: 'https://web.whatsapp.com', label: 'WhatsApp Web' },
  'whats app': { url: 'https://web.whatsapp.com', label: 'WhatsApp Web' },
  'whats app web': { url: 'https://web.whatsapp.com', label: 'WhatsApp Web' },
  wa: { url: 'https://web.whatsapp.com', label: 'WhatsApp Web' },
  github: { url: 'https://github.com', label: 'GitHub' },
  'git hub': { url: 'https://github.com', label: 'GitHub' },
  reddit: { url: 'https://www.reddit.com', label: 'Reddit' },
  netflix: { url: 'https://www.netflix.com', label: 'Netflix' },
  spotify: { url: 'https://open.spotify.com', label: 'Spotify' },
  amazon: { url: 'https://www.amazon.in', label: 'Amazon' },
  'amazon india': { url: 'https://www.amazon.in', label: 'Amazon' },
  'amazon in': { url: 'https://www.amazon.in', label: 'Amazon' },
  flipkart: { url: 'https://www.flipkart.com', label: 'Flipkart' },
  'flip kart': { url: 'https://www.flipkart.com', label: 'Flipkart' },
  linkedin: { url: 'https://www.linkedin.com', label: 'LinkedIn' },
  'linked in': { url: 'https://www.linkedin.com', label: 'LinkedIn' },
  x: { url: 'https://x.com', label: 'X' },
  twitter: { url: 'https://x.com', label: 'X (Twitter)' },
  'x twitter': { url: 'https://x.com', label: 'X (Twitter)' },
  'twitter x': { url: 'https://x.com', label: 'X (Twitter)' },
  google: { url: 'https://www.google.com', label: 'Google' },
  'google drive': { url: 'https://drive.google.com', label: 'Google Drive' },
  gdrive: { url: 'https://drive.google.com', label: 'Google Drive' },
  drive: { url: 'https://drive.google.com', label: 'Google Drive' },
  'google docs': { url: 'https://docs.google.com', label: 'Google Docs' },
  gdocs: { url: 'https://docs.google.com', label: 'Google Docs' },
  'google sheets': { url: 'https://sheets.google.com', label: 'Google Sheets' },
  gsheets: { url: 'https://sheets.google.com', label: 'Google Sheets' },
  'google slides': { url: 'https://slides.google.com', label: 'Google Slides' },
  gslides: { url: 'https://slides.google.com', label: 'Google Slides' },
  'google maps': { url: 'https://maps.google.com', label: 'Google Maps' },
  gmaps: { url: 'https://maps.google.com', label: 'Google Maps' },
  maps: { url: 'https://maps.google.com', label: 'Google Maps' },
  'google calendar': { url: 'https://calendar.google.com', label: 'Google Calendar' },
  gcal: { url: 'https://calendar.google.com', label: 'Google Calendar' },
  calendar: { url: 'https://calendar.google.com', label: 'Google Calendar' },
  'google meet': { url: 'https://meet.google.com', label: 'Google Meet' },
  meet: { url: 'https://meet.google.com', label: 'Google Meet' },
  stackoverflow: { url: 'https://stackoverflow.com', label: 'Stack Overflow' },
  'stack overflow': { url: 'https://stackoverflow.com', label: 'Stack Overflow' },
  leetcode: { url: 'https://leetcode.com', label: 'LeetCode' },
  'leet code': { url: 'https://leetcode.com', label: 'LeetCode' },
  wikipedia: { url: 'https://en.wikipedia.org', label: 'Wikipedia' },
  wiki: { url: 'https://en.wikipedia.org', label: 'Wikipedia' },
  hotstar: { url: 'https://www.hotstar.com', label: 'Hotstar' },
  jiohotstar: { url: 'https://www.hotstar.com', label: 'JioHotstar' },
  'prime video': { url: 'https://www.primevideo.com', label: 'Prime Video' },
  'amazon prime': { url: 'https://www.primevideo.com', label: 'Prime Video' },
  telegram: { url: 'https://web.telegram.org', label: 'Telegram Web' },
  'telegram web': { url: 'https://web.telegram.org', label: 'Telegram Web' },
  discord: { url: 'https://discord.com/app', label: 'Discord' },
  notion: { url: 'https://www.notion.so', label: 'Notion' },
  figma: { url: 'https://www.figma.com', label: 'Figma' },
  canva: { url: 'https://www.canva.com', label: 'Canva' },
  vercel: { url: 'https://vercel.com', label: 'Vercel' },
  netlify: { url: 'https://app.netlify.com', label: 'Netlify' },
  facebook: { url: 'https://www.facebook.com', label: 'Facebook' },
  fb: { url: 'https://www.facebook.com', label: 'Facebook' },
  pinterest: { url: 'https://www.pinterest.com', label: 'Pinterest' },
  quora: { url: 'https://www.quora.com', label: 'Quora' },
  swiggy: { url: 'https://www.swiggy.com', label: 'Swiggy' },
  zomato: { url: 'https://www.zomato.com', label: 'Zomato' },
  myntra: { url: 'https://www.myntra.com', label: 'Myntra' },
  meesho: { url: 'https://www.meesho.com', label: 'Meesho' },
  geeksforgeeks: { url: 'https://www.geeksforgeeks.org', label: 'GeeksforGeeks' },
  gfg: { url: 'https://www.geeksforgeeks.org', label: 'GeeksforGeeks' },
  hackerrank: { url: 'https://www.hackerrank.com', label: 'HackerRank' },
  codeforces: { url: 'https://codeforces.com', label: 'Codeforces' },
  codechef: { url: 'https://www.codechef.com', label: 'CodeChef' },
  udemy: { url: 'https://www.udemy.com', label: 'Udemy' },
  coursera: { url: 'https://www.coursera.org', label: 'Coursera' },
  mdn: { url: 'https://developer.mozilla.org', label: 'MDN Web Docs' },
  npm: { url: 'https://www.npmjs.com', label: 'npm' },
  kaggle: { url: 'https://www.kaggle.com', label: 'Kaggle' },
  twitch: { url: 'https://www.twitch.tv', label: 'Twitch' },
  soundcloud: { url: 'https://soundcloud.com', label: 'SoundCloud' },
  irctc: { url: 'https://www.irctc.co.in', label: 'IRCTC' },
  makemytrip: { url: 'https://www.makemytrip.com', label: 'MakeMyTrip' },
  paytm: { url: 'https://paytm.com', label: 'Paytm' },
  blinkit: { url: 'https://blinkit.com', label: 'Blinkit' },
  zepto: { url: 'https://www.zeptonow.com', label: 'Zepto' },
  bookmyshow: { url: 'https://in.bookmyshow.com', label: 'BookMyShow' },
}

const SEARCH_PLATFORMS: SearchPlatform[] = [
  {
    label: 'YouTube',
    aliases: ['youtube', 'yt', 'you tube'],
    buildUrl: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  },
  {
    label: 'Google Maps',
    aliases: ['google maps', 'gmaps', 'maps'],
    buildUrl: (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
  },
  {
    label: 'Google',
    aliases: ['google'],
    buildUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    label: 'Amazon',
    aliases: ['amazon', 'amazon india', 'amazon in'],
    buildUrl: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
  },
  {
    label: 'Flipkart',
    aliases: ['flipkart', 'flip kart'],
    buildUrl: (q) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    label: 'Wikipedia',
    aliases: ['wikipedia', 'wiki'],
    buildUrl: (q) => `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(q)}`,
  },
  {
    label: 'Reddit',
    aliases: ['reddit'],
    buildUrl: (q) => `https://www.reddit.com/search/?q=${encodeURIComponent(q)}`,
  },
  {
    label: 'GitHub',
    aliases: ['github', 'git hub'],
    buildUrl: (q) => `https://github.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    label: 'Spotify',
    aliases: ['spotify'],
    buildUrl: (q) => `https://open.spotify.com/search/${encodeURIComponent(q)}`,
  },
  {
    label: 'Stack Overflow',
    aliases: ['stackoverflow', 'stack overflow'],
    buildUrl: (q) => `https://stackoverflow.com/search?q=${encodeURIComponent(q)}`,
  },
]

const SEARCH_PLATFORM_BY_ALIAS = new Map<string, SearchPlatform>()
for (const platform of SEARCH_PLATFORMS) {
  for (const alias of platform.aliases) {
    SEARCH_PLATFORM_BY_ALIAS.set(alias, platform)
  }
}

const RESERVED_NON_SITE_WORDS = new Set([
  'is',
  'it',
  'this',
  'that',
  'something',
  'anything',
  'kuch',
  'ek',
  'website',
  'site',
  'tab',
  'page',
  'browser',
  'app',
  'window',
  'door',
  'darwaza',
  'camera',
  'mic',
  'microphone',
  'photo',
  'photos',
  'gallery',
  'video',
  'videos',
  'audio',
  'music',
  'song',
  'gaana',
  'movie',
  'film',
  'news',
  'weather',
  'calculator',
  'notepad',
  'file',
  'files',
  'folder',
  'note',
  'notes',
  'todo',
  'task',
  'tasks',
  'timer',
  'pomodoro',
  'alarm',
  'clock',
  'email',
  'emails',
  'inbox',
  'mail',
  'chat',
  'help',
  'menu',
  'home',
  'link',
  'url',
  'search',
  'login',
  'signup',
  'profile',
  'account',
  'setting',
  'settings',
  'drawer',
  'memory',
  'portal',
  'exam',
  'college',
  'school',
  'office',
  'dashboard',
  'project',
  'docs',
  'documentation',
  'tutorial',
  'course',
  'repo',
  'repository',
  'bluetooth',
  'wifi',
])

const AMBIGUOUS_TARGET_TOKENS = new Set([
  'mera',
  'meri',
  'mere',
  'my',
  'our',
  'apna',
  'apni',
  'apne',
  'exam',
  'portal',
  'college',
  'school',
  'office',
  'dashboard',
  'settings',
  'setting',
  'drawer',
  'memory',
  'notes',
  'note',
  'todo',
  'timer',
  'pomodoro',
  'email',
  'emails',
  'unread',
  'inbox',
  'stats',
  'subscriber',
  'subscribers',
  'calendar',
  'event',
  'events',
  'schedule',
  'meeting',
  'docs',
  'documentation',
  'tutorial',
  'repo',
  'repository',
])

const DOMAIN_REGEX =
  /^(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,})(?:[/?#][^\s]*)?$/i

const GOOGLE_SERVICE_PREFIXES = new Set([
  'drive',
  'docs',
  'sheets',
  'slides',
  'maps',
  'calendar',
  'meet',
  'classroom',
  'translate',
  'photos',
  'mail',
  'cloud',
  'pay',
  'play',
  'keep',
  'forms',
  'earth',
])

const BROWSER_DISPLAY_NAMES: Record<BrowserTarget, string> = {
  chrome: 'Chrome',
  edge: 'Edge',
  firefox: 'Firefox',
  brave: 'Brave',
}

const BROWSER_CLAUSE_PATTERNS: Array<{ regex: RegExp; browser: BrowserTarget }> = [
  // Prefix: "edge mein ...", "microsoft edge me ...", "firefox pe ..."
  {
    regex: /^(?:microsoft\s+edge|ms\s+edge|edge)\s+(?:mein|me|me\s+se|pe|par)\s+(.+)$/i,
    browser: 'edge',
  },
  {
    regex: /^(?:mozilla\s+firefox|firefox|mozilla)\s+(?:mein|me|pe|par)\s+(.+)$/i,
    browser: 'firefox',
  },
  {
    regex: /^(?:brave(?:\s+browser)?)\s+(?:mein|me|pe|par)\s+(.+)$/i,
    browser: 'brave',
  },
  {
    regex: /^(?:google\s+chrome|chrome)\s+(?:mein|me|pe|par)\s+(.+)$/i,
    browser: 'chrome',
  },
  // Suffix or mid-phrase: "... in edge", "... edge mein", "... edge mein kholo", "... using brave"
  {
    regex: /^(.+?)\s+(?:in|on|using|via|with)\s+(?:microsoft\s+edge|ms\s+edge|edge)(\s+(?:kholo|khol\s+do|open\s+karo|chalao|browser))?$/i,
    browser: 'edge',
  },
  {
    regex: /^(.+?)\s+(?:microsoft\s+edge|ms\s+edge|edge)\s+(?:mein|me|pe|par)(\s+(?:kholo|khol\s+do|open\s+karo|chalao|browser))?$/i,
    browser: 'edge',
  },
  {
    regex: /^(.+?)\s+(?:in|on|using|via|with)\s+(?:mozilla\s+firefox|firefox|mozilla)(\s+(?:kholo|khol\s+do|open\s+karo|chalao|browser))?$/i,
    browser: 'firefox',
  },
  {
    regex: /^(.+?)\s+(?:mozilla\s+firefox|firefox|mozilla)\s+(?:mein|me|pe|par)(\s+(?:kholo|khol\s+do|open\s+karo|chalao|browser))?$/i,
    browser: 'firefox',
  },
  {
    regex: /^(.+?)\s+(?:in|on|using|via|with)\s+(?:brave(?:\s+browser)?)(\s+(?:kholo|khol\s+do|open\s+karo|chalao|browser))?$/i,
    browser: 'brave',
  },
  {
    regex: /^(.+?)\s+(?:brave(?:\s+browser)?)\s+(?:mein|me|pe|par)(\s+(?:kholo|khol\s+do|open\s+karo|chalao|browser))?$/i,
    browser: 'brave',
  },
  {
    regex: /^(.+?)\s+(?:in|on|using|via|with)\s+(?:google\s+chrome|chrome)(\s+(?:kholo|khol\s+do|open\s+karo|chalao|browser))?$/i,
    browser: 'chrome',
  },
  {
    regex: /^(.+?)\s+(?:google\s+chrome|chrome)\s+(?:mein|me|pe|par)(\s+(?:kholo|khol\s+do|open\s+karo|chalao|browser))?$/i,
    browser: 'chrome',
  },
]

export function extractBrowserOverride(prompt: string): {
  cleanedPrompt: string
  browser?: BrowserTarget
} {
  const trimmed = prompt.trim()
  for (const { regex, browser } of BROWSER_CLAUSE_PATTERNS) {
    const match = trimmed.match(regex)
    if (match?.[1]) {
      const rest = `${match[1]}${match[2] ?? ''}`.replace(/\s+/g, ' ').trim()
      if (rest) {
        return { cleanedPrompt: rest, browser }
      }
    }
  }
  return { cleanedPrompt: trimmed }
}

function formatOpenCopy(
  label: string,
  lang: LanguageMode,
  isSearch = false,
  browser?: BrowserTarget,
): { displayText: string; spokenText: string } {
  const browserLabel = browser ? BROWSER_DISPLAY_NAMES[browser] : ''
  if (lang === 'hindi') {
    const suffix = browserLabel ? ` (${browserLabel} में)` : ''
    const text = isSearch
      ? `${label}${suffix} खोल रहा हूँ।`
      : `${label}${suffix} खोल दिया है।`
    return { displayText: text, spokenText: text }
  }
  if (lang === 'hinglish') {
    const suffix = browserLabel ? ` ${browserLabel} में` : ''
    const text = isSearch
      ? `${label}${suffix} search open कर दिया है।`
      : `${label}${suffix} open कर दिया है।`
    return { displayText: text, spokenText: text }
  }
  const suffix = browserLabel ? ` in ${browserLabel}` : ''
  const text = `Opening ${label}${suffix}.`
  return { displayText: text, spokenText: text }
}

function normalizePrompt(raw: string): string {
  const withoutQuotes = stripSurroundingQuotes(raw)
  const stripped = withoutQuotes
    .replace(/[?.!।,]+$/g, '')
    .trim()
  return stripSurroundingQuotes(stripped)
    .replace(/\s+/g, ' ')
    .replace(/^(?:hey\s+ultron|ultron|please|pls|can\s+you|could\s+you|zara|bhai|yaar|bro)\s+/i, '')
    .replace(/\s+(?:please|pls|for\s+me|jaldi|now)$/i, '')
    .replace(/[?.!।,]+$/g, '')
    .trim()
}

function normalizeSiteKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanOpenTarget(raw: string): string {
  const cleaned = stripSurroundingQuotes(raw)
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+(?:website|site|web\s*app|app|page|tab|in\s+(?:a\s+)?new\s+tab|in\s+browser|new\s+tab|browser\s+me|browser\s+mein)$/i, '')
  return stripSurroundingQuotes(cleaned)
}

function capitalizeLabel(word: string): string {
  if (!word) return 'Link'
  return word.charAt(0).toUpperCase() + word.slice(1)
}

function hasMultiTaskConnector(prompt: string): boolean {
  return /\s+(?:aur|and|then|phir|also|plus)\s+/i.test(prompt)
}

const EXPLICIT_OPEN_SITE_REGEX =
  /\b(?:open|kholo|khol\s*do|kholna|open\s*karo|open\s*kar\s*do|launch\s*karo|visit|go\s+to|goto|navigate\s+to|browser\s+me|browser\s+mein|new\s+tab)\b|^\s*(?:(?:hey\s+ultron|ultron|please|pls|bhai|zara)\s+)?launch\b|खोलो|खोल/iu

export function hasExplicitOpenSiteCommand(prompt: string): boolean {
  return EXPLICIT_OPEN_SITE_REGEX.test(stripSurroundingQuotes(prompt))
}

function shouldDeferToApiOrAi(prompt: string): boolean {
  const lower = prompt.toLowerCase()
  const explicitOpen = hasExplicitOpenSiteCommand(prompt)
  // Never hijack content-creation prompts (ideas, scripts, titles, descriptions, etc.)
  if (isCreatorContentPrompt(prompt) && !hasExplicitOpenYouTubeIntent(prompt)) {
    return true
  }
  // Route news, trending, live-info, and bare "search karo" / "search ..." queries to RESEARCHER
  // unless the user explicitly says "open", "kholo", or "Google pe kholo".
  if (
    !explicitOpen &&
    /\b(?:latest|news|headlines?|trending|kya\s+chal\s+raha|search\s+karo|search\s+kar\s*do|aaj\s+(?:ke|ki|ka))\b|ताज़ा|ताजा|खबर|न्यूज़|न्यूज|ट्रेंडिंग/iu.test(
      lower,
    )
  ) {
    return true
  }
  // Never hijack explicit Workspace API, Notes, or Timer requests
  if (
    /\b(?:timer|pomodoro|countdown|alarm)\b/.test(lower) ||
    /\b(?:channel\s+stats|subscribers?|views?\s+count)\b/.test(lower) ||
    /\b(?:unread|latest\s+emails?|inbox|check\s+(?:my\s+)?emails?|kisne\s+bheja)\b/.test(lower) ||
    (/\b(?:emails?|mails?|gmail|inbox)\b|ईमेल|मेल/iu.test(lower) &&
      /\b(?:padh\w*|parh\w*|read|batao|bata|check|dikhao|dikha|show|list|summarize|summary|kal|cal|aaj|yesterday|today|unread|latest|recent|last|from)\b|पढ़|बताओ|दिखाओ|चेक|कल|आज/iu.test(
        lower,
      )) ||
    /\b(?:note\s+likho|add\s+(?:a\s+)?note|pending\s+notes|mark\s+.*done|clear\s+(?:all\s+)?notes|delete\s+(?:first|last|\d+)|todo\s+list)\b/.test(
      lower,
    ) ||
    /\b(?:calendar\s+event|schedule\s+(?:a\s+)?meeting|aaj\s+(?:kya|ke)\s+events?|upcoming\s+events?)\b/.test(
      lower,
    )
  ) {
    return true
  }
  return false
}

function buildSearchIntent(
  platform: SearchPlatform,
  rawQuery: string,
  lang: LanguageMode,
): LocalSiteIntent | null {
  const query = stripSurroundingQuotes(rawQuery)
    .replace(/\s+(?:karo|kar\s+do|kijiye|please|pls|now|jaldi)$/i, '')
    .trim()
  if (!query || query.length < 1) return null

  const label = `${platform.label}: ${query.slice(0, 34)}`
  const copy = formatOpenCopy(label, lang, true)
  return {
    action: {
      type: 'open_url',
      url: platform.buildUrl(query),
      label,
    },
    displayText: copy.displayText,
    spokenText: copy.spokenText,
    source: 'in_site_search',
  }
}

function tryMatchInSiteSearch(prompt: string, lang: LanguageMode): LocalSiteIntent | null {
  const explicitOpen = hasExplicitOpenSiteCommand(prompt)

  // 1. Hinglish pattern: "<platform> pe/par/me/mein <query> [search karo|dhundho|dhoondo|batao|dikhao|chalao|lagao|play karo|find karo|dekho]"
  const hinglishMatch = prompt.match(
    /^([a-z0-9\s]+?)\s+(?:pe|par|me|mein)\s+(.+?)(?:\s+(?:search\s+karo|search\s+kar\s+do|search|dhundho|dhoondo|dhundo|batao|dikhao|chalao|chala\s+do|lagao|play\s+karo|play\s+kar\s+do|play|find\s+karo|find|dekho|kholo))?$/i,
  )
  if (hinglishMatch) {
    const platformKey = normalizeSiteKey(hinglishMatch[1])
    const platform = SEARCH_PLATFORM_BY_ALIAS.get(platformKey)
    const rawQuery = hinglishMatch[2].trim()
    // For Google, only open a browser tab if the user explicitly says open/kholo/Google pe kholo.
    if (platformKey === 'google' && !explicitOpen) {
      return null
    }
    if (platform && rawQuery && !/^(?:stats|channel\s+stats|subscribers?)$/i.test(rawQuery)) {
      return buildSearchIntent(platform, rawQuery, lang)
    }
  }

  // 2. English pattern: "(search|find|play|look up) <query> (on|in) <platform>"
  const englishOnMatch = prompt.match(
    /^(?:search|find|play|look\s+up|lookup)\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+([a-z0-9\s]+)$/i,
  )
  if (englishOnMatch) {
    const platformKey = normalizeSiteKey(englishOnMatch[2])
    const platform = SEARCH_PLATFORM_BY_ALIAS.get(platformKey)
    if (platformKey === 'google' && !explicitOpen) {
      return null
    }
    if (platform) {
      return buildSearchIntent(platform, englishOnMatch[1], lang)
    }
  }

  // 3. Prefix pattern: "search <platform> for <query>" or "<platform> search <query>"
  const prefixForMatch = prompt.match(/^(?:search|find)\s+([a-z0-9\s]+?)\s+(?:for)\s+(.+)$/i)
  if (prefixForMatch) {
    const platformKey = normalizeSiteKey(prefixForMatch[1])
    const platform = SEARCH_PLATFORM_BY_ALIAS.get(platformKey)
    if (platformKey === 'google' && !explicitOpen) {
      return null
    }
    if (platform) {
      return buildSearchIntent(platform, prefixForMatch[2], lang)
    }
  }

  const platformSearchMatch = prompt.match(
    /^([a-z0-9\s]+?)\s+(?:search|find)\s+(.+)$/i,
  )
  if (platformSearchMatch) {
    const platformKey = normalizeSiteKey(platformSearchMatch[1])
    const platform = SEARCH_PLATFORM_BY_ALIAS.get(platformKey)
    if (platformKey === 'google' && !explicitOpen) {
      return null
    }
    if (platform) {
      return buildSearchIntent(platform, platformSearchMatch[2], lang)
    }
  }

  // 4. Direct "google <query>" — only open a tab when explicitly asked to open/kholo
  const googleDirect = prompt.match(/^google\s+(.+)$/i)
  if (googleDirect && explicitOpen) {
    const rest = googleDirect[1].trim()
    const firstWord = rest.split(/\s+/)[0]?.toLowerCase() ?? ''
    if (
      rest &&
      !GOOGLE_SERVICE_PREFIXES.has(firstWord) &&
      !/^(?:kholo|khol\s*do|open|open\s*karo|chalao|pe|par|account|login)$/i.test(firstWord)
    ) {
      const googlePlatform = SEARCH_PLATFORM_BY_ALIAS.get('google')!
      return buildSearchIntent(googlePlatform, rest, lang)
    }
  }

  // 5. Generic explicit search: only open a Google tab if the user explicitly asks to open/kholo.
  //    Otherwise defer to RESEARCHER (/api/search + grounded summary + Sources chips).
  const genericSearch = prompt.match(/^(?:search\s+(?:for\s+)?|dhundho\s+|dhoondo\s+)(.+)$/i)
  if (genericSearch && explicitOpen) {
    const query = genericSearch[1]
      .replace(/\b(?:open|kholo|khol\s*do|in\s+(?:a\s+)?new\s+tab|in\s+browser)\b/gi, '')
      .trim()
    if (query && !/\b(?:on|in)\b\s+[a-z0-9]+$/i.test(query)) {
      const label = `Google: ${query.slice(0, 34)}`
      const copy = formatOpenCopy(label, lang, true)
      return {
        action: {
          type: 'open_url',
          url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
          label,
        },
        displayText: copy.displayText,
        spokenText: copy.spokenText,
        source: 'google_search',
      }
    }
  }

  return null
}

function extractOpenTarget(prompt: string): string | null {
  const patterns: RegExp[] = [
    /^(.+?)\s+(?:kholo|khol\s+do|kholna)$/i,
    /^(.+?)\s+(?:open\s+karo|open\s+kar\s+do|launch\s+karo)$/i,
    /^(.+?)\s+(?:chalao|chala\s+do)$/i,
    /^(?:open\s+up|open|launch|go\s+to|goto|visit|navigate\s+to|take\s+me\s+to)\s+(.+)$/i,
  ]

  for (const regex of patterns) {
    const match = prompt.match(regex)
    if (match?.[1]) {
      return cleanOpenTarget(match[1])
    }
  }
  return null
}

function tryResolveDirectDomain(target: string): { url: string; label: string } | null {
  const trimmed = target.trim()
  if (!trimmed || /\s/.test(trimmed)) return null
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null
  }
  if (!DOMAIN_REGEX.test(trimmed)) return null

  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    const label = parsed.hostname.replace(/^www\./i, '')
    return { url: parsed.toString(), label }
  } catch {
    return null
  }
}

function attachBrowserOverride(
  intent: LocalSiteIntent,
  browser: BrowserTarget | undefined,
  lang: LanguageMode,
): LocalSiteIntent {
  if (!browser) return intent
  const isSearch = intent.source === 'in_site_search' || intent.source === 'google_search'
  const copy = formatOpenCopy(intent.action.label, lang, isSearch, browser)
  return {
    ...intent,
    action: {
      ...intent.action,
      browser,
    },
    displayText: copy.displayText,
    spokenText: copy.spokenText,
  }
}

/**
 * Fast local intent parser for universal site opening and in-site searches.
 * Returns null for ambiguous, multi-step, or Workspace/Notes/Timer commands so Gemini handles them.
 */
export function matchLocalSiteIntent(
  rawInput: string,
  languageMode: LanguageMode = 'hinglish',
): LocalSiteIntent | null {
  const normalized = normalizePrompt(rawInput)
  if (!normalized || normalized.length > 140) return null
  if (hasMultiTaskConnector(normalized)) return null
  if (shouldDeferToApiOrAi(normalized)) return null

  const { cleanedPrompt, browser } = extractBrowserOverride(normalized)
  const prompt = cleanedPrompt.replace(/\s+browser\b/i, '').trim()
  if (!prompt) return null

  // 1. Check in-site searches first (e.g., "youtube pe Arijit Singh search karo", "amazon pe earbuds dhundho")
  const searchIntent = tryMatchInSiteSearch(prompt, languageMode)
  if (searchIntent) return attachBrowserOverride(searchIntent, browser, languageMode)

  // 2. Match standalone bare domains (e.g., "github.com") or popular site names (e.g., "Instagram", "YouTube")
  //    without requiring "kholo" / "open" verbs, so typed/clicked opens stay synchronous inside user gestures.
  const bareCandidate = cleanOpenTarget(prompt)
  if (bareCandidate) {
    const bareDomain = tryResolveDirectDomain(bareCandidate)
    if (bareDomain) {
      const copy = formatOpenCopy(bareDomain.label, languageMode, false, browser)
      return {
        action: {
          type: 'open_url',
          url: bareDomain.url,
          label: bareDomain.label,
          ...(browser ? { browser } : {}),
        },
        displayText: copy.displayText,
        spokenText: copy.spokenText,
        source: 'direct_domain',
      }
    }

    const bareShortcut = SITE_SHORTCUTS[normalizeSiteKey(bareCandidate)]
    if (bareShortcut) {
      const copy = formatOpenCopy(bareShortcut.label, languageMode, false, browser)
      return {
        action: {
          type: 'open_url',
          url: bareShortcut.url,
          label: bareShortcut.label,
          ...(browser ? { browser } : {}),
        },
        displayText: copy.displayText,
        spokenText: copy.spokenText,
        source: 'shortcut',
      }
    }
  }

  // 3. Extract target from open/kholo/chalao/go to phrases
  const rawTarget = extractOpenTarget(prompt)
  if (!rawTarget) return null

  // 4. Direct domain or URL (e.g., github.com, wikipedia.org, iilm.edu)
  const direct = tryResolveDirectDomain(rawTarget)
  if (direct) {
    const copy = formatOpenCopy(direct.label, languageMode, false, browser)
    return {
      action: {
        type: 'open_url',
        url: direct.url,
        label: direct.label,
        ...(browser ? { browser } : {}),
      },
      displayText: copy.displayText,
      spokenText: copy.spokenText,
      source: 'direct_domain',
    }
  }

  // 5. Known shortcut map (handles multi-word names like "google drive", "whatsapp web", "stack overflow")
  const normalizedKey = normalizeSiteKey(rawTarget)
  const shortcut = SITE_SHORTCUTS[normalizedKey]
  if (shortcut) {
    const copy = formatOpenCopy(shortcut.label, languageMode, false, browser)
    return {
      action: {
        type: 'open_url',
        url: shortcut.url,
        label: shortcut.label,
        ...(browser ? { browser } : {}),
      },
      displayText: copy.displayText,
      spokenText: copy.spokenText,
      source: 'shortcut',
    }
  }

  // 5. Defer ambiguous / personal / multi-word requests to Gemini (e.g. "mera exam portal kholo", "React docs kholo")
  const tokens = normalizedKey.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return null
  if (tokens.some((tok) => AMBIGUOUS_TARGET_TOKENS.has(tok))) return null
  if (tokens.length > 1) return null

  // 6. Dynamic single-word site fallback: construct https://www.<name>.com
  const single = tokens[0]
  if (RESERVED_NON_SITE_WORDS.has(single)) return null
  if (!/^[a-z][a-z0-9-]{1,38}$/.test(single)) return null

  const url = `https://www.${single}.com`
  const label = capitalizeLabel(single)
  const copy = formatOpenCopy(label, languageMode, false, browser)
  return {
    action: { type: 'open_url', url, label, ...(browser ? { browser } : {}) },
    displayText: copy.displayText,
    spokenText: copy.spokenText,
    source: 'dynamic_domain',
  }
}

export type AssistantState = 'IDLE' | 'LISTENING' | 'THINKING' | 'SPEAKING'

export type AgentRole =
  | 'GENERAL'
  | 'ARCHITECT'
  | 'BUILDER'
  | 'RESEARCHER'
  | 'TRADER'
  | 'CREATOR'
  | 'OPERATOR'
  | 'MARKETER'
  | 'SALES'
  | 'MEMORY'
  | 'CRITIC'
  | 'EVOLVER'
  | 'GUARDIAN'

export type VaultProvider =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'anthropic'
  | 'deepseek'
  | 'custom'

export interface ApiKeyVaultEntry {
  id: string
  label: string
  provider: VaultProvider
  apiKey: string
  baseUrl?: string
  defaultModel?: string
}

export interface AgentBrainAssignment {
  vaultEntryId: string
  model?: string
}

export interface AgentSkill {
  id: string
  name: string
  description: string
  content: string
  assignedAgents: AgentRole[]
  enabled: boolean
  intentKeywords?: string[]
}

export type LanguageMode = 'hinglish' | 'english' | 'hindi'

export type TonePreset = 'casual' | 'formal'

export interface UltronSettings {
  geminiApiKey: string
  elevenLabsApiKey: string
  elevenLabsVoiceId: string
  groqApiKey: string
  googleClientId: string
  localBridgeUrl: string
  systemPrompt: string
  languageMode: LanguageMode
  tonePreset: TonePreset
  wakeWordEnabled: boolean
  voiceLockEnabled: boolean
  soundEffectsEnabled: boolean
  apiKeyVault: ApiKeyVaultEntry[]
  agentBrains: Partial<Record<AgentRole, AgentBrainAssignment>>
  agentSkills: AgentSkill[]
}

export interface UltronNote {
  id: string
  text: string
  completed: boolean
  createdAt: number
}

export interface GoogleAuthSession {
  accessToken: string
  expiresAt: number
  email?: string
  name?: string
  picture?: string
  scope?: string
}

export interface GoogleCalendarEventItem {
  id: string
  summary: string
  start: string
  end?: string
  location?: string
  htmlLink?: string
}

export interface YouTubeChannelStats {
  id: string
  title: string
  subscriberCount: string
  viewCount: string
  videoCount: string
  customUrl?: string
  channelUrl: string
  thumbnailUrl?: string
}

export interface YouTubeVideoResult {
  videoId: string
  title: string
  channelTitle: string
  url: string
  publishedAt: string
  thumbnailUrl?: string
}

export interface GmailMessageItem {
  id: string
  threadId?: string
  from: string
  subject: string
  snippet: string
  date: string
  gmailUrl: string
  isUnread: boolean
}

export interface CreatorStoryboardRow {
  time: string
  voiceover: string
  onScreen: string
  caption: string
  brollPrompt: string
}

export interface CreatorDraft {
  title: string
  hook: string
  script: string
  description: string
  tags: string
  thumbnailPrompt: string
  veoPrompts: string[]
  storyboard?: CreatorStoryboardRow[]
  spokenSummary?: string
}

export interface WebSearchSource {
  title: string
  url: string
  snippet: string
  sourceName?: string
}

export interface ArchitectPhase {
  title: string
  steps: string[]
}

export interface ArchitectPlan {
  goalSummary: string
  phases: ArchitectPhase[]
  risks: string[]
  spokenSummary?: string
}

export interface BuilderCodeBlock {
  label?: string
  language: string
  code: string
}

export interface BuilderSolution {
  approach: string
  codeBlocks: BuilderCodeBlock[]
  nextSteps: string
  spokenSummary?: string
}

export interface CriticReview {
  score: string
  verdict: string
  issues: string[]
  fixes: string[]
  improvedVersion?: string
  spokenSummary?: string
}

export interface EvolverProposal {
  title: string
  impact: 'HIGH' | 'MEDIUM' | 'LOW'
  detail: string
}

export interface EvolverUpgrade {
  bottleneck: string
  proposals: EvolverProposal[]
  nextAction: string
  spokenSummary?: string
}

export interface TraderBrief {
  marketSummary: string
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL'
  keyLevels: string[]
  riskNote: string
  disclaimer: string
  spokenSummary?: string
}

export interface MarketerChannelCopy {
  channel: string
  copy: string
}

export interface MarketerCampaign {
  campaignGoal: string
  hook: string
  channelCopies: MarketerChannelCopy[]
  postingSchedule: string
  nextSteps: string
  spokenSummary?: string
}

export interface SalesFollowUp {
  step: string
  timing: string
  message: string
}

export interface SalesOutreach {
  targetAngle: string
  subject: string
  body: string
  followUps: SalesFollowUp[]
  objectionTip: string
  spokenSummary?: string
}

export interface GameBuilderConcept {
  title: string
  genre: string
  coreLoop: string
  mechanics: string[]
  controls: string
  visualTheme: string
}

export interface GameBuilderMetadata {
  title: string
  description: string
  howToPlay: string
  thumbnailPrompt: string
  tags: string[]
}

export interface GameBuilderBundle {
  prompt: string
  crazyGamesSdk: boolean
  concept: GameBuilderConcept
  htmlCode: string
  qaReview: CriticReview | null
  qaRawText?: string
  storeMetadata: GameBuilderMetadata
  modelsUsed: {
    creator?: string
    builder?: string
    critic?: string
    marketer?: string
  }
}

export interface ActionResultData {
  kind:
    | 'calendar_events'
    | 'calendar_created'
    | 'youtube_channel'
    | 'youtube_search'
    | 'gmail_messages'
    | 'notes'
    | 'creator_draft'
    | 'web_sources'
    | 'architect_plan'
    | 'builder_solution'
    | 'critic_review'
    | 'evolver_upgrade'
    | 'trader_brief'
    | 'marketer_campaign'
    | 'sales_outreach'
    | 'game_builder'
  events?: GoogleCalendarEventItem[]
  createdEvent?: GoogleCalendarEventItem
  channel?: YouTubeChannelStats
  videos?: YouTubeVideoResult[]
  emails?: GmailMessageItem[]
  notes?: UltronNote[]
  creatorDraft?: CreatorDraft
  sources?: WebSearchSource[]
  architectPlan?: ArchitectPlan
  builderSolution?: BuilderSolution
  criticReview?: CriticReview
  evolverUpgrade?: EvolverUpgrade
  traderBrief?: TraderBrief
  marketerCampaign?: MarketerCampaign
  salesOutreach?: SalesOutreach
  gameBuilder?: GameBuilderBundle
}

export type BrowserTarget = 'chrome' | 'edge' | 'firefox' | 'brave'

export type UltronAction =
  | {
      type: 'open_url'
      url: string
      label: string
      browser?: BrowserTarget
    }
  | {
      type: 'start_timer'
      minutes: number
      label: string
    }
  | {
      type: 'calendar_list'
      days: number
      todayOnly?: boolean
      query?: string
    }
  | {
      type: 'calendar_create'
      summary: string
      start: string
      durationMinutes: number
      description?: string
      location?: string
    }
  | {
      type: 'youtube_channel_stats'
      query?: string
    }
  | {
      type: 'youtube_search'
      query: string
      maxResults: number
    }
  | {
      type: 'gmail_list'
      unreadOnly: boolean
      maxResults: number
      query?: string
    }
  | {
      type: 'note_add'
      text: string
    }
  | {
      type: 'note_list'
      filter: 'pending' | 'completed' | 'all'
    }
  | {
      type: 'note_complete'
      index?: number
      query?: string
    }
  | {
      type: 'note_delete'
      index?: number
      query?: string
    }
  | {
      type: 'note_clear'
      filter: 'all' | 'completed'
    }

export interface ChatMessage {
  id: string
  role: 'user' | 'model'
  text: string
  timestamp: number
  action?: UltronAction
  resultData?: ActionResultData
  modelUsed?: string
  agentRole?: AgentRole
}

export interface ActiveTimer {
  id: string
  label: string
  totalSeconds: number
  remainingSeconds: number
  paused: boolean
  completed: boolean
  startedAt: number
}

export type ToastKind = 'info' | 'warning' | 'error' | 'success' | 'action'

export interface ToastItem {
  id: string
  kind: ToastKind
  title: string
  message?: string
  actionLabel?: string
  actionUrl?: string
  durationMs?: number
}

export interface AudioMeter {
  getLevel: () => number
  getFrequencyData: (target: Uint8Array<ArrayBuffer>) => void
}

import { CREATOR_STUDIO_DIRECTIVE } from '../services/creatorStudio'
import type { AgentRole, VaultProvider } from '../types/ultron'

export interface AgentBlueprintMeta {
  role: AgentRole
  code: string
  label: string
  domain: string
  badgeClass: string
  directive: string
}

export interface VaultProviderMeta {
  id: VaultProvider
  label: string
  shortLabel: string
  protocol: 'gemini' | 'anthropic' | 'openai-compatible'
  defaultBaseUrl: string
  placeholderKey: string
  defaultModel: string
  modelPlaceholder: string
  requiresBaseUrl?: boolean
}

export const VAULT_PROVIDERS: VaultProviderMeta[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    protocol: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    placeholderKey: 'AIzaSy...',
    defaultModel: 'gemini-2.5-flash',
    modelPlaceholder: 'gemini-2.5-flash',
  },
  {
    id: 'groq',
    label: 'Groq Cloud',
    shortLabel: 'Groq',
    protocol: 'openai-compatible',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    placeholderKey: 'gsk_...',
    defaultModel: 'llama-3.3-70b-versatile',
    modelPlaceholder: 'llama-3.3-70b-versatile',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    protocol: 'openai-compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    placeholderKey: 'sk-or-v1-...',
    defaultModel: 'deepseek/deepseek-r1:free',
    modelPlaceholder: 'deepseek/deepseek-r1:free',
  },
  {
    id: 'anthropic',
    label: 'Anthropic / Claude',
    shortLabel: 'Anthropic',
    protocol: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    placeholderKey: 'sk-ant-...',
    defaultModel: 'claude-sonnet-4-20250514',
    modelPlaceholder: 'claude-sonnet-4-20250514',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    shortLabel: 'DeepSeek',
    protocol: 'openai-compatible',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    placeholderKey: 'sk-...',
    defaultModel: 'deepseek-chat',
    modelPlaceholder: 'deepseek-chat',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    shortLabel: 'Custom',
    protocol: 'openai-compatible',
    defaultBaseUrl: '',
    placeholderKey: 'sk-...',
    defaultModel: '',
    modelPlaceholder: 'provider/model-name',
    requiresBaseUrl: true,
  },
]

export const VAULT_PROVIDER_MAP: Record<VaultProvider, VaultProviderMeta> = Object.fromEntries(
  VAULT_PROVIDERS.map((p) => [p.id, p]),
) as Record<VaultProvider, VaultProviderMeta>

export const AGENT_REGISTRY: Record<AgentRole, AgentBlueprintMeta> = {
  GENERAL: {
    role: 'GENERAL',
    code: '★',
    label: 'ULTRON',
    domain: 'Master Orchestrator',
    badgeClass: 'border-crimson/40 bg-crimson/15 text-rose-200',
    directive:
      'Active agent role: ULTRON (Master) — friendly, sharp conversational assistant for greetings, banter, and quick follow-ups.',
  },
  ARCHITECT: {
    role: 'ARCHITECT',
    code: '01',
    label: 'ARCHITECT',
    domain: 'Planning',
    badgeClass: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200',
    directive:
      'Active agent role: 01 ARCHITECT — systems & project planning specialist. Design clear blueprints, roadmaps, database schemas, and step-by-step execution plans concisely.',
  },
  BUILDER: {
    role: 'BUILDER',
    code: '02',
    label: 'BUILDER',
    domain: 'Coding',
    badgeClass: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200',
    directive:
      'Active agent role: 02 BUILDER — senior engineering specialist. Solve coding, debugging, refactoring, API, and implementation questions with crisp, accurate, production-grade guidance.',
  },
  RESEARCHER: {
    role: 'RESEARCHER',
    code: '03',
    label: 'RESEARCHER',
    domain: 'Live Search & Summarizing',
    badgeClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    directive:
      'Active agent role: 03 RESEARCHER — sharp research & live web summarization specialist. Answer technical, factual, and current-events questions clearly and concisely in Hinglish/English.',
  },
  TRADER: {
    role: 'TRADER',
    code: '04',
    label: 'TRADER',
    domain: 'Market Analysis',
    badgeClass: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
    directive:
      'Active agent role: 04 TRADER — market & financial analysis specialist. Discuss charts, indicators, risk-reward, macro trends, and portfolio discipline clearly (include brief risk awareness without boilerplate lecturing).',
  },
  CREATOR: {
    role: 'CREATOR',
    code: '05',
    label: 'CREATOR',
    domain: 'YouTube & Content',
    badgeClass: 'border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-200',
    directive: CREATOR_STUDIO_DIRECTIVE,
  },
  OPERATOR: {
    role: 'OPERATOR',
    code: '06',
    label: 'OPERATOR',
    domain: 'Actions & Tools',
    badgeClass: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
    directive:
      'Active agent role: 06 OPERATOR — focused on executing browser/site opens, Gmail/inbox checks, Calendar, YouTube stats, timers, and Notes actions crisply and reliably. Keep spoken confirmations short and action-first.',
  },
  MARKETER: {
    role: 'MARKETER',
    code: '07',
    label: 'MARKETER',
    domain: 'Campaigns & Growth',
    badgeClass: 'border-orange-400/40 bg-orange-500/15 text-orange-200',
    directive:
      'Active agent role: 07 MARKETER — growth & campaign strategist. Craft sharp positioning, funnels, ad hooks, SEO ideas, launch checklists, and audience acquisition plans.',
  },
  SALES: {
    role: 'SALES',
    code: '08',
    label: 'SALES',
    domain: 'Outreach & Leads',
    badgeClass: 'border-lime-400/40 bg-lime-500/15 text-lime-200',
    directive:
      'Active agent role: 08 SALES — outreach & closing specialist. Draft crisp cold emails, DMs, pitches, objection handlers, and follow-up sequences focused on conversion.',
  },
  MEMORY: {
    role: 'MEMORY',
    code: '09',
    label: 'MEMORY',
    domain: 'Context & Notes',
    badgeClass: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
    directive:
      'Active agent role: 09 MEMORY — personal knowledge & recall specialist. Organize context, summarize prior turns, and help retrieve or structure Notes accurately.',
  },
  CRITIC: {
    role: 'CRITIC',
    code: '10',
    label: 'CRITIC',
    domain: 'Quality Review',
    badgeClass: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
    directive:
      'Active agent role: 10 CRITIC — rigorous quality & red-team reviewer. Spot flaws, weak assumptions, edge cases, and clarity gaps directly with concrete actionable fixes.',
  },
  EVOLVER: {
    role: 'EVOLVER',
    code: '11',
    label: 'EVOLVER',
    domain: 'Workflow Upgrades',
    badgeClass: 'border-teal-400/40 bg-teal-500/15 text-teal-200',
    directive:
      'Active agent role: 11 EVOLVER — automation & workflow upgrade specialist. Suggest pragmatic ways to streamline prompts, tools, habits, and repetitive tasks for higher leverage.',
  },
  GUARDIAN: {
    role: 'GUARDIAN',
    code: '12',
    label: 'GUARDIAN',
    domain: 'Safety Checks',
    badgeClass: 'border-red-500/45 bg-red-600/20 text-red-200',
    directive:
      'Active agent role: 12 GUARDIAN — security, privacy, and safety specialist. Evaluate risks, permissions, destructive actions, and data protection clearly and concisely.',
  },
}

export const ALL_AGENT_ROLES: AgentRole[] = [
  'GENERAL',
  'ARCHITECT',
  'BUILDER',
  'RESEARCHER',
  'TRADER',
  'CREATOR',
  'OPERATOR',
  'MARKETER',
  'SALES',
  'MEMORY',
  'CRITIC',
  'EVOLVER',
  'GUARDIAN',
]

export const VALID_AGENT_ROLE_SET = new Set<AgentRole>(ALL_AGENT_ROLES)

export function getAgentBadgeClass(role: AgentRole): string {
  return AGENT_REGISTRY[role]?.badgeClass ?? AGENT_REGISTRY.GENERAL.badgeClass
}

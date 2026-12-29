import { VALID_AGENT_ROLE_SET } from '../constants/agents'
import { cloneDefaultAgentSkills } from '../constants/defaultSkills'
import { DEFAULT_SETTINGS, MAX_STORED_MESSAGES, STORAGE_KEYS } from '../constants/defaults'
import type {
  AgentBrainAssignment,
  AgentRole,
  AgentSkill,
  ApiKeyVaultEntry,
  ChatMessage,
  GoogleAuthSession,
  UltronNote,
  UltronSettings,
  VaultProvider,
} from '../types/ultron'

const VALID_VAULT_PROVIDERS = new Set<VaultProvider>([
  'gemini',
  'groq',
  'openrouter',
  'anthropic',
  'deepseek',
  'custom',
])

function sanitizeVaultEntries(raw: unknown): ApiKeyVaultEntry[] {
  if (!Array.isArray(raw)) return []
  const output: ApiKeyVaultEntry[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<ApiKeyVaultEntry>
    if (
      typeof rec.id !== 'string' ||
      !rec.id.trim() ||
      typeof rec.label !== 'string' ||
      !rec.label.trim() ||
      typeof rec.apiKey !== 'string' ||
      typeof rec.provider !== 'string' ||
      !VALID_VAULT_PROVIDERS.has(rec.provider as VaultProvider)
    ) {
      continue
    }
    output.push({
      id: rec.id.trim(),
      label: rec.label.trim().slice(0, 48),
      provider: rec.provider as VaultProvider,
      apiKey: rec.apiKey,
      ...(typeof rec.baseUrl === 'string' && rec.baseUrl.trim()
        ? { baseUrl: rec.baseUrl.trim() }
        : {}),
      ...(typeof rec.defaultModel === 'string' && rec.defaultModel.trim()
        ? { defaultModel: rec.defaultModel.trim().slice(0, 96) }
        : {}),
    })
  }
  return output.slice(0, 40)
}

function sanitizeAgentBrains(raw: unknown): Partial<Record<AgentRole, AgentBrainAssignment>> {
  if (!raw || typeof raw !== 'object') return {}
  const record = raw as Record<string, unknown>
  const output: Partial<Record<AgentRole, AgentBrainAssignment>> = {}
  for (const [roleKey, val] of Object.entries(record)) {
    if (!VALID_AGENT_ROLE_SET.has(roleKey as AgentRole)) continue
    if (!val || typeof val !== 'object') continue
    const assign = val as Partial<AgentBrainAssignment>
    if (typeof assign.vaultEntryId !== 'string' || !assign.vaultEntryId.trim()) continue
    output[roleKey as AgentRole] = {
      vaultEntryId: assign.vaultEntryId.trim(),
      ...(typeof assign.model === 'string' && assign.model.trim()
        ? { model: assign.model.trim().slice(0, 96) }
        : {}),
    }
  }
  return output
}

const SKILLS_SEED_KEY = 'ultron.skillsSeedVersion'
const CURRENT_SKILLS_SEED_VERSION = 'v6'

function sanitizeAgentSkills(raw: unknown): AgentSkill[] {
  // Seed defaults for brand-new or pre-skills localStorage records
  if (raw === undefined || !Array.isArray(raw)) {
    try {
      window.localStorage.setItem(SKILLS_SEED_KEY, CURRENT_SKILLS_SEED_VERSION)
    } catch {
      // Ignore quota/storage errors
    }
    return cloneDefaultAgentSkills()
  }

  const output: AgentSkill[] = []
  const seenIds = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<AgentSkill>
    if (
      typeof rec.id !== 'string' ||
      !rec.id.trim() ||
      typeof rec.name !== 'string' ||
      !rec.name.trim() ||
      typeof rec.content !== 'string'
    ) {
      continue
    }
    const id = rec.id.trim().slice(0, 80)
    if (seenIds.has(id)) continue
    seenIds.add(id)
    const assignedAgents = Array.isArray(rec.assignedAgents)
      ? Array.from(
          new Set(
            rec.assignedAgents.filter(
              (r): r is AgentRole => typeof r === 'string' && VALID_AGENT_ROLE_SET.has(r as AgentRole),
            ),
          ),
        )
      : []
    const intentKeywords = Array.isArray(rec.intentKeywords)
      ? Array.from(
          new Set(
            rec.intentKeywords
              .filter((k): k is string => typeof k === 'string')
              .map((k) => k.trim().toLowerCase().slice(0, 48))
              .filter(Boolean),
          ),
        ).slice(0, 40)
      : undefined
    output.push({
      id,
      name: rec.name.trim().slice(0, 64),
      description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 220) : '',
      content: rec.content.slice(0, 8000),
      assignedAgents,
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
      ...(intentKeywords && intentKeywords.length > 0 ? { intentKeywords } : {}),
    })
    if (output.length >= 40) break
  }

  // One-time migration: append newly introduced built-in skills and ensure webapp-testing maps to CRITIC
  let seedVersion: string | null = null
  try {
    seedVersion = window.localStorage.getItem(SKILLS_SEED_KEY)
  } catch {
    seedVersion = null
  }
  if (seedVersion !== CURRENT_SKILLS_SEED_VERSION) {
    const defaults = cloneDefaultAgentSkills()
    for (const defSkill of defaults) {
      if (!seenIds.has(defSkill.id) && output.length < 40) {
        output.push(defSkill)
        seenIds.add(defSkill.id)
      }
    }
    const defaultWebappTesting = defaults.find((s) => s.id === 'skill-webapp-testing')
    const existingWebappTesting = output.find((s) => s.id === 'skill-webapp-testing')
    if (defaultWebappTesting && existingWebappTesting && !existingWebappTesting.assignedAgents.includes('CRITIC')) {
      existingWebappTesting.assignedAgents = Array.from(
        new Set([...existingWebappTesting.assignedAgents, 'CRITIC']),
      )
      existingWebappTesting.intentKeywords = Array.from(
        new Set([
          ...(existingWebappTesting.intentKeywords ?? []),
          ...(defaultWebappTesting.intentKeywords ?? []),
        ]),
      ).slice(0, 40)
    }
    try {
      window.localStorage.setItem(SKILLS_SEED_KEY, CURRENT_SKILLS_SEED_VERSION)
    } catch {
      // Ignore quota/storage errors
    }
  }

  return output
}

function isValidLanguageMode(value: unknown): value is UltronSettings['languageMode'] {
  return value === 'hinglish' || value === 'english' || value === 'hindi'
}

function isValidTonePreset(value: unknown): value is UltronSettings['tonePreset'] {
  return value === 'casual' || value === 'formal'
}

export function loadSettings(): UltronSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.settings)
    if (!raw) return { ...DEFAULT_SETTINGS, agentSkills: cloneDefaultAgentSkills() }

    const parsed = JSON.parse(raw) as Partial<UltronSettings>
    return {
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '',
      elevenLabsApiKey:
        typeof parsed.elevenLabsApiKey === 'string' ? parsed.elevenLabsApiKey : '',
      elevenLabsVoiceId:
        typeof parsed.elevenLabsVoiceId === 'string' ? parsed.elevenLabsVoiceId : '',
      groqApiKey: typeof parsed.groqApiKey === 'string' ? parsed.groqApiKey : '',
      googleClientId:
        typeof parsed.googleClientId === 'string' ? parsed.googleClientId : '',
      localBridgeUrl:
        typeof parsed.localBridgeUrl === 'string' && /^https?:\/\//i.test(parsed.localBridgeUrl.trim())
          ? parsed.localBridgeUrl.trim().replace(/\/+$/, '')
          : DEFAULT_SETTINGS.localBridgeUrl,
      systemPrompt:
        typeof parsed.systemPrompt === 'string' && parsed.systemPrompt.trim().length > 0
          ? parsed.systemPrompt.replace(
              '- For Hinglish, write natural everyday Indian Hinglish in clean Roman script (e.g., "Done! YouTube pe Arijit Singh search kar diya hai.", "5 minute ka focus timer start ho gaya.").',
              '- For Hinglish and Hindi spoken replies, ALWAYS write Hindi words in Devanagari script (e.g., मैं, कर दिया, हो गया, बताओ, आज) while keeping natural English words and proper nouns in English script (e.g., "fresh start", "boss", "office", "YouTube", "email", "timer", "meeting") so ElevenLabs eleven_multilingual_v2 pronounces every word clearly without an English accent on Hindi words. Example: "Done boss! आज एक fresh start करते हैं। YouTube पर Arijit Singh search कर दिया है।"\n- Never write Hindi words in Roman/Latin script (do NOT write "kar diya", "batao", "aaj", "kya"). Always keep <<ACTION>> JSON keys, values like URLs, and labels in standard English/ASCII.',
            )
          : DEFAULT_SETTINGS.systemPrompt,
      languageMode: isValidLanguageMode(parsed.languageMode)
        ? parsed.languageMode
        : DEFAULT_SETTINGS.languageMode,
      tonePreset: isValidTonePreset(parsed.tonePreset)
        ? parsed.tonePreset
        : DEFAULT_SETTINGS.tonePreset,
      wakeWordEnabled: Boolean(parsed.wakeWordEnabled),
      voiceLockEnabled: Boolean(parsed.voiceLockEnabled),
      soundEffectsEnabled:
        typeof parsed.soundEffectsEnabled === 'boolean'
          ? parsed.soundEffectsEnabled
          : DEFAULT_SETTINGS.soundEffectsEnabled,
      apiKeyVault: sanitizeVaultEntries(parsed.apiKeyVault),
      agentBrains: sanitizeAgentBrains(parsed.agentBrains),
      agentSkills: sanitizeAgentSkills(parsed.agentSkills),
    }
  } catch {
    return { ...DEFAULT_SETTINGS, agentSkills: cloneDefaultAgentSkills() }
  }
}

export function saveSettings(settings: UltronSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings))
  } catch {
    // Storage quota exceeded or disabled — ignore without crashing UI
  }
}

export function loadGoogleSession(): GoogleAuthSession | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.googleAuth)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<GoogleAuthSession>
    if (
      typeof parsed.accessToken !== 'string' ||
      !parsed.accessToken ||
      typeof parsed.expiresAt !== 'number'
    ) {
      return null
    }
    // Discard expired tokens (with 30s safety skew)
    if (Date.now() >= parsed.expiresAt - 30000) {
      window.localStorage.removeItem(STORAGE_KEYS.googleAuth)
      return null
    }
    return {
      accessToken: parsed.accessToken,
      expiresAt: parsed.expiresAt,
      email: typeof parsed.email === 'string' ? parsed.email : undefined,
      name: typeof parsed.name === 'string' ? parsed.name : undefined,
      picture: typeof parsed.picture === 'string' ? parsed.picture : undefined,
      scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
    }
  } catch {
    return null
  }
}

export function saveGoogleSession(session: GoogleAuthSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(STORAGE_KEYS.googleAuth)
      return
    }
    window.localStorage.setItem(STORAGE_KEYS.googleAuth, JSON.stringify(session))
  } catch {
    // Ignore storage errors
  }
}

/**
 * Strict chronological comparator that guarantees a user prompt always appears
 * BEFORE the corresponding assistant reply when timestamps collide (note: 'msg-m'
 * sorts alphabetically before 'msg-u', which previously flipped local replies).
 */
export function compareMessagesChronologically(a: ChatMessage, b: ChatMessage): number {
  if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp
  if (a.role !== b.role) return a.role === 'user' ? -1 : 1
  return a.id.localeCompare(b.id)
}

export function loadMessages(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.messages)
    if (!raw) return []

    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    return parsed
      .filter(
        (item): item is ChatMessage =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          (item.role === 'user' || item.role === 'model') &&
          typeof item.text === 'string' &&
          typeof item.timestamp === 'number',
      )
      .sort(compareMessagesChronologically)
      .slice(-MAX_STORED_MESSAGES)
  } catch {
    return []
  }
}

export function saveMessages(messages: ChatMessage[]): void {
  try {
    const trimmed = messages.slice(-MAX_STORED_MESSAGES)
    window.localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(trimmed))
  } catch {
    // Ignore storage quota errors safely
  }
}

export function clearMessages(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.messages)
  } catch {
    // Ignore storage errors
  }
}

export function loadNotes(): UltronNote[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.notes)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is UltronNote =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.text === 'string' &&
          typeof item.completed === 'boolean' &&
          typeof item.createdAt === 'number',
      )
      .slice(0, 120)
  } catch {
    return []
  }
}

export function saveNotes(notes: UltronNote[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes.slice(0, 120)))
  } catch {
    // Ignore storage errors
  }
}

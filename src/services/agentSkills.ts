import type { AgentRole, AgentSkill } from '../types/ultron'

function matchesIntentKeywords(skill: AgentSkill, userPrompt?: string): boolean {
  const keywords = skill.intentKeywords
  if (!keywords || keywords.length === 0) return true
  if (!userPrompt || !userPrompt.trim()) return true
  const haystack = userPrompt.toLowerCase()
  return keywords.some((kw) => {
    const clean = kw.trim().toLowerCase()
    if (!clean) return false
    return haystack.includes(clean)
  })
}

/**
 * Returns only enabled skills explicitly assigned to the active agent role
 * (and, when `intentKeywords` are configured and `userPrompt` is provided,
 * matching the user's current intent).
 * Disabled skills and skills belonging to other agents are strictly excluded
 * to keep token usage minimal.
 */
export function getActiveSkillsForAgent(
  skills: AgentSkill[] | undefined,
  role: AgentRole,
  userPrompt?: string,
): AgentSkill[] {
  if (!Array.isArray(skills) || skills.length === 0) return []
  return skills.filter(
    (skill) =>
      skill.enabled &&
      skill.content.trim().length > 0 &&
      skill.assignedAgents.includes(role) &&
      matchesIntentKeywords(skill, userPrompt),
  )
}

/**
 * Builds the token-safe prompt context block containing ONLY active skills
 * assigned to `role` and matching the optional `userPrompt` intent.
 * Returns empty string when no skill applies.
 */
export function buildActiveSkillsContext(
  skills: AgentSkill[] | undefined,
  role: AgentRole,
  userPrompt?: string,
): string {
  const active = getActiveSkillsForAgent(skills, role, userPrompt)
  if (active.length === 0) return ''

  const body = active
    .map((skill) => `### Skill: ${skill.name.trim()}\n${skill.content.trim()}`)
    .join('\n\n')

  return `Active Agent Skills for ${role} (apply these guidelines strictly; preserve required response formatting/JSON delimiters):\n\n${body}`
}

/**
 * Lightweight character-based token estimate (~4 chars/token) for UI budgeting.
 */
export function estimateSkillTokens(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return Math.max(1, Math.ceil(trimmed.length / 4))
}

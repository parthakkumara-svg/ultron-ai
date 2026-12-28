import type { AgentRole, AgentSkill } from '../types/ultron'

/**
 * Returns only enabled skills explicitly assigned to the active agent role.
 * Disabled skills and skills belonging to other agents are strictly excluded
 * to keep token usage minimal.
 */
export function getActiveSkillsForAgent(
  skills: AgentSkill[] | undefined,
  role: AgentRole,
): AgentSkill[] {
  if (!Array.isArray(skills) || skills.length === 0) return []
  return skills.filter(
    (skill) =>
      skill.enabled &&
      skill.content.trim().length > 0 &&
      skill.assignedAgents.includes(role),
  )
}

/**
 * Builds the token-safe prompt context block containing ONLY active skills
 * assigned to `role`. Returns empty string when no skill applies.
 */
export function buildActiveSkillsContext(
  skills: AgentSkill[] | undefined,
  role: AgentRole,
): string {
  const active = getActiveSkillsForAgent(skills, role)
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

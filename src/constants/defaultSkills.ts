import type { AgentSkill } from '../types/ultron'

export const DEFAULT_AGENT_SKILLS: AgentSkill[] = [
  {
    id: 'skill-video-creator',
    name: 'video-creator',
    description:
      'Short-video hooks, 2.3 wps pacing, 2–4s cuts, 2–5 word captions, Veo/B-roll prompt order, and storyboard table.',
    assignedAgents: ['CREATOR'],
    enabled: true,
    content: `# Video Creator Skill (Short-Form & Reels)

## Core Rules
- **Hook First (0–3s):** Open with a concrete pattern interrupt, bold outcome, or visual tension — never "Hey guys" or slow intros.
- **Script Pacing (2.3 wps):** Budget spoken words strictly around **2.3 words per second** (e.g., ~69 words for 30s, ~138 words for 60s) so voiceover lands cleanly without rushing.
- **Cut & Pacing Plan (2–4s):** Change framing, B-roll, zoom, or on-screen text every **2–4 seconds** to retain viewers.
- **Captions (2–5 words):** Write punchy **2–5 word** caption chunks per beat synced to spoken emphasis.
- **Veo / B-Roll Prompt Order:** Specify \`[Subject + Action] → [Environment] → [Camera movement / lens] → [Lighting & mood] → [Style / aspect ratio]\`. Keep each prompt self-contained and concrete.

## Required Shot-by-Shot Table
Include a compact timing breakdown inside the script/notes using this exact column structure:

| Time | Voiceover | On screen | Caption | B-roll / prompt |
| --- | --- | --- | --- | --- |
| 0–3s | Hook line | Pattern-interrupt visual | 2–5 words | Concrete Veo/B-roll prompt |

## Quality Gate
- One clear viewer takeaway per video.
- End with a tight payoff or specific loop/CTA — never pad the ending.`,
  },
  {
    id: 'skill-marketer',
    name: 'marketer',
    description:
      'Outcome-first headlines, 5 hook angles, SEO/AI SEO structure, and strict no-fake-stats rule ([NEED PROOF]).',
    assignedAgents: ['MARKETER'],
    enabled: true,
    content: `# Marketer Skill (Conversion & AI SEO)

## Positioning & Copy Rules
- **Outcome Headline:** Lead with the concrete measurable outcome + audience + timeframe/constraint — never vague taglines.
- **5 Hook Angles:** When drafting hooks or ad tests, cover 5 distinct angles:
  1. Pain / Cost of inaction
  2. Specific Outcome / Transformation
  3. Contrarian / Myth-buster
  4. Curiosity / Mechanism
  5. Proof / Before-After (or clearly marked placeholder)
- **SEO & AI SEO Rules:** Use natural target keywords in headline and opening sentence, answer the core question directly in the first 2 lines for AI/answer-engine extraction, include clear entities and structured scannable sections.
- **No Fake Stats (STRICT):** Never fabricate percentages, revenue numbers, testimonials, user counts, or case studies. Whenever proof is missing, explicitly insert \`[NEED PROOF]\` instead of inventing a figure.

## Quality Gate
- Every CTA must be single, low-friction, and specific.
- Cut hype adjectives ("revolutionary", "game-changing") and replace with concrete mechanisms.`,
  },
  {
    id: 'skill-frontend-builder',
    name: 'frontend-builder',
    description:
      'Decide design tokens before code, 4/8/16/24/48/80 spacing scale, mobile-first 360px, 4.5:1 contrast, no generic AI look.',
    assignedAgents: ['BUILDER'],
    enabled: true,
    content: `# Frontend Builder Skill (Intentional UI Engineering)

## Decide Before Code
Before writing UI components, lock in:
1. Visual direction & mood (authentic to the product domain)
2. Palette (1 primary accent, restrained neutrals, semantic states)
3. Typography pairing & clear hierarchy
4. Core responsive layout skeleton

## Hard Layout & Accessibility Rules
- **Spacing Scale:** Stick strictly to the **4 / 8 / 16 / 24 / 48 / 80** px spacing rhythm for padding, gaps, and section spacing.
- **Mobile-First 360px:** Design and verify cleanly starting at **360px** width with zero horizontal overflow, usable touch targets (40–44px+), and clean progressive scaling upward.
- **Contrast (4.5:1):** Ensure body text and muted labels meet at least **4.5:1** contrast (3:1 for large display text/UI borders).
- **Avoid Generic AI Purple-Blue Look:** Never default to cliché purple/indigo-to-blue gradient SaaS templates, glowing neon blobs everywhere, or cookie-cutter card soup unless explicitly requested.

## Code Hygiene
- Reuse semantic tokens and modular components.
- Handle empty, loading, and error states cleanly.`,
  },
  {
    id: 'skill-plan-before-code',
    name: 'plan-before-code',
    description:
      'Disciplined 7-step engineering workflow: Read → Clarify → Design → Plan → Wait for approval → Build → Verify.',
    assignedAgents: ['ARCHITECT', 'BUILDER'],
    enabled: true,
    content: `# Plan Before Code Skill

Follow this exact 7-step sequence on non-trivial features, refactors, or system changes:

1. **Read** — Inspect existing files, conventions, types, and dependencies before proposing edits. Never guess file paths or APIs.
2. **Clarify** — Surface ambiguities, edge cases, and constraints concisely.
3. **Design** — Pick the simplest modular architecture that preserves existing behavior and avoids bloat.
4. **Plan** — Outline exact files to touch, ordered milestones, key risks, and verification checks.
5. **Wait for approval** — For destructive, breaking, or high-impact architectural changes, pause for confirmation before writing code.
6. **Build** — Implement in clean, minimal, type-safe increments matching repository conventions.
7. **Verify** — Run typecheck, build, lint, and targeted tests; report real results honestly.

Never jump straight into coding without understanding the existing system first.`,
  },
  {
    id: 'skill-critic-guardian',
    name: 'critic-guardian',
    description:
      'Structured idea & code review, static security checklist, Severity table, and never claim "secure" blindly.',
    assignedAgents: ['CRITIC', 'GUARDIAN'],
    enabled: true,
    content: `# Critic & Guardian Skill (Review & Static Security)

## Review Modes
- **Idea Review:** Stress-test problem clarity, distribution, unit economics/feasibility, hidden assumptions, and fastest disproof test.
- **Code Review:** Check correctness, edge cases, race conditions, error handling, state leaks, type safety, and maintainability.

## Static Security Checklist
- Hardcoded secrets, tokens, or API keys in source/logs
- Injection risks (XSS, \`dangerouslySetInnerHTML\`, SQL/command injection, unvalidated URLs)
- Missing auth/authz checks, permissive CORS/RLS, or exposed PII
- Unsafe deserialization, missing input validation/rate limits, or dependency risks
- Destructive actions lacking explicit user confirmation

## Severity Table
Classify findings clearly using this scale:

| Severity | Finding | Risk / Impact | Specific Fix |
| --- | --- | --- | --- |
| Critical / High / Medium / Low | Exact issue or file | Concrete failure mode | Minimal actionable fix |

## Honesty Rule
- **Never say "secure" blindly.** State exactly what was checked, what risks remain out of scope (runtime config, infra, auth providers), and what must be verified next.`,
  },
]

export function cloneDefaultAgentSkills(): AgentSkill[] {
  return DEFAULT_AGENT_SKILLS.map((skill) => ({
    ...skill,
    assignedAgents: [...skill.assignedAgents],
  }))
}

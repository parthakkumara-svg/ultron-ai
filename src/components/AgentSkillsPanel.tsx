import React, { useState } from 'react'
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { AGENT_REGISTRY, ALL_AGENT_ROLES } from '../constants/agents'
import { cloneDefaultAgentSkills } from '../constants/defaultSkills'
import { estimateSkillTokens } from '../services/agentSkills'
import type { AgentRole, AgentSkill, UltronSettings } from '../types/ultron'

interface AgentSkillsPanelProps {
  settings: UltronSettings
  onUpdate: (patch: Partial<UltronSettings>) => void
}

function makeSkillId(): string {
  return `skill-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export const AgentSkillsPanel: React.FC<AgentSkillsPanelProps> = ({ settings, onUpdate }) => {
  const skills = settings.agentSkills ?? []

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [content, setContent] = useState('')
  const [assignedAgents, setAssignedAgents] = useState<AgentRole[]>([])
  const [intentKeywordsInput, setIntentKeywordsInput] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [formError, setFormError] = useState<string | null>(null)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [confirmReset, setConfirmReset] = useState(false)

  const enabledCount = skills.filter((s) => s.enabled).length
  const totalActiveTokens = skills
    .filter((s) => s.enabled)
    .reduce((sum, s) => sum + estimateSkillTokens(s.content), 0)

  const resetForm = () => {
    setFormOpen(false)
    setEditingId(null)
    setName('')
    setDescription('')
    setContent('')
    setAssignedAgents([])
    setIntentKeywordsInput('')
    setEnabled(true)
    setFormError(null)
  }

  const openAddForm = () => {
    resetForm()
    setFormOpen(true)
  }

  const openEditForm = (skill: AgentSkill) => {
    setEditingId(skill.id)
    setName(skill.name)
    setDescription(skill.description)
    setContent(skill.content)
    setAssignedAgents([...skill.assignedAgents])
    setIntentKeywordsInput((skill.intentKeywords ?? []).join(', '))
    setEnabled(skill.enabled)
    setFormError(null)
    setFormOpen(true)
  }

  const toggleAgentSelection = (role: AgentRole) => {
    setAssignedAgents((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    )
  }

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    const cleanDesc = description.trim()
    const cleanContent = content.trim()
    const parsedKeywords = Array.from(
      new Set(
        intentKeywordsInput
          .split(',')
          .map((k) => k.trim().toLowerCase().slice(0, 48))
          .filter(Boolean),
      ),
    ).slice(0, 40)

    if (!cleanName) {
      setFormError('Enter a skill name (e.g., "api-designer").')
      return
    }
    if (!cleanContent) {
      setFormError('Skill markdown content is required.')
      return
    }
    if (assignedAgents.length === 0) {
      setFormError('Assign this skill to at least one agent role.')
      return
    }

    const nextSkill: AgentSkill = {
      id: editingId ?? makeSkillId(),
      name: cleanName.slice(0, 64),
      description: cleanDesc.slice(0, 220),
      content: cleanContent.slice(0, 8000),
      assignedAgents: [...assignedAgents],
      enabled,
      ...(parsedKeywords.length > 0 ? { intentKeywords: parsedKeywords } : {}),
    }

    const nextSkills = editingId
      ? skills.map((item) => (item.id === editingId ? nextSkill : item))
      : [...skills, nextSkill]

    onUpdate({ agentSkills: nextSkills })
    resetForm()
  }

  const handleToggleSkill = (id: string) => {
    const nextSkills = skills.map((skill) =>
      skill.id === id ? { ...skill, enabled: !skill.enabled } : skill,
    )
    onUpdate({ agentSkills: nextSkills })
  }

  const handleDeleteSkill = (id: string) => {
    const nextSkills = skills.filter((skill) => skill.id !== id)
    onUpdate({ agentSkills: nextSkills })
    if (editingId === id) {
      resetForm()
    }
  }

  const handleResetDefaults = () => {
    if (!confirmReset) {
      setConfirmReset(true)
      window.setTimeout(() => setConfirmReset(false), 3500)
      return
    }
    onUpdate({ agentSkills: cloneDefaultAgentSkills() })
    setConfirmReset(false)
    resetForm()
  }

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  return (
    <div className="space-y-5">
      {/* Header summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/45 px-4 py-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-crimson/30 bg-crimson/15 text-crimson-core">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-white/95">
                Token-Safe Skill Library
              </span>
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/12 px-2 py-0.5 font-mono text-[9px] font-semibold text-emerald-200">
                {enabledCount}/{skills.length} ON
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[9px] text-white/55">
                ~{totalActiveTokens} tok library
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-white/48">
              Only enabled skills assigned to the active agent are injected per request — keeping token cost low.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefaults}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              confirmReset
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-100'
                : 'border-white/12 bg-white/[0.04] text-white/65 hover:border-white/28 hover:text-white'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            <span>{confirmReset ? 'Click to Confirm' : 'Reset Defaults'}</span>
          </button>
          <button
            type="button"
            onClick={openAddForm}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-crimson/55 bg-crimson/20 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:border-crimson-bright hover:bg-crimson/35"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Skill</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Skill Form */}
      {formOpen && (
        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-xl border border-crimson/35 bg-[#120405]/95 p-4 shadow-[0_0_24px_rgba(220,20,60,0.08)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <span className="font-mono text-[10px] font-semibold tracking-[0.16em] text-crimson-core uppercase">
              {editingId ? 'Edit Skill' : 'Add Custom Skill'}
            </span>
            <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-white/75">
              <span>Enabled</span>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => setEnabled((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  enabled
                    ? 'border-crimson/70 bg-crimson/65'
                    : 'border-white/15 bg-white/10'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-3.5 w-3.5 translate-y-[2px] rounded-full bg-white shadow transition-transform ${
                    enabled ? 'translate-x-[17px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="skill-name-input"
                className="mb-1 block font-mono text-[9.5px] tracking-[0.12em] text-white/55 uppercase"
              >
                Skill Name
              </label>
              <input
                id="skill-name-input"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  if (formError) setFormError(null)
                }}
                placeholder="e.g. api-security"
                maxLength={64}
                className="w-full rounded-lg border border-white/12 bg-black/55 px-3 py-2 text-xs text-white placeholder-white/30 outline-none transition-colors focus:border-crimson/65"
              />
            </div>

            <div>
              <label
                htmlFor="skill-desc-input"
                className="mb-1 block font-mono text-[9.5px] tracking-[0.12em] text-white/55 uppercase"
              >
                Short Description
              </label>
              <input
                id="skill-desc-input"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="One-line summary shown on the skill card"
                maxLength={220}
                className="w-full rounded-lg border border-white/12 bg-black/55 px-3 py-2 text-xs text-white placeholder-white/30 outline-none transition-colors focus:border-crimson/65"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="font-mono text-[9.5px] tracking-[0.12em] text-white/55 uppercase">
                Assigned Agents ({assignedAgents.length})
              </span>
              {assignedAgents.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAssignedAgents([])}
                  className="cursor-pointer font-mono text-[9px] text-white/45 hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_AGENT_ROLES.map((role) => {
                const meta = AGENT_REGISTRY[role]
                const selected = assignedAgents.includes(role)
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => {
                      toggleAgentSelection(role)
                      if (formError) setFormError(null)
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 font-mono text-[9.5px] font-semibold tracking-[0.06em] transition-all ${
                      selected
                        ? `${meta.badgeClass} ring-1 ring-white/30`
                        : 'border-white/10 bg-white/[0.03] text-white/45 hover:border-white/25 hover:text-white/80'
                    }`}
                  >
                    <span>{meta.code}</span>
                    <span>{meta.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="skill-intent-input"
              className="mb-1 block font-mono text-[9.5px] tracking-[0.12em] text-white/55 uppercase"
            >
              Intent Keywords (Optional, comma-separated)
            </label>
            <input
              id="skill-intent-input"
              type="text"
              value={intentKeywordsInput}
              onChange={(e) => setIntentKeywordsInput(e.target.value)}
              placeholder="Leave blank to always inject for assigned agents (e.g. playwright, e2e, ui test)"
              className="w-full rounded-lg border border-white/12 bg-black/55 px-3 py-2 font-mono text-[11px] text-white placeholder-white/28 outline-none transition-colors focus:border-crimson/65"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="skill-content-textarea"
                className="font-mono text-[9.5px] tracking-[0.12em] text-white/55 uppercase"
              >
                Skill Markdown Instructions
              </label>
              <span className="font-mono text-[9px] text-white/45">
                ~{estimateSkillTokens(content)} tokens
              </span>
            </div>
            <textarea
              id="skill-content-textarea"
              rows={9}
              value={content}
              onChange={(e) => {
                setContent(e.target.value)
                if (formError) setFormError(null)
              }}
              placeholder="# My Skill Rules&#10;- Write crisp, concrete instructions..."
              maxLength={8000}
              className="w-full resize-y rounded-lg border border-white/12 bg-black/55 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-white/92 placeholder-white/28 outline-none transition-colors focus:border-crimson/65"
            />
          </div>

          {formError && (
            <p className="rounded-lg border border-red-500/35 bg-red-500/12 px-3 py-2 text-[11px] text-red-200">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={resetForm}
              className="cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-3 py-1.5 text-[11px] font-medium text-white/70 transition-colors hover:border-white/25 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="cursor-pointer rounded-lg border border-crimson/65 bg-crimson/30 px-3.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-crimson/45"
            >
              {editingId ? 'Save Changes' : 'Save Skill'}
            </button>
          </div>
        </form>
      )}

      {/* Skills Cards */}
      {skills.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-black/35 px-4 py-8 text-center">
          <BookOpen className="mx-auto mb-2 h-6 w-6 text-white/25" />
          <p className="text-xs font-medium text-white/70">No agent skills configured</p>
          <p className="mt-1 text-[11px] text-white/40">
            Add a custom skill or click Reset Defaults to restore the 12 built-in skills.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {skills.map((skill) => {
            const isExpanded = expandedIds.has(skill.id)
            const tokenEst = estimateSkillTokens(skill.content)
            return (
              <div
                key={skill.id}
                className={`rounded-xl border transition-colors ${
                  skill.enabled
                    ? 'border-white/12 bg-black/48 hover:border-white/22'
                    : 'border-white/[0.06] bg-black/28 opacity-65 hover:opacity-90'
                }`}
              >
                <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-white">
                        {skill.name}
                      </span>
                      <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[8.5px] text-white/45">
                        ~{tokenEst} tok
                      </span>
                      {skill.intentKeywords && skill.intentKeywords.length > 0 && (
                        <span
                          title={`Injects when prompt matches: ${skill.intentKeywords.join(', ')}`}
                          className="rounded border border-amber-400/25 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[8.5px] text-amber-200/85"
                        >
                          intent-gated
                        </span>
                      )}
                      {!skill.enabled && (
                        <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[8.5px] text-white/40 uppercase">
                          Disabled
                        </span>
                      )}
                    </div>

                    {skill.description && (
                      <p className="text-[11.5px] leading-relaxed text-white/62">
                        {skill.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {skill.assignedAgents.length > 0 ? (
                        skill.assignedAgents.map((role) => {
                          const meta = AGENT_REGISTRY[role] ?? AGENT_REGISTRY.GENERAL
                          return (
                            <span
                              key={role}
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[8.5px] font-semibold tracking-[0.06em] uppercase ${meta.badgeClass}`}
                            >
                              <span>{meta.code}</span>
                              <span>{meta.label}</span>
                            </span>
                          )
                        })
                      ) : (
                        <span className="font-mono text-[9px] text-amber-300/80">
                          Unassigned (never injected)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Controls */}
                  <div className="flex shrink-0 items-center gap-1.5 self-start sm:pt-0.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={skill.enabled}
                      aria-label={`Toggle ${skill.name} skill`}
                      onClick={() => handleToggleSkill(skill.id)}
                      className={`relative mr-1 inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-colors ${
                        skill.enabled
                          ? 'border-emerald-400/60 bg-emerald-500/55'
                          : 'border-white/15 bg-white/10'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-3.5 w-3.5 translate-y-[2px] rounded-full bg-white shadow transition-transform ${
                          skill.enabled ? 'translate-x-[17px]' : 'translate-x-[2px]'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExpand(skill.id)}
                      aria-label={isExpanded ? `Hide ${skill.name} content` : `Preview ${skill.name} content`}
                      title={isExpanded ? 'Hide markdown' : 'Preview markdown'}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/55 transition-colors hover:border-white/25 hover:text-white"
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditForm(skill)}
                      aria-label={`Edit ${skill.name}`}
                      title="Edit skill"
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/55 transition-colors hover:border-crimson/45 hover:bg-crimson/15 hover:text-white"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSkill(skill.id)}
                      aria-label={`Delete ${skill.name}`}
                      title="Delete skill"
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/55 transition-colors hover:border-red-400/50 hover:bg-red-500/18 hover:text-red-200"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-white/[0.08] bg-black/55 px-3.5 py-2.5">
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-white/75">
                      {skill.content}
                    </pre>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Subtle footer note */}
      <div className="flex items-start gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[10.5px] text-white/45">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/75" />
        <span>
          Stored locally in <code className="font-mono text-white/65">localStorage</code>. All edits apply immediately on the next agent request across Vault, Gemini, and Groq fallback routes.
        </span>
      </div>
    </div>
  )
}

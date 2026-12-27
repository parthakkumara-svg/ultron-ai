import React, { useState } from 'react'
import {
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import {
  AGENT_REGISTRY,
  ALL_AGENT_ROLES,
  VAULT_PROVIDER_MAP,
  VAULT_PROVIDERS,
} from '../constants/agents'
import { maskApiKey } from '../services/providerRouter'
import type {
  AgentRole,
  ApiKeyVaultEntry,
  UltronSettings,
  VaultProvider,
} from '../types/ultron'

interface AgentBrainsSettingsProps {
  settings: UltronSettings
  onUpdate: (patch: Partial<UltronSettings>) => void
}

function makeVaultId(): string {
  return `vk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export const AgentBrainsSettings: React.FC<AgentBrainsSettingsProps> = ({ settings, onUpdate }) => {
  const vault = settings.apiKeyVault ?? []
  const agentBrains = settings.agentBrains ?? {}

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [provider, setProvider] = useState<VaultProvider>('openrouter')
  const [label, setLabel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [defaultModel, setDefaultModel] = useState('')
  const [showFormKey, setShowFormKey] = useState(false)
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set())
  const [formError, setFormError] = useState<string | null>(null)

  const selectedProviderMeta = VAULT_PROVIDER_MAP[provider]
  const assignedCount = Object.values(agentBrains).filter((a) => Boolean(a?.vaultEntryId)).length

  const resetForm = () => {
    setFormOpen(false)
    setEditingId(null)
    setProvider('openrouter')
    setLabel('')
    setApiKey('')
    setBaseUrl('')
    setDefaultModel('')
    setShowFormKey(false)
    setFormError(null)
  }

  const openAddForm = () => {
    resetForm()
    setFormOpen(true)
  }

  const openEditForm = (entry: ApiKeyVaultEntry) => {
    setEditingId(entry.id)
    setProvider(entry.provider)
    setLabel(entry.label)
    setApiKey(entry.apiKey)
    setBaseUrl(entry.baseUrl ?? '')
    setDefaultModel(entry.defaultModel ?? '')
    setShowFormKey(false)
    setFormError(null)
    setFormOpen(true)
  }

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanLabel = label.trim()
    const cleanKey = apiKey.trim()
    const cleanBase = baseUrl.trim()
    const cleanModel = defaultModel.trim()

    if (!cleanLabel) {
      setFormError('Enter a short label (e.g., "Personal OpenRouter").')
      return
    }
    if (!cleanKey) {
      setFormError('API key is required.')
      return
    }
    if (selectedProviderMeta.requiresBaseUrl && !cleanBase) {
      setFormError('Custom OpenAI-compatible provider requires a Base URL.')
      return
    }
    if (cleanBase && !/^https?:\/\//i.test(cleanBase)) {
      setFormError('Base URL must start with http:// or https://.')
      return
    }

    const entry: ApiKeyVaultEntry = {
      id: editingId ?? makeVaultId(),
      label: cleanLabel.slice(0, 48),
      provider,
      apiKey: cleanKey,
      ...(cleanBase ? { baseUrl: cleanBase } : {}),
      ...(cleanModel ? { defaultModel: cleanModel.slice(0, 96) } : {}),
    }

    const nextVault = editingId
      ? vault.map((item) => (item.id === editingId ? entry : item))
      : [...vault, entry]

    onUpdate({ apiKeyVault: nextVault })
    resetForm()
  }

  const handleDeleteEntry = (id: string) => {
    const nextVault = vault.filter((item) => item.id !== id)
    // Clear any agent assignments pointing to the deleted key so they fall back cleanly
    const nextBrains = { ...agentBrains }
    let changed = false
    for (const role of ALL_AGENT_ROLES) {
      if (nextBrains[role]?.vaultEntryId === id) {
        delete nextBrains[role]
        changed = true
      }
    }
    onUpdate({
      apiKeyVault: nextVault,
      ...(changed ? { agentBrains: nextBrains } : {}),
    })
    setRevealedIds((prev) => {
      const copy = new Set(prev)
      copy.delete(id)
      return copy
    })
    if (editingId === id) resetForm()
  }

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const copy = new Set(prev)
      if (copy.has(id)) {
        copy.delete(id)
      } else {
        copy.add(id)
      }
      return copy
    })
  }

  const handleAssignProvider = (role: AgentRole, vaultEntryId: string) => {
    const nextBrains = { ...agentBrains }
    if (!vaultEntryId) {
      delete nextBrains[role]
    } else {
      nextBrains[role] = {
        vaultEntryId,
        ...(nextBrains[role]?.model ? { model: nextBrains[role]?.model } : {}),
      }
    }
    onUpdate({ agentBrains: nextBrains })
  }

  const handleAssignModel = (role: AgentRole, modelValue: string) => {
    const existing = agentBrains[role]
    if (!existing?.vaultEntryId) return
    const nextBrains = { ...agentBrains }
    const trimmed = modelValue.slice(0, 96)
    nextBrains[role] = trimmed
      ? { vaultEntryId: existing.vaultEntryId, model: trimmed }
      : { vaultEntryId: existing.vaultEntryId }
    onUpdate({ agentBrains: nextBrains })
  }

  const handleResetAllBrains = () => {
    onUpdate({ agentBrains: {} })
  }

  return (
    <div className="max-w-3xl space-y-6">
      {/* Section 1: BYOK API Key Vault */}
      <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-crimson-core" />
              <h4 className="text-xs font-semibold tracking-[0.06em] text-white uppercase">
                API Key Vault
              </h4>
              <span className="rounded-full border border-white/12 bg-black/45 px-2 py-0.5 font-mono text-[9px] text-white/55">
                {vault.length} {vault.length === 1 ? 'key' : 'keys'}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-white/45">
              Store multiple named BYOK keys locally for Gemini, Groq, OpenRouter, Anthropic, DeepSeek, or custom OpenAI-compatible endpoints.
            </p>
          </div>

          {!formOpen && (
            <button
              type="button"
              id="vault-add-key-btn"
              onClick={openAddForm}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-crimson/50 bg-crimson/18 px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:border-crimson-bright hover:bg-crimson/30"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Key</span>
            </button>
          )}
        </div>

        {/* Inline Add / Edit Form */}
        {formOpen && (
          <form
            onSubmit={handleSaveEntry}
            className="mt-4 space-y-3 rounded-xl border border-crimson/30 bg-black/45 p-3.5 md:p-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="vault-provider-select"
                  className="block font-mono text-[10px] tracking-[0.08em] text-white/60 uppercase"
                >
                  Provider
                </label>
                <select
                  id="vault-provider-select"
                  value={provider}
                  onChange={(e) => {
                    setProvider(e.target.value as VaultProvider)
                    setFormError(null)
                  }}
                  className="w-full cursor-pointer rounded-lg border border-white/12 bg-[#0d0305] px-3 py-2 text-xs text-white focus:border-crimson/65 focus:outline-none"
                >
                  {VAULT_PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0d0305] text-white">
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="vault-label-input"
                  className="block font-mono text-[10px] tracking-[0.08em] text-white/60 uppercase"
                >
                  Label
                </label>
                <input
                  id="vault-label-input"
                  type="text"
                  value={label}
                  onChange={(e) => {
                    setLabel(e.target.value)
                    setFormError(null)
                  }}
                  placeholder={`e.g. My ${selectedProviderMeta.shortLabel}`}
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-3 py-2 text-xs text-white placeholder:text-white/25 focus:border-crimson/65 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="vault-key-input"
                className="block font-mono text-[10px] tracking-[0.08em] text-white/60 uppercase"
              >
                API Key
              </label>
              <div className="relative">
                <input
                  id="vault-key-input"
                  type={showFormKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value)
                    setFormError(null)
                  }}
                  placeholder={selectedProviderMeta.placeholderKey}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/12 bg-black/60 py-2 pl-3 pr-9 font-mono text-xs text-white placeholder:text-white/25 focus:border-crimson/65 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowFormKey((v) => !v)}
                  aria-label={showFormKey ? 'Hide API key' : 'Show API key'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-white/45 hover:text-white"
                >
                  {showFormKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="vault-baseurl-input"
                  className="block font-mono text-[10px] tracking-[0.08em] text-white/60 uppercase"
                >
                  Base URL {selectedProviderMeta.requiresBaseUrl ? '(Required)' : '(Optional)'}
                </label>
                <input
                  id="vault-baseurl-input"
                  type="url"
                  value={baseUrl}
                  onChange={(e) => {
                    setBaseUrl(e.target.value)
                    setFormError(null)
                  }}
                  placeholder={selectedProviderMeta.defaultBaseUrl || 'https://api.example.com/v1'}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-3 py-2 font-mono text-[11px] text-white placeholder:text-white/25 focus:border-crimson/65 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="vault-model-input"
                  className="block font-mono text-[10px] tracking-[0.08em] text-white/60 uppercase"
                >
                  Default Model (Optional)
                </label>
                <input
                  id="vault-model-input"
                  type="text"
                  value={defaultModel}
                  onChange={(e) => setDefaultModel(e.target.value)}
                  placeholder={selectedProviderMeta.modelPlaceholder || 'model-id'}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-3 py-2 font-mono text-[11px] text-white placeholder:text-white/25 focus:border-crimson/65 focus:outline-none"
                />
              </div>
            </div>

            {formError && (
              <p className="text-[11px] text-rose-300" role="alert">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetForm}
                className="cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-3 py-1.5 text-[11px] text-white/70 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                id="vault-save-key-btn"
                className="cursor-pointer rounded-lg border border-crimson/60 bg-crimson/25 px-3.5 py-1.5 text-[11px] font-medium text-white hover:bg-crimson/40"
              >
                {editingId ? 'Save Changes' : 'Save to Vault'}
              </button>
            </div>
          </form>
        )}

        {/* Saved Vault Entries */}
        {vault.length > 0 ? (
          <div className="mt-4 space-y-2">
            {vault.map((entry) => {
              const pMeta = VAULT_PROVIDER_MAP[entry.provider]
              const revealed = revealedIds.has(entry.id)
              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/8 bg-black/35 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-xs font-semibold text-white/92">
                        {entry.label}
                      </span>
                      <span className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-[1px] font-mono text-[9px] text-white/65 uppercase">
                        {pMeta.shortLabel}
                      </span>
                      {entry.defaultModel && (
                        <span className="truncate font-mono text-[9.5px] text-crimson-core/85">
                          {entry.defaultModel}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-white/42">
                      <span>{revealed ? entry.apiKey : maskApiKey(entry.apiKey)}</span>
                      {entry.baseUrl && (
                        <span className="truncate text-white/30">· {entry.baseUrl}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleReveal(entry.id)}
                      aria-label={revealed ? 'Hide key' : 'Show key'}
                      title={revealed ? 'Hide key' : 'Show key'}
                      className="cursor-pointer rounded-md p-1.5 text-white/45 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(entry)}
                      aria-label={`Edit ${entry.label}`}
                      title="Edit entry"
                      className="cursor-pointer rounded-md p-1.5 text-white/45 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEntry(entry.id)}
                      aria-label={`Delete ${entry.label}`}
                      title="Remove entry"
                      className="cursor-pointer rounded-md p-1.5 text-white/45 transition-colors hover:bg-crimson/20 hover:text-crimson-bright"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          !formOpen && (
            <div className="mt-3 rounded-xl border border-dashed border-white/12 bg-black/25 px-4 py-3 text-[11px] text-white/42">
              No custom Vault keys added yet. All agents currently use your default{' '}
              <span className="font-mono text-white/65">Gemini → Groq</span> pipeline.
            </div>
          )
        )}

        <div className="mt-3 flex items-center gap-2 text-[10.5px] text-white/40">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-crimson-core/80" />
          <span>Keys remain strictly in your browser&apos;s localStorage and are never logged.</span>
        </div>
      </section>

      {/* Section 2: 12-Agent Brain Assignment Table */}
      <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/8">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-crimson-core" />
              <h4 className="text-xs font-semibold tracking-[0.06em] text-white uppercase">
                12-Agent Brain Router
              </h4>
              {assignedCount > 0 && (
                <span className="rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[9px] text-emerald-200">
                  {assignedCount} custom
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-white/45">
              Assign a dedicated Vault key &amp; optional model per agent. Any missing key or HTTP 408/429/503 auto-falls back to <span className="font-mono text-white/65">Gemini → Groq</span>.
            </p>
          </div>

          {assignedCount > 0 && (
            <button
              type="button"
              onClick={handleResetAllBrains}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[10.5px] text-white/65 transition-colors hover:border-crimson/45 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset All</span>
            </button>
          )}
        </div>

        <div className="mt-3 divide-y divide-white/[0.06]">
          {ALL_AGENT_ROLES.map((role) => {
            const meta = AGENT_REGISTRY[role]
            const assign = agentBrains[role]
            const assignedEntry = assign?.vaultEntryId
              ? vault.find((e) => e.id === assign.vaultEntryId)
              : undefined
            const modelPlaceholder = assignedEntry
              ? assignedEntry.defaultModel ||
                VAULT_PROVIDER_MAP[assignedEntry.provider].modelPlaceholder ||
                'Model name'
              : 'Using default'

            return (
              <div
                key={role}
                className="grid grid-cols-1 items-center gap-2.5 py-2.5 md:grid-cols-[minmax(160px,1.1fr)_minmax(180px,1.3fr)_minmax(160px,1.1fr)]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-[1px] font-mono text-[8.5px] font-semibold tracking-[0.1em] uppercase ${meta.badgeClass}`}
                    >
                      <span>{meta.code}</span>
                      <span>{meta.label}</span>
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[10.5px] text-white/42">{meta.domain}</div>
                </div>

                <select
                  aria-label={`Provider for ${meta.label}`}
                  value={assignedEntry ? assignedEntry.id : ''}
                  onChange={(e) => handleAssignProvider(role, e.target.value)}
                  className="w-full cursor-pointer rounded-lg border border-white/12 bg-[#0d0305] px-2.5 py-1.5 text-[11px] text-white transition-colors focus:border-crimson/65 focus:outline-none"
                >
                  <option value="" className="bg-[#0d0305] text-white">
                    Use Default (Gemini → Groq)
                  </option>
                  {vault.map((entry) => (
                    <option key={entry.id} value={entry.id} className="bg-[#0d0305] text-white">
                      {entry.label} · {VAULT_PROVIDER_MAP[entry.provider].shortLabel}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  aria-label={`Model override for ${meta.label}`}
                  value={assignedEntry ? (assign?.model ?? '') : ''}
                  disabled={!assignedEntry}
                  onChange={(e) => handleAssignModel(role, e.target.value)}
                  placeholder={modelPlaceholder}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/12 bg-black/55 px-2.5 py-1.5 font-mono text-[10.5px] text-white placeholder:text-white/25 transition-colors focus:border-crimson/65 focus:outline-none disabled:cursor-not-allowed disabled:opacity-35"
                />
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}

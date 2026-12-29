import React from 'react'
import {
  AlertTriangle,
  BarChart3,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Code2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Mail,
  Megaphone,
  Play,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react'
import {
  formatMarketerCampaignText,
  formatSalesOutreachText,
  formatTraderBriefText,
} from '../services/businessAgents'
import {
  downloadGameHtml,
  extractHtmlGameFromCodeBlocks,
} from '../services/gameBuilder'
import {
  formatArchitectPlanText,
  formatBuilderSolutionText,
  formatCriticReviewText,
  formatEvolverUpgradeText,
} from '../services/specialistAgents'
import { getSourceChipLabel } from '../services/webSearch'
import type {
  ArchitectPlan,
  BuilderSolution,
  CriticReview,
  EvolverUpgrade,
  MarketerCampaign,
  SalesOutreach,
  TraderBrief,
  WebSearchSource,
} from '../types/ultron'

interface CardCopyProps {
  label?: string
  copyKey: string
  value: string
  copiedKey: string | null
  onCopy: (text: string, key: string) => void
  accentHover?: string
}

const MiniCopyBtn: React.FC<CardCopyProps> = ({
  label,
  copyKey,
  value,
  copiedKey,
  onCopy,
  accentHover = 'hover:border-white/30 hover:bg-white/10',
}) => {
  const isCopied = copiedKey === copyKey
  return (
    <button
      type="button"
      onClick={() => onCopy(value, copyKey)}
      aria-label={label ? `Copy ${label}` : 'Copy'}
      title={isCopied ? 'Copied!' : label ? `Copy ${label}` : 'Copy'}
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-white/60 transition-colors hover:text-white ${accentHover}`}
    >
      {isCopied ? (
        <Check className="h-2.5 w-2.5 text-emerald-400" />
      ) : (
        <Copy className="h-2.5 w-2.5" />
      )}
      {label && <span>{isCopied ? 'Copied' : label}</span>}
    </button>
  )
}

/* -------------------------------------------------------------------------- */
/*                    Lightweight Safe Syntax Highlighter                     */
/* -------------------------------------------------------------------------- */

const CODE_TOKEN_REGEX =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:import|export|from|const|let|var|function|return|async|await|try|catch|finally|if|else|switch|case|for|while|break|continue|class|interface|type|extends|implements|new|true|false|null|undefined|def|elif|except|with|as|pass|lambda|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE|JOIN|ORDER|BY)\b|\b\d+(?:\.\d+)?\b)/g

function renderHighlightedCode(code: string, language: string): React.ReactNode {
  const skipHashComment = language === 'css' || language === 'html'
  const parts: React.ReactNode[] = []
  let lastIdx = 0
  let key = 0

  CODE_TOKEN_REGEX.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = CODE_TOKEN_REGEX.exec(code)) !== null) {
    if (match.index > lastIdx) {
      parts.push(code.slice(lastIdx, match.index))
    }
    const token = match[0]
    let className = 'text-cyan-200'
    if (token.startsWith('//') || token.startsWith('/*') || (!skipHashComment && token.startsWith('#'))) {
      className = 'text-white/38 italic'
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
      className = 'text-emerald-300/95'
    } else if (/^\d/.test(token)) {
      className = 'text-amber-300/95'
    } else {
      className = 'text-fuchsia-300/95'
    }
    parts.push(
      <span key={key++} className={className}>
        {token}
      </span>,
    )
    lastIdx = match.index + token.length
  }
  if (lastIdx < code.length) {
    parts.push(code.slice(lastIdx))
  }
  return parts
}

/* -------------------------------------------------------------------------- */
/*                               01 ARCHITECT                                 */
/* -------------------------------------------------------------------------- */

interface ArchitectPlanCardProps {
  plan: ArchitectPlan
  isSavedToNotes: boolean
  onSaveToNotes: (plan: ArchitectPlan) => void
  copiedKey: string | null
  onCopyText: (text: string, key: string) => void
}

export const ArchitectPlanCard: React.FC<ArchitectPlanCardProps> = ({
  plan,
  isSavedToNotes,
  onSaveToNotes,
  copiedKey,
  onCopyText,
}) => {
  const fullText = formatArchitectPlanText(plan)

  return (
    <div className="mt-1 overflow-hidden rounded-xl border border-indigo-400/30 bg-[#070714]/88 shadow-[0_0_24px_rgba(99,102,241,0.09)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-400/20 bg-indigo-500/[0.1] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[0.16em] text-indigo-200 uppercase">
          <Compass className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
          01 Architect · Blueprint Plan
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSaveToNotes(plan)}
            aria-label={isSavedToNotes ? 'Saved to Notes' : 'Save plan to Notes'}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[9px] font-medium transition-colors ${
              isSavedToNotes
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                : 'border-indigo-400/35 bg-indigo-500/15 text-indigo-100 hover:border-indigo-300 hover:bg-indigo-500/28'
            }`}
          >
            {isSavedToNotes ? (
              <BookmarkCheck className="h-2.5 w-2.5" />
            ) : (
              <BookmarkPlus className="h-2.5 w-2.5" />
            )}
            <span>{isSavedToNotes ? 'Saved' : 'Save Plan'}</span>
          </button>
          <MiniCopyBtn
            label="Copy Plan"
            copyKey="plan"
            value={fullText}
            copiedKey={copiedKey}
            onCopy={onCopyText}
            accentHover="hover:border-indigo-400/50 hover:bg-indigo-500/20"
          />
        </div>
      </div>

      <div className="divide-y divide-white/[0.06]">
        <div className="px-3 py-2.5">
          <div className="mb-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-indigo-300/85 uppercase">
            Goal Summary
          </div>
          <p className="text-[12px] leading-relaxed text-indigo-50/95">{plan.goalSummary}</p>
        </div>

        {plan.phases.length > 0 && (
          <div className="px-3 py-2.5">
            <div className="mb-2 font-mono text-[8px] font-semibold tracking-[0.14em] text-white/55 uppercase">
              Phases / Milestones
            </div>
            <ol className="space-y-2">
              {plan.phases.map((phase, idx) => (
                <li
                  key={`${phase.title}-${idx}`}
                  className="rounded-lg border border-indigo-400/15 bg-black/40 px-2.5 py-2"
                >
                  <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white/95">
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-indigo-500/25 font-mono text-[9px] text-indigo-200">
                      {idx + 1}
                    </span>
                    <span>{phase.title}</span>
                  </div>
                  {phase.steps.length > 0 && (
                    <ul className="mt-1.5 space-y-1 pl-5 text-[11px] leading-relaxed text-white/75 list-disc">
                      {phase.steps.map((step, sIdx) => (
                        <li key={sIdx}>{step}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}

        {plan.risks.length > 0 && (
          <div className="px-3 py-2.5">
            <div className="mb-1.5 flex items-center gap-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-amber-300/85 uppercase">
              <AlertTriangle className="h-2.5 w-2.5" />
              Key Risks / Dependencies
            </div>
            <ul className="space-y-1 pl-4 text-[11px] leading-relaxed text-amber-100/85 list-disc">
              {plan.risks.map((risk, idx) => (
                <li key={idx}>{risk}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                02 BUILDER                                  */
/* -------------------------------------------------------------------------- */

interface BuilderSolutionCardProps {
  solution: BuilderSolution
  copiedKey: string | null
  onCopyText: (text: string, key: string) => void
  onPlayGame?: (htmlCode: string, title: string) => void
}

export const BuilderSolutionCard: React.FC<BuilderSolutionCardProps> = ({
  solution,
  copiedKey,
  onCopyText,
  onPlayGame,
}) => {
  const fullText = formatBuilderSolutionText(solution)
  const playableHtml = extractHtmlGameFromCodeBlocks(solution.codeBlocks)
  const gameTitle = solution.approach.split(/[.\n]/)[0]?.trim().slice(0, 48) || 'HTML5 Game'

  return (
    <div className="mt-1 overflow-hidden rounded-xl border border-cyan-400/30 bg-[#050d12]/90 shadow-[0_0_24px_rgba(34,211,238,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-400/20 bg-cyan-500/[0.09] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[0.16em] text-cyan-200 uppercase">
          <Code2 className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
          02 Builder · Implementation
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {playableHtml && onPlayGame && (
            <button
              type="button"
              onClick={() => onPlayGame(playableHtml, gameTitle)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-cyan-300/60 bg-cyan-500/25 px-2 py-0.5 font-mono text-[9px] font-semibold text-cyan-50 transition-colors hover:border-cyan-200 hover:bg-cyan-500/40"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              <span>Play Game</span>
            </button>
          )}
          {playableHtml && (
            <button
              type="button"
              onClick={() => downloadGameHtml(playableHtml, 'index.html')}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-emerald-400/45 bg-emerald-500/18 px-2 py-0.5 font-mono text-[9px] font-semibold text-emerald-100 transition-colors hover:border-emerald-300 hover:bg-emerald-500/32 hover:text-white"
            >
              <Download className="h-2.5 w-2.5" />
              <span>Download index.html</span>
            </button>
          )}
          <MiniCopyBtn
            label="All"
            copyKey="builder-all"
            value={fullText}
            copiedKey={copiedKey}
            onCopy={onCopyText}
            accentHover="hover:border-cyan-400/50 hover:bg-cyan-500/20"
          />
        </div>
      </div>

      <div className="divide-y divide-white/[0.06]">
        <div className="px-3 py-2.5">
          <div className="mb-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-cyan-300/85 uppercase">
            Approach
          </div>
          <p className="whitespace-pre-wrap text-[11.5px] leading-relaxed text-cyan-50/92">
            {solution.approach}
          </p>
        </div>

        {solution.codeBlocks.length > 0 && (
          <div className="space-y-2.5 px-3 py-2.5">
            {solution.codeBlocks.map((block, idx) => (
              <div
                key={`code-${idx}`}
                className="overflow-hidden rounded-lg border border-cyan-400/20 bg-[#03070b]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-white/[0.04] px-2.5 py-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="rounded bg-cyan-500/20 px-1.5 py-[1px] font-mono text-[8.5px] font-semibold text-cyan-200 uppercase">
                      {block.language || 'text'}
                    </span>
                    {block.label && (
                      <span className="truncate font-mono text-[9.5px] text-white/65">
                        {block.label}
                      </span>
                    )}
                  </div>
                  <MiniCopyBtn
                    label="Copy Code"
                    copyKey={`code-${idx}`}
                    value={block.code}
                    copiedKey={copiedKey}
                    onCopy={onCopyText}
                    accentHover="hover:border-cyan-400/50 hover:bg-cyan-500/20"
                  />
                </div>
                <pre className="ultron-scroll max-h-64 overflow-auto p-2.5 font-mono text-[10.5px] leading-relaxed text-white/88">
                  <code>{renderHighlightedCode(block.code, block.language)}</code>
                </pre>
              </div>
            ))}
          </div>
        )}

        {solution.nextSteps && (
          <div className="px-3 py-2.5">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-emerald-300/85 uppercase">
                Run / Next Step
              </span>
              <MiniCopyBtn
                copyKey="next-step"
                value={solution.nextSteps}
                copiedKey={copiedKey}
                onCopy={onCopyText}
                accentHover="hover:border-emerald-400/45 hover:bg-emerald-500/20"
              />
            </div>
            <p className="whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-emerald-100/85">
              {solution.nextSteps}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                 10 CRITIC                                  */
/* -------------------------------------------------------------------------- */

interface CriticReviewCardProps {
  review: CriticReview
  copiedKey: string | null
  onCopyText: (text: string, key: string) => void
}

function getScoreBadgeClass(score: string): string {
  const num = Number.parseFloat(score)
  if (Number.isFinite(num)) {
    if (num >= 8) return 'border-emerald-400/40 bg-emerald-500/18 text-emerald-200'
    if (num >= 5.5) return 'border-amber-400/40 bg-amber-500/18 text-amber-200'
    return 'border-rose-400/45 bg-rose-500/20 text-rose-200'
  }
  return 'border-rose-400/40 bg-rose-500/15 text-rose-200'
}

export const CriticReviewCard: React.FC<CriticReviewCardProps> = ({
  review,
  copiedKey,
  onCopyText,
}) => {
  const fullText = formatCriticReviewText(review)

  return (
    <div className="mt-1 overflow-hidden rounded-xl border border-rose-400/30 bg-[#12060a]/88 shadow-[0_0_24px_rgba(244,63,94,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-400/20 bg-rose-500/[0.09] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[0.16em] text-rose-200 uppercase">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-300" />
          10 Critic · Quality Review
        </span>
        <MiniCopyBtn
          label="All"
          copyKey="critic-all"
          value={fullText}
          copiedKey={copiedKey}
          onCopy={onCopyText}
          accentHover="hover:border-rose-400/50 hover:bg-rose-500/20"
        />
      </div>

      <div className="divide-y divide-white/[0.06]">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          <span
            className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${getScoreBadgeClass(review.score)}`}
          >
            {review.score}
          </span>
          <span className="text-[12px] font-semibold text-white/95">{review.verdict}</span>
        </div>

        {review.issues.length > 0 && (
          <div className="px-3 py-2.5">
            <div className="mb-1.5 font-mono text-[8px] font-semibold tracking-[0.14em] text-rose-300/85 uppercase">
              Issues Found
            </div>
            <ul className="space-y-1 pl-4 text-[11px] leading-relaxed text-rose-100/88 list-disc">
              {review.issues.map((issue, idx) => (
                <li key={idx}>{issue}</li>
              ))}
            </ul>
          </div>
        )}

        {review.fixes.length > 0 && (
          <div className="px-3 py-2.5">
            <div className="mb-1.5 font-mono text-[8px] font-semibold tracking-[0.14em] text-emerald-300/85 uppercase">
              Specific Fixes
            </div>
            <ul className="space-y-1 pl-4 text-[11px] leading-relaxed text-emerald-100/88 list-disc">
              {review.fixes.map((fix, idx) => (
                <li key={idx}>{fix}</li>
              ))}
            </ul>
          </div>
        )}

        {review.improvedVersion && (
          <div className="px-3 py-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-white/60 uppercase">
                Improved Version
              </span>
              <MiniCopyBtn
                label="Copy"
                copyKey="critic-improved"
                value={review.improvedVersion}
                copiedKey={copiedKey}
                onCopy={onCopyText}
                accentHover="hover:border-rose-400/50 hover:bg-rose-500/20"
              />
            </div>
            <pre className="ultron-scroll max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/45 p-2.5 font-mono text-[10.5px] leading-relaxed text-white/88">
              {review.improvedVersion}
            </pre>
          </div>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                11 EVOLVER                                  */
/* -------------------------------------------------------------------------- */

interface EvolverUpgradeCardProps {
  upgrade: EvolverUpgrade
  copiedKey: string | null
  onCopyText: (text: string, key: string) => void
}

const IMPACT_BADGE_CLASS: Record<'HIGH' | 'MEDIUM' | 'LOW', string> = {
  HIGH: 'border-emerald-400/40 bg-emerald-500/18 text-emerald-200',
  MEDIUM: 'border-amber-400/40 bg-amber-500/18 text-amber-200',
  LOW: 'border-white/20 bg-white/10 text-white/70',
}

export const EvolverUpgradeCard: React.FC<EvolverUpgradeCardProps> = ({
  upgrade,
  copiedKey,
  onCopyText,
}) => {
  const fullText = formatEvolverUpgradeText(upgrade)

  return (
    <div className="mt-1 overflow-hidden rounded-xl border border-teal-400/30 bg-[#051110]/88 shadow-[0_0_24px_rgba(45,212,191,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-400/20 bg-teal-500/[0.09] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[0.16em] text-teal-200 uppercase">
          <TrendingUp className="h-3.5 w-3.5 shrink-0 text-teal-300" />
          11 Evolver · Workflow Upgrade
        </span>
        <MiniCopyBtn
          label="All"
          copyKey="evolver-all"
          value={fullText}
          copiedKey={copiedKey}
          onCopy={onCopyText}
          accentHover="hover:border-teal-400/50 hover:bg-teal-500/20"
        />
      </div>

      <div className="divide-y divide-white/[0.06]">
        <div className="px-3 py-2.5">
          <div className="mb-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-amber-300/85 uppercase">
            Current Bottleneck
          </div>
          <p className="text-[11.5px] leading-relaxed text-amber-50/92">{upgrade.bottleneck}</p>
        </div>

        {upgrade.proposals.length > 0 && (
          <div className="px-3 py-2.5">
            <div className="mb-2 font-mono text-[8px] font-semibold tracking-[0.14em] text-teal-300/85 uppercase">
              Upgrade Proposals
            </div>
            <ol className="space-y-2">
              {upgrade.proposals.map((prop, idx) => (
                <li
                  key={`${prop.title}-${idx}`}
                  className="rounded-lg border border-teal-400/18 bg-black/40 px-2.5 py-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11.5px] font-semibold text-white/95">
                      {idx + 1}. {prop.title}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-[1px] font-mono text-[8px] font-semibold tracking-[0.1em] uppercase ${IMPACT_BADGE_CLASS[prop.impact]}`}
                    >
                      {prop.impact}
                    </span>
                  </div>
                  {prop.detail && prop.detail !== prop.title && (
                    <p className="mt-1 text-[10.5px] leading-relaxed text-white/74">{prop.detail}</p>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}

        {upgrade.nextAction && (
          <div className="px-3 py-2.5">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-teal-300/85 uppercase">
                Next Action
              </span>
              <MiniCopyBtn
                label="Copy"
                copyKey="evolver-next"
                value={upgrade.nextAction}
                copiedKey={copiedKey}
                onCopy={onCopyText}
                accentHover="hover:border-teal-400/50 hover:bg-teal-500/20"
              />
            </div>
            <p className="text-[11.5px] font-medium leading-relaxed text-teal-50/95">
              {upgrade.nextAction}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                 04 TRADER                                  */
/* -------------------------------------------------------------------------- */

const BIAS_BADGE_CLASS: Record<TraderBrief['bias'], string> = {
  BULLISH: 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200',
  BEARISH: 'border-rose-400/45 bg-rose-500/20 text-rose-200',
  NEUTRAL: 'border-amber-400/45 bg-amber-500/20 text-amber-200',
}

interface TraderBriefCardProps {
  brief: TraderBrief
  sources?: WebSearchSource[]
  isSavedToNotes: boolean
  onSaveToNotes: (brief: TraderBrief) => void
  copiedKey: string | null
  onCopyText: (text: string, key: string) => void
}

export const TraderBriefCard: React.FC<TraderBriefCardProps> = ({
  brief,
  sources,
  isSavedToNotes,
  onSaveToNotes,
  copiedKey,
  onCopyText,
}) => {
  const fullText = formatTraderBriefText(brief)

  return (
    <div className="overflow-hidden rounded-2xl rounded-bl-sm border border-amber-400/30 bg-[#120b03]/95 shadow-[0_0_24px_rgba(245,158,11,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/20 bg-amber-500/[0.1] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-amber-300" />
          <span className="font-mono text-[9px] font-semibold tracking-[0.16em] text-amber-200 uppercase">
            Market Brief
          </span>
          <span
            className={`rounded border px-1.5 py-[1px] font-mono text-[8px] font-bold tracking-[0.1em] uppercase ${BIAS_BADGE_CLASS[brief.bias]}`}
          >
            {brief.bias}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSaveToNotes(brief)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9px] transition-colors ${
              isSavedToNotes
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                : 'border-amber-400/30 bg-amber-500/10 text-amber-100 hover:border-amber-300/60 hover:bg-amber-500/20'
            }`}
          >
            {isSavedToNotes ? (
              <BookmarkCheck className="h-2.5 w-2.5" />
            ) : (
              <BookmarkPlus className="h-2.5 w-2.5" />
            )}
            <span>{isSavedToNotes ? 'Saved' : 'Save'}</span>
          </button>
          <MiniCopyBtn
            label="Copy"
            copyKey="trader-all"
            value={fullText}
            copiedKey={copiedKey}
            onCopy={onCopyText}
            accentHover="hover:border-amber-400/50 hover:bg-amber-500/20"
          />
        </div>
      </div>

      <div className="divide-y divide-amber-400/12">
        <div className="px-3 py-2.5">
          <div className="mb-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-amber-300/85 uppercase">
            Market Summary
          </div>
          <p className="text-[12px] leading-relaxed text-amber-50/95">{brief.marketSummary}</p>
        </div>

        {brief.keyLevels.length > 0 && (
          <div className="px-3 py-2.5">
            <div className="mb-1.5 font-mono text-[8px] font-semibold tracking-[0.14em] text-amber-300/85 uppercase">
              Key Levels / Watchlist
            </div>
            <ul className="space-y-1">
              {brief.keyLevels.map((level, idx) => (
                <li
                  key={`${level}-${idx}`}
                  className="flex items-start gap-1.5 text-[11px] leading-relaxed text-white/82"
                >
                  <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-amber-300" />
                  <span>{level}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {brief.riskNote && (
          <div className="bg-amber-500/[0.04] px-3 py-2.5">
            <div className="mb-1 flex items-center gap-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-amber-300/85 uppercase">
              <AlertTriangle className="h-2.5 w-2.5" />
              <span>Risk &amp; Position Note</span>
            </div>
            <p className="text-[11px] leading-relaxed text-white/80">{brief.riskNote}</p>
          </div>
        )}

        {sources && sources.length > 0 && (
          <div className="px-3 py-2">
            <div className="mb-1.5 flex items-center gap-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-emerald-300/85 uppercase">
              <Globe className="h-2.5 w-2.5" />
              <span>Sources</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {sources.map((src, idx) => (
                <a
                  key={`${src.url}-${idx}`}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={src.snippet || src.title}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-emerald-400/28 bg-emerald-500/[0.08] px-2 py-0.5 text-[10px] text-emerald-100/90 transition-colors hover:border-emerald-300/60 hover:bg-emerald-500/20 hover:text-white"
                >
                  <span className="max-w-[170px] truncate">{getSourceChipLabel(src)}</span>
                  <ExternalLink className="h-2.5 w-2.5 shrink-0 text-emerald-300/80" />
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="px-3 py-1.5">
          <p className="font-mono text-[9px] leading-snug text-white/42">{brief.disclaimer}</p>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                07 MARKETER                                 */
/* -------------------------------------------------------------------------- */

interface MarketerCampaignCardProps {
  campaign: MarketerCampaign
  copiedKey: string | null
  onCopyText: (text: string, key: string) => void
}

export const MarketerCampaignCard: React.FC<MarketerCampaignCardProps> = ({
  campaign,
  copiedKey,
  onCopyText,
}) => {
  const fullText = formatMarketerCampaignText(campaign)

  return (
    <div className="overflow-hidden rounded-2xl rounded-bl-sm border border-orange-400/30 bg-[#130803]/95 shadow-[0_0_24px_rgba(249,115,22,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-orange-400/20 bg-orange-500/[0.1] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Megaphone className="h-3.5 w-3.5 text-orange-300" />
          <span className="font-mono text-[9px] font-semibold tracking-[0.16em] text-orange-200 uppercase">
            Growth Campaign
          </span>
        </div>
        <MiniCopyBtn
          label="Copy All"
          copyKey="marketer-all"
          value={fullText}
          copiedKey={copiedKey}
          onCopy={onCopyText}
          accentHover="hover:border-orange-400/50 hover:bg-orange-500/20"
        />
      </div>

      <div className="divide-y divide-orange-400/12">
        <div className="px-3 py-2.5">
          <div className="mb-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-orange-300/85 uppercase">
            Campaign Goal
          </div>
          <p className="text-[12px] leading-relaxed text-orange-50/95">{campaign.campaignGoal}</p>
          {campaign.hook && (
            <div className="mt-2 rounded-lg border border-orange-400/22 bg-orange-500/[0.06] px-2.5 py-2">
              <div className="mb-0.5 flex items-center justify-between gap-2">
                <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-orange-300/85 uppercase">
                  Hook
                </span>
                <MiniCopyBtn
                  copyKey="marketer-hook"
                  value={campaign.hook}
                  copiedKey={copiedKey}
                  onCopy={onCopyText}
                  accentHover="hover:border-orange-400/50 hover:bg-orange-500/20"
                />
              </div>
              <p className="text-[11.5px] font-medium leading-relaxed text-white/95">
                {campaign.hook}
              </p>
            </div>
          )}
        </div>

        {campaign.channelCopies.length > 0 && (
          <div className="space-y-2 px-3 py-2.5">
            <div className="font-mono text-[8px] font-semibold tracking-[0.14em] text-orange-300/85 uppercase">
              Channel Copy / Captions
            </div>
            {campaign.channelCopies.map((item, idx) => (
              <div
                key={`${item.channel}-${idx}`}
                className="rounded-lg border border-orange-400/18 bg-black/45 px-2.5 py-2"
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-[9px] font-semibold tracking-[0.1em] text-orange-200 uppercase">
                    {item.channel}
                  </span>
                  <MiniCopyBtn
                    label="Copy"
                    copyKey={`marketer-ch-${idx}`}
                    value={item.copy}
                    copiedKey={copiedKey}
                    onCopy={onCopyText}
                    accentHover="hover:border-orange-400/50 hover:bg-orange-500/20"
                  />
                </div>
                <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-white/82">
                  {item.copy}
                </p>
              </div>
            ))}
          </div>
        )}

        {(campaign.postingSchedule || campaign.nextSteps) && (
          <div className="space-y-1.5 px-3 py-2.5">
            {campaign.postingSchedule && (
              <div>
                <div className="font-mono text-[8px] font-semibold tracking-[0.14em] text-orange-300/85 uppercase">
                  Posting Schedule
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/78">
                  {campaign.postingSchedule}
                </p>
              </div>
            )}
            {campaign.nextSteps && (
              <div>
                <div className="font-mono text-[8px] font-semibold tracking-[0.14em] text-orange-300/85 uppercase">
                  Next Steps
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/78">
                  {campaign.nextSteps}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                  08 SALES                                  */
/* -------------------------------------------------------------------------- */

interface SalesOutreachCardProps {
  outreach: SalesOutreach
  copiedKey: string | null
  onCopyText: (text: string, key: string) => void
}

export const SalesOutreachCard: React.FC<SalesOutreachCardProps> = ({
  outreach,
  copiedKey,
  onCopyText,
}) => {
  const fullMessage = `Subject: ${outreach.subject}\n\n${outreach.body}`.trim()
  const fullText = formatSalesOutreachText(outreach)

  return (
    <div className="overflow-hidden rounded-2xl rounded-bl-sm border border-lime-400/30 bg-[#071003]/95 shadow-[0_0_24px_rgba(132,204,22,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-lime-400/20 bg-lime-500/[0.1] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Mail className="h-3.5 w-3.5 text-lime-300" />
          <span className="font-mono text-[9px] font-semibold tracking-[0.16em] text-lime-200 uppercase">
            Sales Outreach
          </span>
        </div>
        <MiniCopyBtn
          label="Copy All"
          copyKey="sales-all"
          value={fullText}
          copiedKey={copiedKey}
          onCopy={onCopyText}
          accentHover="hover:border-lime-400/50 hover:bg-lime-500/20"
        />
      </div>

      <div className="divide-y divide-lime-400/12">
        <div className="px-3 py-2.5">
          <div className="mb-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-lime-300/85 uppercase">
            Target / Angle
          </div>
          <p className="text-[11.5px] leading-relaxed text-lime-50/95">{outreach.targetAngle}</p>
        </div>

        <div className="px-3 py-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[8px] font-semibold tracking-[0.14em] text-lime-300/85 uppercase">
              Outreach Message
            </span>
            <MiniCopyBtn
              label="Copy"
              copyKey="sales-msg"
              value={fullMessage}
              copiedKey={copiedKey}
              onCopy={onCopyText}
              accentHover="hover:border-lime-400/50 hover:bg-lime-500/20"
            />
          </div>
          <div className="rounded-lg border border-lime-400/18 bg-black/45 px-2.5 py-2">
            <div className="border-b border-white/10 pb-1.5 text-[11px] font-semibold text-lime-100">
              <span className="mr-1 font-mono text-[8.5px] text-white/45 uppercase">Subject:</span>
              {outreach.subject}
            </div>
            <p className="mt-1.5 whitespace-pre-wrap text-[11.5px] leading-relaxed text-white/85">
              {outreach.body}
            </p>
          </div>
        </div>

        {outreach.followUps.length > 0 && (
          <div className="px-3 py-2.5">
            <div className="mb-1.5 font-mono text-[8px] font-semibold tracking-[0.14em] text-lime-300/85 uppercase">
              Follow-Up Sequence
            </div>
            <ol className="space-y-1.5">
              {outreach.followUps.map((f, idx) => (
                <li
                  key={`${f.step}-${idx}`}
                  className="rounded-lg border border-lime-400/15 bg-black/35 px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9px] font-semibold text-lime-200">
                      {f.step}
                      {f.timing ? ` · ${f.timing}` : ''}
                    </span>
                    <MiniCopyBtn
                      copyKey={`sales-fu-${idx}`}
                      value={f.message}
                      copiedKey={copiedKey}
                      onCopy={onCopyText}
                      accentHover="hover:border-lime-400/50 hover:bg-lime-500/20"
                    />
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap text-[11px] leading-relaxed text-white/78">
                    {f.message}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        )}

        {outreach.objectionTip && (
          <div className="bg-lime-500/[0.04] px-3 py-2.5">
            <div className="mb-1 font-mono text-[8px] font-semibold tracking-[0.14em] text-lime-300/85 uppercase">
              Objection Tip
            </div>
            <p className="text-[11px] leading-relaxed text-white/80">{outreach.objectionTip}</p>
          </div>
        )}
      </div>
    </div>
  )
}


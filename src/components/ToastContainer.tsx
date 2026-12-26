import React from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  X,
  XCircle,
} from 'lucide-react'
import type { ToastItem } from '../types/ultron'

interface ToastContainerProps {
  toasts: ToastItem[]
  onDismiss: (id: string) => void
}

const ICON_MAP = {
  info: Info,
  warning: AlertTriangle,
  error: XCircle,
  success: CheckCircle2,
  action: ExternalLink,
} as const

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="safe-bottom fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2.5 px-4 pointer-events-none sm:items-end sm:px-6"
    >
      {toasts.map((toast) => {
        const Icon = ICON_MAP[toast.kind]
        const accentClass =
          toast.kind === 'error'
            ? 'border-crimson/60 text-crimson-bright'
            : toast.kind === 'warning'
              ? 'border-amber-400/35 text-amber-300'
              : toast.kind === 'success'
                ? 'border-emerald-400/35 text-emerald-300'
                : toast.kind === 'action'
                  ? 'border-crimson-bright/70 text-crimson-core shadow-[0_0_26px_rgba(255,26,53,0.34)]'
                  : 'border-crimson/30 text-crimson-core'

        return (
          <div
            key={toast.id}
            className={`glass-obsidian animate-ultron-toast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl px-4 py-3 ${accentClass}`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 text-left">
              <p className="text-xs font-semibold text-white">{toast.title}</p>
              {toast.message && (
                <p className="mt-0.5 break-words text-[11px] leading-relaxed text-white/65">
                  {toast.message}
                </p>
              )}
              {toast.actionUrl && toast.actionLabel && (
                <a
                  href={toast.actionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onDismiss(toast.id)}
                  className={`mt-2.5 inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold text-white transition-all ${
                    toast.kind === 'action'
                      ? 'w-full border-crimson-bright bg-crimson/85 shadow-[0_0_20px_rgba(255,26,53,0.45)] hover:bg-crimson'
                      : 'border-crimson-bright/65 bg-crimson/25 hover:bg-crimson/40'
                  }`}
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span>{toast.actionLabel}</span>
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="cursor-pointer rounded p-0.5 text-white/45 transition-colors hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

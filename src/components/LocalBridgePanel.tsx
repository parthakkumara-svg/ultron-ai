import React, { useState } from 'react'
import {
  Check,
  Copy,
  Film,
  Loader2,
  Plug,
  RefreshCw,
  RotateCcw,
  Terminal,
  WifiOff,
} from 'lucide-react'
import { DEFAULT_LOCAL_BRIDGE_URL } from '../constants/defaults'
import {
  checkLocalBridgeHealth,
  normalizeBridgeUrl,
  type LocalBridgeHealthResult,
} from '../services/localBridge'
import type { UltronSettings } from '../types/ultron'

interface LocalBridgePanelProps {
  settings: UltronSettings
  onUpdate: (patch: Partial<UltronSettings>) => void
}

const START_CMD = 'uvicorn main:app --host 127.0.0.1 --port 8765 --reload'

export const LocalBridgePanel: React.FC<LocalBridgePanelProps> = ({ settings, onUpdate }) => {
  const [testing, setTesting] = useState(false)
  const [health, setHealth] = useState<LocalBridgeHealthResult | null>(null)
  const [copiedCmd, setCopiedCmd] = useState(false)

  const bridgeUrl = settings.localBridgeUrl || DEFAULT_LOCAL_BRIDGE_URL

  const handleTestConnection = async () => {
    setTesting(true)
    const normalized = normalizeBridgeUrl(bridgeUrl)
    if (normalized !== settings.localBridgeUrl) {
      onUpdate({ localBridgeUrl: normalized })
    }
    const result = await checkLocalBridgeHealth(normalized)
    setHealth(result)
    setTesting(false)
  }

  const handleResetUrl = () => {
    onUpdate({ localBridgeUrl: DEFAULT_LOCAL_BRIDGE_URL })
    setHealth(null)
  }

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(START_CMD)
      setCopiedCmd(true)
      window.setTimeout(() => setCopiedCmd(false), 1800)
    } catch {
      // Clipboard unavailable — ignore safely
    }
  }

  return (
    <div className="max-w-xl space-y-5">
      {/* Editable Bridge URL */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="local-bridge-url"
            className="text-xs font-semibold text-white/90"
          >
            Bridge URL
          </label>
          <button
            type="button"
            onClick={handleResetUrl}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 font-mono text-[9.5px] text-white/55 transition-colors hover:border-white/25 hover:text-white"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>Reset</span>
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="local-bridge-url"
            type="url"
            value={settings.localBridgeUrl ?? DEFAULT_LOCAL_BRIDGE_URL}
            onChange={(e) => {
              onUpdate({ localBridgeUrl: e.target.value })
              if (health) setHealth(null)
            }}
            placeholder={DEFAULT_LOCAL_BRIDGE_URL}
            className="flex-1 rounded-lg border border-white/12 bg-black/55 px-3 py-2 font-mono text-xs text-white placeholder-white/30 outline-none transition-colors focus:border-crimson/65"
          />
          <button
            type="button"
            onClick={() => void handleTestConnection()}
            disabled={testing}
            className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-crimson/55 bg-crimson/20 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:border-crimson-bright hover:bg-crimson/35 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{testing ? 'Testing...' : 'Test Connection'}</span>
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-white/45">
          Optional companion backend (<code className="font-mono text-white/65">local_backend/main.py</code>) for local FFmpeg tools. Checked only when you click <strong className="text-white/70">Test Connection</strong> so there are zero background errors while offline.
        </p>
      </div>

      {/* Live Status Card */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-black/45 p-3.5">
          <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
            {health?.online ? (
              <Plug className="h-3 w-3 text-emerald-400" />
            ) : (
              <WifiOff className="h-3 w-3 text-white/40" />
            )}
            <span>Backend Status</span>
          </div>
          {!health ? (
            <div className="text-xs text-white/50">Not tested yet</div>
          ) : health.online ? (
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
              <span className="text-xs font-semibold text-emerald-200">Online</span>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-white/30" />
                <span className="text-xs font-semibold text-rose-200/90">Offline</span>
              </div>
              {health.error && (
                <p className="mt-1 font-mono text-[9.5px] text-white/45">{health.error}</p>
              )}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-black/45 p-3.5">
          <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
            <Film className="h-3 w-3 text-amber-300/85" />
            <span>FFmpeg Tool</span>
          </div>
          {!health ? (
            <div className="text-xs text-white/50">—</div>
          ) : !health.online ? (
            <div className="text-xs text-white/45">Unavailable (offline)</div>
          ) : health.ffmpeg.installed ? (
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                Detected
              </span>
              {health.ffmpeg.version && (
                <p className="mt-1 truncate font-mono text-[9.5px] text-white/50" title={health.ffmpeg.version}>
                  {health.ffmpeg.version}
                </p>
              )}
            </div>
          ) : (
            <div>
              <span className="text-xs font-semibold text-amber-200">Not Detected</span>
              <p className="mt-1 font-mono text-[9.5px] text-white/45">
                Install: winget install Gyan.FFmpeg
              </p>
            </div>
          )}
        </div>
      </div>

      {health?.online && health.skills.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[9px] tracking-[0.12em] text-white/45 uppercase">
            Skills:
          </span>
          {health.skills.map((skill) => (
            <span
              key={skill}
              className="rounded border border-emerald-400/30 bg-emerald-500/12 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-200"
            >
              {skill}
            </span>
          ))}
        </div>
      )}

      {/* Windows 11 Quick Start */}
      <div className="rounded-xl border border-white/10 bg-black/40 p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-[0.12em] text-white/60 uppercase">
            <Terminal className="h-3 w-3 text-crimson-core" />
            <span>Start Local Backend</span>
          </span>
          <button
            type="button"
            onClick={() => void handleCopyCommand()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[9px] text-white/60 transition-colors hover:border-white/25 hover:text-white"
          >
            {copiedCmd ? (
              <Check className="h-2.5 w-2.5 text-emerald-400" />
            ) : (
              <Copy className="h-2.5 w-2.5" />
            )}
            <span>{copiedCmd ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-white/8 bg-black/60 px-3 py-2 font-mono text-[10.5px] text-rose-100/90">
          {START_CMD}
        </pre>
        <p className="mt-2 text-[10.5px] text-white/42">
          See <code className="font-mono text-white/65">local_backend/README.md</code> for Windows 11 setup steps (<code className="font-mono text-white/60">winget install Gyan.FFmpeg</code> + venv).
        </p>
      </div>
    </div>
  )
}

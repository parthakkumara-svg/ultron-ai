import { useCallback, useState } from 'react'
import { MemoryDrawer } from './components/MemoryDrawer'
import { MicControls } from './components/MicControls'
import { PerspectiveGrid } from './components/PerspectiveGrid'
import { SettingsDrawer } from './components/SettingsDrawer'
import { TimerWidget } from './components/TimerWidget'
import { ToastContainer } from './components/ToastContainer'
import { TopBar } from './components/TopBar'
import { UltronOrb } from './components/UltronOrb'
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts'
import { useUltronEngine } from './hooks/useUltronEngine'

export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [memoryOpen, setMemoryOpen] = useState(false)

  const engine = useUltronEngine()

  const handleToggleSettings = useCallback(() => {
    setMemoryOpen(false)
    setSettingsOpen((prev) => !prev)
  }, [])

  const handleToggleMemory = useCallback(() => {
    setSettingsOpen(false)
    setMemoryOpen((prev) => !prev)
  }, [])

  const handleEscape = useCallback(() => {
    if (settingsOpen || memoryOpen) {
      setSettingsOpen(false)
      setMemoryOpen(false)
      return
    }
    if (engine.assistantState !== 'IDLE') {
      engine.stopAll()
    }
  }, [settingsOpen, memoryOpen, engine])

  useGlobalShortcuts({
    onToggleMic: engine.toggleListening,
    onEscape: handleEscape,
  })

  const hasGeminiKey = engine.settings.geminiApiKey.trim().length > 0

  return (
    <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-obsidian text-white">
      {/* Reel-accurate perspective red neon grid floor + ambient horizon glow */}
      <PerspectiveGrid />

      {/* Minimal top bar floating above the canvas */}
      <TopBar
        messageCount={engine.messages.length}
        hasGeminiKey={hasGeminiKey}
        wakeWordEnabled={engine.settings.wakeWordEnabled}
        memoryOpen={memoryOpen}
        settingsOpen={settingsOpen}
        onToggleMemory={handleToggleMemory}
        onToggleSettings={handleToggleSettings}
      />

      {/* Active floating countdown timers / Pomodoro */}
      <TimerWidget
        timers={engine.timers}
        onTogglePause={engine.toggleTimerPause}
        onReset={engine.resetTimer}
        onDismiss={engine.dismissTimer}
      />

      {/* Clutter-free centerpiece stage */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 pb-8 pt-12">
        <UltronOrb state={engine.assistantState} onClick={engine.toggleListening} />

        <div className="mt-2 sm:mt-4 w-full flex justify-center">
          <MicControls
            state={engine.assistantState}
            liveTranscript={engine.liveTranscript}
            retryStatus={engine.retryStatus}
            inlineError={engine.inlineError}
            wakeStatus={engine.wakeStatus}
            hasGeminiKey={hasGeminiKey}
            onToggleMic={engine.toggleListening}
            onDismissError={engine.clearInlineError}
            onOpenSettings={handleToggleSettings}
          />
        </div>
      </main>

      {/* Collapsible right-side conversation memory drawer */}
      <MemoryDrawer
        open={memoryOpen}
        messages={engine.messages}
        assistantState={engine.assistantState}
        onClose={() => setMemoryOpen(false)}
        onSendText={engine.submitTextCommand}
        onClearMemory={engine.handleClearMemory}
      />

      {/* Sliding Settings Gear drawer */}
      <SettingsDrawer
        open={settingsOpen}
        settings={engine.settings}
        messageCount={engine.messages.length}
        wakeStatus={engine.wakeStatus}
        googleSession={engine.googleSession}
        googleAuthLoading={engine.googleAuthLoading}
        googleAuthError={engine.googleAuthError}
        onClose={() => setSettingsOpen(false)}
        onUpdate={engine.updateSettings}
        onResetPrompt={engine.resetSystemPrompt}
        onClearMemory={engine.handleClearMemory}
        onConnectGoogle={engine.connectGoogle}
        onDisconnectGoogle={engine.disconnectGoogle}
      />

      {/* Non-intrusive toasts & popup-blocker clickable fallback links */}
      <ToastContainer toasts={engine.toasts} onDismiss={engine.dismissToast} />
    </div>
  )
}

export default App

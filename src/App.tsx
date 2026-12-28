import { useCallback, useState } from 'react'
import { MemoryDrawer, type SideDrawerTab } from './components/MemoryDrawer'
import { MicControls } from './components/MicControls'
import { PerspectiveGrid } from './components/PerspectiveGrid'
import { QuickShortcuts } from './components/QuickShortcuts'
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
  const [drawerTab, setDrawerTab] = useState<SideDrawerTab>('memory')

  const engine = useUltronEngine()
  const pendingNotesCount = engine.notes.filter((n) => !n.completed).length

  const handleToggleSettings = useCallback(() => {
    const willOpen = !settingsOpen
    setMemoryOpen(false)
    setSettingsOpen(willOpen)
    if (willOpen) {
      void engine.refreshVoiceLockStatus()
    }
  }, [engine, settingsOpen])

  const handleToggleMemory = useCallback(() => {
    setSettingsOpen(false)
    setDrawerTab('memory')
    setMemoryOpen((prev) => !prev)
  }, [])

  const handleOpenNotes = useCallback(() => {
    setSettingsOpen(false)
    setDrawerTab('notes')
    setMemoryOpen(true)
  }, [])

  const handleNotifyCopied = useCallback(() => {
    engine.pushToast({
      kind: 'success',
      title: 'Copied to Clipboard',
      durationMs: 1800,
    })
  }, [engine])

  const handleEscape = useCallback(() => {
    // Always prioritize instantly stopping active TTS playback when pressing Esc
    if (engine.assistantState === 'SPEAKING') {
      engine.stopAll()
      return
    }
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

        <div className="mt-2 flex w-full justify-center sm:mt-4">
          <MicControls
            state={engine.assistantState}
            followUpActive={engine.followUpActive}
            activeAgent={engine.activeAgent}
            liveTranscript={engine.liveTranscript}
            retryStatus={engine.retryStatus}
            inlineError={engine.inlineError}
            wakeStatus={engine.wakeStatus}
            hasGeminiKey={hasGeminiKey}
            voiceLockLastMatch={engine.voiceLockLastMatch}
            shortcuts={
              <QuickShortcuts
                pendingNotesCount={pendingNotesCount}
                onYouTube={engine.quickOpenYouTube}
                onTimer25m={engine.quickStartPomodoro}
                onUnreadEmails={() => void engine.quickCheckUnreadEmails()}
                onOpenNotes={handleOpenNotes}
              />
            }
            onToggleMic={engine.toggleListening}
            onDismissError={engine.clearInlineError}
            onOpenSettings={handleToggleSettings}
          />
        </div>
      </main>

      {/* Collapsible right-side Memory & Smart Notes drawer */}
      <MemoryDrawer
        open={memoryOpen}
        activeTab={drawerTab}
        onTabChange={setDrawerTab}
        messages={engine.messages}
        notes={engine.notes}
        replayingMessageId={engine.replayingMessageId}
        assistantState={engine.assistantState}
        languageMode={engine.settings.languageMode}
        onClose={() => setMemoryOpen(false)}
        onSendText={engine.submitTextCommand}
        onClearMemory={engine.handleClearMemory}
        onReplayMessage={engine.replayMessage}
        onNotifyCopied={handleNotifyCopied}
        onAddNote={engine.addNote}
        onSaveDraftToNotes={engine.saveCreatorDraftNote}
        onSavePlanToNotes={engine.saveArchitectPlanNote}
        onSaveBriefToNotes={engine.saveTraderBriefNote}
        onToggleNote={engine.toggleNote}
        onDeleteNote={engine.deleteNote}
        onClearNotes={engine.clearNotes}
      />

      {/* Sliding Settings Gear drawer */}
      <SettingsDrawer
        open={settingsOpen}
        settings={engine.settings}
        messageCount={engine.messages.length}
        wakeStatus={engine.wakeStatus}
        testingVoice={engine.testingVoice}
        voiceLockStatus={engine.voiceLockStatus}
        voiceLockChecking={engine.voiceLockChecking}
        voiceLockEnrolling={engine.voiceLockEnrolling}
        voiceLockEnrollProgress={engine.voiceLockEnrollProgress}
        voiceLockLastMatch={engine.voiceLockLastMatch}
        googleSession={engine.googleSession}
        googleAuthLoading={engine.googleAuthLoading}
        googleAuthError={engine.googleAuthError}
        onClose={() => setSettingsOpen(false)}
        onUpdate={engine.updateSettings}
        onResetPrompt={engine.resetSystemPrompt}
        onClearMemory={engine.handleClearMemory}
        onTestVoice={() => void engine.testVoice()}
        onRefreshVoiceLock={() => void engine.refreshVoiceLockStatus()}
        onEnrollVoice={() => void engine.enrollVoiceprint()}
        onResetVoice={() => void engine.resetVoiceprint()}
        onConnectGoogle={engine.connectGoogle}
        onDisconnectGoogle={engine.disconnectGoogle}
      />

      {/* Non-intrusive toasts & popup-blocker clickable fallback links */}
      <ToastContainer toasts={engine.toasts} onDismiss={engine.dismissToast} />
    </div>
  )
}

export default App

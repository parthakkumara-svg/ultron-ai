import { useCallback, useState } from 'react'
import { GameBuilderModal } from './components/GameBuilderModal'
import { GamePreviewModal } from './components/GamePreviewModal'
import { LocalFfmpegModal } from './components/LocalFfmpegModal'
import { MemoryDrawer, type SideDrawerTab } from './components/MemoryDrawer'
import { MicControls } from './components/MicControls'
import { PerspectiveGrid } from './components/PerspectiveGrid'
import { QuickShortcuts } from './components/QuickShortcuts'
import { SettingsDrawer, type SettingsTabId } from './components/SettingsDrawer'
import { TimerWidget } from './components/TimerWidget'
import { ToastContainer } from './components/ToastContainer'
import { TopBar } from './components/TopBar'
import { UltronOrb } from './components/UltronOrb'
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts'
import { useUltronEngine } from './hooks/useUltronEngine'
import type { CreatorDraft } from './types/ultron'

export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('api-keys')
  const [memoryOpen, setMemoryOpen] = useState(false)
  const [drawerTab, setDrawerTab] = useState<SideDrawerTab>('memory')
  const [ffmpegDraft, setFfmpegDraft] = useState<CreatorDraft | null>(null)
  const [gameBuilderOpen, setGameBuilderOpen] = useState(false)
  const [gameBuilderPrompt, setGameBuilderPrompt] = useState('')
  const [previewGame, setPreviewGame] = useState<{ title: string; htmlCode: string } | null>(null)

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

  const handleOpenLocalBridgeSettings = useCallback(() => {
    setFfmpegDraft(null)
    setMemoryOpen(false)
    setSettingsTab('local-bridge')
    setSettingsOpen(true)
  }, [])

  const handleOpenGameBuilder = useCallback((initialPrompt = '') => {
    setSettingsOpen(false)
    setGameBuilderPrompt(initialPrompt)
    setGameBuilderOpen(true)
  }, [])

  const handlePlayGame = useCallback((htmlCode: string, title: string) => {
    setPreviewGame({ htmlCode, title })
  }, [])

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
    if (previewGame) {
      setPreviewGame(null)
      return
    }
    if (gameBuilderOpen) {
      setGameBuilderOpen(false)
      return
    }
    if (ffmpegDraft) {
      setFfmpegDraft(null)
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
  }, [previewGame, gameBuilderOpen, ffmpegDraft, settingsOpen, memoryOpen, engine])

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
                onOpenGameBuilder={() => handleOpenGameBuilder('')}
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
        onOpenFfmpegEditor={(draft) => setFfmpegDraft(draft)}
        onPlayGame={handlePlayGame}
        onOpenGameBuilder={handleOpenGameBuilder}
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
        activeTab={settingsTab}
        onTabChange={setSettingsTab}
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

      {/* Local FFmpeg Editor modal opened from 05 CREATOR cards */}
      <LocalFfmpegModal
        draft={ffmpegDraft}
        bridgeUrl={engine.settings.localBridgeUrl}
        onClose={() => setFfmpegDraft(null)}
        onOpenBridgeSettings={handleOpenLocalBridgeSettings}
      />

      {/* 4-Agent CrazyGames HTML5 Game Builder modal */}
      <GameBuilderModal
        open={gameBuilderOpen}
        initialPrompt={gameBuilderPrompt}
        settings={engine.settings}
        history={engine.messages}
        onClose={() => setGameBuilderOpen(false)}
        onPlayGame={handlePlayGame}
        onBundleCreated={(bundle) => {
          engine.recordGameBuilderResult(bundle)
          setDrawerTab('memory')
          setMemoryOpen(true)
        }}
      />

      {/* Live Sandboxed Playable Game Preview modal */}
      <GamePreviewModal
        game={previewGame}
        settings={engine.settings}
        onUpdateGameHtml={(fixedHtml) => {
          setPreviewGame((prev) => (prev ? { ...prev, htmlCode: fixedHtml } : prev))
          engine.pushToast({
            kind: 'success',
            title: 'Game Repaired by 02 BUILDER',
            durationMs: 2600,
          })
        }}
        onClose={() => setPreviewGame(null)}
      />

      {/* Non-intrusive toasts & popup-blocker clickable fallback links */}
      <ToastContainer toasts={engine.toasts} onDismiss={engine.dismissToast} />
    </div>
  )
}

export default App

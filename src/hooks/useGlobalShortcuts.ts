import { useEffect } from 'react'

interface ShortcutOptions {
  onToggleMic: () => void
  onEscape?: () => void
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  if (target.closest('[contenteditable="true"]')) return true
  return false
}

function isNativeActivatable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return true
  if (target.getAttribute('role') === 'button' || target.getAttribute('role') === 'switch') return true
  return false
}

export function useGlobalShortcuts({ onToggleMic, onEscape }: ShortcutOptions): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onEscape) {
        onEscape()
        return
      }

      // Ctrl+Shift+U always toggles microphone (even from inside controls)
      if (
        event.ctrlKey &&
        event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        event.key.toLowerCase() === 'u'
      ) {
        event.preventDefault()
        onToggleMic()
        return
      }

      // Space toggles microphone when not typing in an input or activating a button
      if (
        event.code === 'Space' &&
        !event.repeat &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (isEditableElement(event.target) || isNativeActivatable(event.target)) {
          return
        }
        event.preventDefault()
        onToggleMic()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onToggleMic, onEscape])
}

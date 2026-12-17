/**
 * P2-1 — system-wide assistant hotkey (TinyJS `app.hotkey` + `onHotkey`).
 *
 * Registration is best-effort: an invalid combo or one another app already
 * owns resolves `false`; the page keeps ⌘J and the settings panel shows the
 * conflict. On press the main window is surfaced and `assistant:open` wakes
 * the page.
 */
import { normalizeHotkey } from '../src/shared/hotkey'
import { resolveAssistantSettings } from './assistantSettings'

export const ASSISTANT_HOTKEY_ID = 'assistant'

export interface AssistantHotkeyStatus {
  enabled: boolean
  combo: string
  registered: boolean
  /** why registration failed / was skipped */
  reason: '' | 'disabled' | 'invalid' | 'conflict' | 'unsupported'
}

let status: AssistantHotkeyStatus = {
  enabled: false,
  combo: '',
  registered: false,
  reason: 'disabled',
}

export function assistantHotkeyStatus(): AssistantHotkeyStatus {
  return { ...status }
}

/** Register / re-register / clear the hotkey from the saved assistant settings. */
export async function refreshAssistantHotkey(app: TinyApp): Promise<AssistantHotkeyStatus> {
  try {
    app.hotkey?.unregister(ASSISTANT_HOTKEY_ID)
  } catch {
    // nothing registered yet
  }
  const settings = await resolveAssistantSettings(app)
  const combo = normalizeHotkey(settings.hotkey)
  if (!settings.enabled || !settings.hotkeyEnabled) {
    status = { enabled: false, combo: settings.hotkey, registered: false, reason: 'disabled' }
    return assistantHotkeyStatus()
  }
  if (!combo) {
    status = { enabled: false, combo: settings.hotkey, registered: false, reason: 'invalid' }
    return assistantHotkeyStatus()
  }
  if (!app.hotkey || typeof app.hotkey.register !== 'function') {
    status = { enabled: true, combo, registered: false, reason: 'unsupported' }
    return assistantHotkeyStatus()
  }
  try {
    const registered = await app.hotkey.register(ASSISTANT_HOTKEY_ID, combo)
    status = {
      enabled: true,
      combo,
      registered,
      reason: registered ? '' : 'conflict',
    }
    if (!registered) {
      console.warn(`todo assistant: global hotkey ${combo} unavailable (conflict or invalid)`)
    }
  } catch (error) {
    status = { enabled: true, combo, registered: false, reason: 'unsupported' }
    console.warn('todo assistant: global hotkey registration failed', error)
  }
  return assistantHotkeyStatus()
}

/** System-wide hotkey callback (exported by the backend as `onHotkey`). */
export function onAssistantHotkey(id: string, app: TinyApp): void {
  if (id !== ASSISTANT_HOTKEY_ID) return
  try {
    app.show()
    app.window('main').show()
  } catch {
    // window handles are best-effort; the push still reaches a live page
  }
  try {
    app.push('assistant:open', { source: 'hotkey' })
  } catch {
    // no window to notify
  }
}

/** Quit cleanup: release the OS shortcut. */
export function shutdownAssistantHotkey(app: TinyApp): void {
  try {
    app.hotkey?.unregister(ASSISTANT_HOTKEY_ID)
  } catch {
    // already gone
  }
  status = { ...status, registered: false }
}

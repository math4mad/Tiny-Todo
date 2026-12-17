/** P1-3 / P2 — machine-local assistant settings (stored in the app store, never synced). */
import { DEFAULT_ASSISTANT_HOTKEY, resolveAssistantHotkey } from './hotkey'

export interface AssistantSettings {
  enabled: boolean
  /** allow the model to propose mutating actions (still confirmed before apply). */
  allowWrites: boolean
  /** P2-2 — optionally speak answers with the system TTS voice; default off. */
  readAloud: boolean
  /** P2-1 — register the system-wide hotkey while the app runs. */
  hotkeyEnabled: boolean
  /** P2-1 — canonical combo, e.g. `alt+space`. */
  hotkey: string
  /** P2-3 — opt-in proactive due/autopilot suggestion bubbles. */
  proactive: boolean
}

export const DEFAULT_ASSISTANT_SETTINGS: AssistantSettings = {
  enabled: true,
  allowWrites: true,
  readAloud: false,
  hotkeyEnabled: true,
  hotkey: DEFAULT_ASSISTANT_HOTKEY,
  proactive: false,
}

export function normalizeAssistantSettings(raw: unknown): AssistantSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    enabled: source.enabled !== false,
    allowWrites: source.allowWrites !== false,
    readAloud: source.readAloud === true,
    hotkeyEnabled: source.hotkeyEnabled !== false,
    hotkey: resolveAssistantHotkey(source.hotkey),
    proactive: source.proactive === true,
  }
}

export interface AssistantSettingsPatch {
  enabled?: boolean
  allowWrites?: boolean
  readAloud?: boolean
  hotkeyEnabled?: boolean
  hotkey?: string
  proactive?: boolean
}

export function applyAssistantSettingsPatch(
  current: AssistantSettings,
  patch: AssistantSettingsPatch,
): AssistantSettings {
  const next: AssistantSettings = { ...current }
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled
  if (typeof patch.allowWrites === 'boolean') next.allowWrites = patch.allowWrites
  if (typeof patch.readAloud === 'boolean') next.readAloud = patch.readAloud
  if (typeof patch.hotkeyEnabled === 'boolean') next.hotkeyEnabled = patch.hotkeyEnabled
  if (patch.hotkey !== undefined) next.hotkey = resolveAssistantHotkey(patch.hotkey)
  if (typeof patch.proactive === 'boolean') next.proactive = patch.proactive
  return normalizeAssistantSettings(next)
}

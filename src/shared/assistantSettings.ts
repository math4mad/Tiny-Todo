/** P1-3 / P2 — machine-local assistant settings (stored in the app store, never synced). */
import { DEFAULT_ASSISTANT_HOTKEY, resolveAssistantHotkey } from './hotkey'

export interface AssistantSettings {
  enabled: boolean
  /** null = auto-pick the first ready agent/model. */
  modelId: string | null
  /** allow the model to propose mutating actions (still confirmed before apply). */
  allowWrites: boolean
  /** maximum tool-loop iterations before forcing a final answer. */
  maxSteps: number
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
  modelId: null,
  allowWrites: true,
  maxSteps: 4,
  readAloud: false,
  hotkeyEnabled: true,
  hotkey: DEFAULT_ASSISTANT_HOTKEY,
  proactive: false,
}

export const ASSISTANT_MAX_STEPS_MIN = 1
export const ASSISTANT_MAX_STEPS_MAX = 8

function cleanId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function normalizeAssistantSettings(raw: unknown): AssistantSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const steps = Math.round(Number(source.maxSteps))
  return {
    enabled: source.enabled !== false,
    modelId: cleanId(source.modelId),
    allowWrites: source.allowWrites !== false,
    maxSteps:
      Number.isFinite(steps) && steps >= ASSISTANT_MAX_STEPS_MIN
        ? Math.min(ASSISTANT_MAX_STEPS_MAX, steps)
        : DEFAULT_ASSISTANT_SETTINGS.maxSteps,
    readAloud: source.readAloud === true,
    hotkeyEnabled: source.hotkeyEnabled !== false,
    hotkey: resolveAssistantHotkey(source.hotkey),
    proactive: source.proactive === true,
  }
}

export interface AssistantSettingsPatch {
  enabled?: boolean
  modelId?: string | null
  allowWrites?: boolean
  maxSteps?: number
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
  if (patch.modelId !== undefined) next.modelId = cleanId(patch.modelId)
  if (typeof patch.allowWrites === 'boolean') next.allowWrites = patch.allowWrites
  if (typeof patch.maxSteps === 'number') next.maxSteps = patch.maxSteps
  if (typeof patch.readAloud === 'boolean') next.readAloud = patch.readAloud
  if (typeof patch.hotkeyEnabled === 'boolean') next.hotkeyEnabled = patch.hotkeyEnabled
  if (patch.hotkey !== undefined) next.hotkey = resolveAssistantHotkey(patch.hotkey)
  if (typeof patch.proactive === 'boolean') next.proactive = patch.proactive
  return normalizeAssistantSettings(next)
}
